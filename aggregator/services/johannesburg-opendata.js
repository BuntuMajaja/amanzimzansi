/**
 * City of Joburg OpenData fault feed connector.
 *
 * Pulls the public CoJ OpenData JSON dataset of current water faults and
 * normalizes each row to the same canonical schema used by services/jw-scraper.js,
 * so the upsert in db/faults.js handles both sources identically.
 *
 * Does NOT own: database writes, job scheduling, app routing.
 * Run via: node services/johannesburg-opendata.js (standalone or as part of ingest.js)
 */

const JW_OPENDATA_URL =
  'https://joburg-open-data.azureedge.net/datasets/ws-water-shedding/current/data';

const SOURCE = 'jhb_opendata';

const { normalizeFaultRecord, inferSeverity } = require('./jw-scraper');

/**
 * Fetch the City of Joburg OpenData JSON fault feed.
 * Returns an array of raw records on success; returns [] on any network or
 * non-2xx error so callers can still log an ingestion run with 0 records
 * (matches the offline-mode contract used by services/jw-scraper.js).
 */
async function fetchOpenDataFaults() {
  try {
    const response = await fetch(JW_OPENDATA_URL, {
      headers: {
        'User-Agent': 'AmanziMzansi/1.0',
      },
    });
    if (!response.ok) throw new Error(`CoJ OpenData HTTP ${response.status}`);

    const json = await response.json();
    return parseOpenDataRecords(json);
  } catch (err) {
    console.warn(`[johannesburg-opendata] Fetch failed (${err.message}), using offline mode`);
    return [];
  }
}

/**
 * Map a raw CoJ OpenData record into our canonical fault schema.
 * Mirrors the shape produced by services/jw-scraper.js so db/faults.js
 * (upsertFault, UNIQUE on external_id) handles both sources identically.
 *
 * `id` is namespaced with a 'JOD-' prefix so it cannot collide with JW portal
 * 'JW-' external_ids on the UNIQUE constraint.
 */
function parseOpenDataRecords(records) {
  if (!Array.isArray(records)) return [];

  const faults = [];
  for (const raw of records) {
    if (!raw || typeof raw !== 'object') {
      console.warn('[johannesburg-opendata] Dropping non-object record');
      continue;
    }
    const id = raw.id ?? raw.reference ?? raw.ref_no;
    if (!id) {
      console.warn('[johannesburg-opendata] Dropping record with no id');
      continue;
    }

    const area = raw.address || raw.area || raw.location || null;
    const fault_type = mapOpenDataFaultType(raw);
    const normalized = normalizeFaultRecord({
      external_id: `JOD-${String(id).replace(/\//g, '-')}`,
      area,
      fault_type,
      status: mapOpenDataStatus(raw),
      reported_at: parseOpenDataDate(raw.reported || raw.reported_at),
      resolved_at: parseOpenDataDate(raw.resolved || raw.resolved_at) || null,
      description: raw.description || raw.notes || null,
      source: SOURCE,
      source_url: raw.url || raw.source_url || null,
      suburb: raw.suburb || raw.neighbourhood || null,
      ward: raw.ward != null ? String(raw.ward) : null,
      severity: raw.severity || null,
      estimated_resolution_hours: toNumber(raw.estimated_resolution_hours ?? raw.sla_hours),
      water_loss_litres_per_hour: toNumber(raw.water_loss_litres_per_hour ?? raw.water_loss),
    });
    if (normalized) faults.push(normalized);
  }
  return faults;
}

function mapOpenDataFaultType(raw) {
  const field = raw.type || raw.category || raw.fault_type || '';
  const lower = String(field).toLowerCase();
  if (lower.includes('burst')) return 'burst_main';
  if (lower.includes('leak')) return 'leak';
  if (lower.includes('pressure') || lower.includes('no water') || lower.includes('low water')) return 'low_pressure';
  if (lower.includes('contaminat') || lower.includes('discolor') || lower.includes('quality')) return 'contamination';
  return 'other';
}

function mapOpenDataStatus(raw) {
  const field = raw.status || raw.state || '';
  const lower = String(field).toLowerCase();
  if (lower.includes('resolved') || lower.includes('complete')) return 'resolved';
  if (lower.includes('attending') || lower.includes('in progress')) return 'attending';
  if (lower.includes('pending') || lower.includes('reported') || lower.includes('open')) return 'reported';
  return 'unknown';
}

function parseOpenDataDate(value) {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function toNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return isNaN(n) ? null : n;
}

/**
 * Main entry point for CLI use: node services/johannesburg-opendata.js
 */
async function main() {
  require('../db/index'); // ensure pool initialized
  const { scrapeAndIngest } = require('./ingest');

  const faults = await fetchOpenDataFaults();
  if (!faults.length) {
    console.log('[johannesburg-opendata] No faults fetched — feed unreachable or empty');
    process.exit(0);
  }

  await scrapeAndIngest(faults, SOURCE);
  console.log(`[johannesburg-opendata] Done. Ingested ${faults.length} faults from CoJ OpenData.`);
  process.exit(0);
}

if (require.main === module) {
  main().catch(err => {
    console.error('[johannesburg-opendata] Fatal error:', err.message);
    process.exit(1);
  });
}

module.exports = {
  fetchOpenDataFaults,
  parseOpenDataRecords,
};
