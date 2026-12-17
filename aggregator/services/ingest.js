/**
 * Data ingestion service for JHB water faults.
 *
 * Orchestrates scraping from multiple sources, normalizes fault records,
 * scores priority, and upserts to the DB. Each run is tracked in ingestion_runs.
 *
 * Run manually: node services/ingest.js
 * Scheduled via: polsia.toml [[crons]] (ingest-jhb-faults, every 4hrs)
 *
 * Does NOT own: API routing, scraping source-specific logic (see services/jw-scraper.js).
 */

const { upsertFault, findOpenFaultsNotIn, markFaultsResolved } = require('../db/faults');
const { startRun, completeRun } = require('../db/ingestion-runs');
const { scrapeJWPortal } = require('./jw-scraper');
const { fetchOpenDataFaults } = require('./johannesburg-opendata');
const { notifyStatusUpdate } = require('./notify');

// Canonical source names
const SOURCE_JW = 'jhb_water';
const SOURCE_JHB_OPENDATA = 'jhb_opendata';
const SOURCE_TWITTER = 'twitter';
const SOURCE_COMMUNITY = 'community';

// Polling frequency per source (in milliseconds) — matches cron cadence.
const POLL_INTERVALS = {
  jhb_water: 4 * 60 * 60 * 1000,    // 4 hours (matches cron)
  jhb_opendata: 4 * 60 * 60 * 1000, // 4 hours (matches cron)
  twitter: 2 * 60 * 60 * 1000,      // 2 hours
  community: 6 * 60 * 60 * 1000,     // 6 hours
};

/**
 * Priority scoring algorithm.
 * Score = 0-100, higher = more urgent.
 *
 * Inputs:
 *   - fault_type (burst_main > contamination > leak > low_pressure)
 *   - water_loss_litres_per_hour (more loss = higher score)
 *   - hours_since_reported (older = more urgent, capped at 48hrs)
 *   - status (attending = -10, resolved = -100)
 *   - estimated_resolution_hours (overdue = bonus points)
 */
function scorePriority(fault) {
  let score = 0;

  // Fault type weight (0-35)
  const typeWeights = {
    burst_main: 35,
    contamination: 30,
    leak: 20,
    low_pressure: 15,
    other: 5,
  };
  score += typeWeights[fault.fault_type] || 5;

  // Water loss weight (0-30)
  const loss = parseFloat(fault.water_loss_litres_per_hour) || 0;
  score += Math.min(30, (loss / 10000) * 30);

  // Age weight (0-25): older faults are more urgent
  const reportedAt = fault.reported_at ? new Date(fault.reported_at) : new Date();
  const hoursElapsed = (Date.now() - reportedAt.getTime()) / 3600000;
  score += Math.min(25, hoursElapsed * 1.5);

  // Status adjustment
  if (fault.status === 'attending') score -= 10;
  if (fault.status === 'resolved') score -= 100;

  // Overdue SLA bonus: if estimated_resolution_hours < hours_elapsed, add urgency
  const estHours = parseFloat(fault.estimated_resolution_hours) || 0;
  if (estHours > 0 && hoursElapsed > estHours) {
    score += Math.min(10, (hoursElapsed - estHours));
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Normalize a fault record: add severity and priority_score.
 * Used for all ingested faults regardless of source.
 */
function enrichFault(fault) {
  const severity = fault.severity || inferSeverity(fault);
  const priority_score = scorePriority(fault);

  return {
    ...fault,
    severity,
    priority_score,
    last_seen_at: new Date().toISOString(),
    first_action_at: fault.first_action_at || null,
  };
}

function inferSeverity(fault) {
  const loss = parseFloat(fault.water_loss_litres_per_hour) || 0;
  if (loss > 3000 || fault.fault_type === 'burst_main') return 'critical';
  if (loss > 1500 || fault.fault_type === 'contamination') return 'high';
  if (fault.fault_type === 'low_pressure') return 'medium';
  return 'low';
}

// Seed faults — used when live sources are unreachable (offline mode).
const SEED_FAULTS = [
  {
    external_id: 'JW-2024-001', source: SOURCE_JW, fault_type: 'burst_main',
    suburb: 'Sandton', area: 'Corner of Rivonia Rd & 5th St',
    reported_at: new Date(Date.now() - 3 * 3600000).toISOString(),
    status: 'attending', estimated_resolution_hours: 8,
    water_loss_litres_per_hour: 4500,
    description: 'Burst 150mm AC main causing flooding on Rivonia Road. Traffic impacted.',
    source_url: 'https://www.johannesburgwater.co.za',
  },
  {
    external_id: 'JW-2024-002', source: SOURCE_JW, fault_type: 'low_pressure',
    suburb: 'Soweto', area: 'Dube Village, Zone 5',
    reported_at: new Date(Date.now() - 7 * 3600000).toISOString(),
    status: 'reported', estimated_resolution_hours: 12,
    water_loss_litres_per_hour: 0,
    description: 'Low pressure reported across Zone 5. Residents reporting no water early morning.',
    source_url: 'https://www.johannesburgwater.co.za',
  },
  {
    external_id: 'TW-2024-001', source: SOURCE_TWITTER, fault_type: 'burst_main',
    suburb: 'Alexandra', area: '3rd Ave, near taxi rank',
    reported_at: new Date(Date.now() - 1.5 * 3600000).toISOString(),
    status: 'reported', estimated_resolution_hours: 10,
    water_loss_litres_per_hour: 3200,
    description: 'Main burst — water gushing onto road. Taxi rank area flooded. Councilor alerted.',
    source_url: null,
  },
  {
    external_id: 'JW-2024-003', source: SOURCE_JW, fault_type: 'contamination',
    suburb: 'Midrand', area: 'Carlswald area',
    reported_at: new Date(Date.now() - 5 * 3600000).toISOString(),
    status: 'attending', estimated_resolution_hours: 6,
    water_loss_litres_per_hour: 1800,
    description: 'Discolored water reported. Boil water advisory issued pending lab results.',
    source_url: 'https://www.johannesburgwater.co.za',
  },
  {
    external_id: 'COMM-2024-001', source: SOURCE_COMMUNITY, fault_type: 'leak',
    suburb: 'Fourways', area: 'Cedar Road, near Fourways Mall',
    reported_at: new Date(Date.now() - 11 * 3600000).toISOString(),
    status: 'resolved', resolved_at: new Date(Date.now() - 2 * 3600000).toISOString(),
    estimated_resolution_hours: 4, water_loss_litres_per_hour: 900,
    description: 'Ongoing leak eroding road surface. Reported via community WhatsApp — resolved within 9hrs.',
    source_url: null,
  },
  {
    external_id: 'JW-2024-004', source: SOURCE_JW, fault_type: 'low_pressure',
    suburb: 'Orange Farm', area: 'Ext 2 & Ext 5',
    reported_at: new Date(Date.now() - 9 * 3600000).toISOString(),
    status: 'attending', estimated_resolution_hours: 14,
    water_loss_litres_per_hour: 0,
    description: 'Pump station malfunction affecting Ext 2 and Ext 5. Alternative water supply being arranged.',
    source_url: 'https://www.johannesburgwater.co.za',
  },
  {
    external_id: 'TW-2024-002', source: SOURCE_TWITTER, fault_type: 'burst_main',
    suburb: 'Lenasia', area: 'Klipfontein Rd',
    reported_at: new Date(Date.now() - 4 * 3600000).toISOString(),
    status: 'reported', estimated_resolution_hours: 9,
    water_loss_litres_per_hour: 5100,
    description: 'Major burst on Klipfontein Rd. Road partially closed. Water flowing into storm drains.',
    source_url: null,
  },
  {
    external_id: 'JW-2024-005', source: SOURCE_JW, fault_type: 'leak',
    suburb: 'Rosebank', area: 'Crouch St, near bus stop',
    reported_at: new Date(Date.now() - 6 * 3600000).toISOString(),
    status: 'attending', estimated_resolution_hours: 3,
    water_loss_litres_per_hour: 600,
    description: 'Leak from service valve. Area team dispatched — estimated 3hr resolution.',
    source_url: 'https://www.johannesburgwater.co.za',
  },
  {
    external_id: 'COMM-2024-002', source: SOURCE_COMMUNITY, fault_type: 'low_pressure',
    suburb: 'Diepsloot', area: 'Ext 3',
    reported_at: new Date(Date.now() - 14 * 3600000).toISOString(),
    status: 'reported', estimated_resolution_hours: 16,
    water_loss_litres_per_hour: 0,
    description: 'No water since yesterday. Community leader flagged on WhatsApp.',
    source_url: null,
  },
  {
    external_id: 'JW-2024-006', source: SOURCE_JW, fault_type: 'burst_main',
    suburb: 'Midrand', area: 'New Rd, near Waterfall Estate',
    reported_at: new Date(Date.now() - 2 * 3600000).toISOString(),
    status: 'reported', estimated_resolution_hours: 7,
    water_loss_litres_per_hour: 3800,
    description: '200mm main burst. Traffic management in place. Residents advised to avoid area.',
    source_url: 'https://www.johannesburgwater.co.za',
  },
];

/**
 * Ingest faults from all configured sources.
 * Called by the cron job (node services/ingest.js).
 */
async function ingest() {
  console.log('[ingest] Starting ingestion run');

  // Phase 1: JW portal (primary source, highest competitor signal)
  const jwFaults = await scrapeJWPortal();

  // Phase 1b: Reconcile stale open JW faults that dropped off the current scrape.
  // Skipped when offline/seed mode so the seed rows aren't mass-resolved.
  const resolvedIds = await reconcileJWStaleFaults(jwFaults);
  if (resolvedIds.length > 0) {
    setImmediate(() => {
      notifyStatusUpdate(resolvedIds, 'resolved').catch((err) =>
        console.error('[notify] status-update unhandled:', err.message)
      );
    });
  }

  // Phase 2: Seed fallback if JW returned nothing (offline mode)
  const faultsToIngest = jwFaults.length > 0 ? jwFaults : SEED_FAULTS;
  console.log(`[ingest] ${jwFaults.length > 0 ? `JW portal: ${jwFaults.length}` : 'JW offline — using seed data'}`);
  if (jwFaults.length === 0) {
    console.warn('[ingest] JW portal unreachable — seeding with fallback data (source_url may be null)');
  }

  const runId = await startRun(SOURCE_JW);
  const errors = [];

  for (const rawFault of faultsToIngest) {
    try {
      const fault = enrichFault(rawFault);
      await upsertFault(fault);
    } catch (err) {
      errors.push(`${rawFault.external_id}: ${err.message}`);
    }
  }

  const ingested = faultsToIngest.length - errors.length;
  await completeRun(runId, ingested, errors);

  console.log(`[ingest] Done. Ingested: ${ingested}, Errors: ${errors.length}`);
  if (errors.length) console.error('[ingest] Errors:', errors.slice(0, 5));

  // Phase 3: CoJ OpenData JSON feed (second authoritative source).
  // Logs an `ingestion_runs` row even on empty results so monitoring
  // can spot-feed outages the same way it spots JW outages.
  const odRunId = await startRun(SOURCE_JHB_OPENDATA);
  const odErrors = [];
  const odFaults = await fetchOpenDataFaults();
  for (const rawFault of odFaults) {
    try {
      const fault = enrichFault(rawFault);
      await upsertFault(fault);
    } catch (err) {
      odErrors.push(`${rawFault.external_id}: ${err.message}`);
    }
  }
  const odIngested = odFaults.length - odErrors.length;
  await completeRun(odRunId, odIngested, odErrors);
  console.log(`[ingest] OpenData phase: ${odIngested} faults, ${odErrors.length} errors`);

  return { ingested, errors, source: SOURCE_JW };
}

/**
 * Ingest a batch of faults from a specific source.
 * Called by jw-scraper.js standalone: await scrapeAndIngest(faults, 'jhb_water')
 */
async function scrapeAndIngest(faults, source) {
  if (!faults || !faults.length) return { ingested: 0, errors: [] };

  const runId = await startRun(source);
  const errors = [];

  // Same JW-only reconciliation as the main ingest() path.
  if (source === SOURCE_JW) {
    const resolvedIds = await reconcileJWStaleFaults(faults);
    if (resolvedIds.length > 0) {
      setImmediate(() => {
        notifyStatusUpdate(resolvedIds, 'resolved').catch((err) =>
          console.error('[notify] status-update unhandled:', err.message)
        );
      });
    }
  }

  for (const rawFault of faults) {
    try {
      const fault = enrichFault(rawFault);
      await upsertFault(fault);
    } catch (err) {
      errors.push(`${rawFault.external_id}: ${err.message}`);
    }
  }

  const ingested = faults.length - errors.length;
  await completeRun(runId, ingested, errors);

  return { ingested, errors };
}

/**
 * Mark JW faults as resolved when they were open in the DB but absent from the current scrape.
 * Returns the external_ids of newly-resolved rows (empty array when nothing to reconcile).
 * A no-op when the scrape returned nothing (offline/seed mode) so seed rows aren't mass-resolved.
 */
async function reconcileJWStaleFaults(jwFaults) {
  if (!jwFaults || jwFaults.length === 0) return [];
  const currentIds = jwFaults.map(f => f.external_id);
  const missingRows = await findOpenFaultsNotIn(SOURCE_JW, currentIds);
  if (missingRows.length === 0) return [];

  const missingIds = missingRows.map(r => r.external_id);
  // Use the most recent last_seen_at across the missing rows as the resolution
  // timestamp; fall back to reported_at, then to now() if neither is set.
  const timestamps = missingRows
    .map(r => new Date(r.last_seen_at || r.reported_at || Date.now()).getTime())
    .filter(t => !isNaN(t));
  const resolvedAt = timestamps.length
    ? new Date(Math.max(...timestamps)).toISOString()
    : new Date().toISOString();

  const resolvedIds = await markFaultsResolved(SOURCE_JW, missingIds, resolvedAt);
  if (resolvedIds.length > 0) {
    console.log(`[ingest] Reconciled ${resolvedIds.length} stale open faults as resolved`);
  }
  return resolvedIds;
}

module.exports = { ingest, scrapeAndIngest, scorePriority, enrichFault };

if (require.main === module) {
  ingest()
    .then(result => {
      console.log(`[ingest] Done. Ingested: ${result.ingested}, Errors: ${result.errors.length}`);
      process.exit(0);
    })
    .catch(err => {
      console.error('[ingest] Fatal error:', err.message);
      process.exit(1);
    });
}