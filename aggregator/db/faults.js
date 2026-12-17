/**
 * Fault queries — read/write for JHB water faults table.
 * Does NOT own: API routing, business logic, UI.
 */
const { pool } = require('./index');
const { isValidSlug, METRO_SLUG_TO_NAME, DEFAULT_METRO_SLUG } = require('../lib/metro-options');


// Upsert a fault, including new severity/ward/priority_score/last_seen fields.
// `first_action_at` is set once on INSERT (preserved across subsequent upserts) so the
// accountability resolution clock can't drift forward on later scrapes.
async function upsertFault(data) {
  const {
    external_id, source, fault_type, suburb, area,
    reported_at, status, resolved_at, estimated_resolution_hours,
    water_loss_litres_per_hour, description, source_url,
    severity, ward, priority_score, last_seen_at,
    first_action_at,
  } = data;

  const result = await pool.query(
    `INSERT INTO faults (
      external_id, source, fault_type, suburb, area,
      reported_at, status, resolved_at, estimated_resolution_hours,
      water_loss_litres_per_hour, description, source_url,
      severity, ward, priority_score, last_seen_at, first_action_at,
      updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, NOW())
    ON CONFLICT (external_id) DO UPDATE SET
      status = EXCLUDED.status,
      resolved_at = EXCLUDED.resolved_at,
      severity = EXCLUDED.severity,
      ward = EXCLUDED.ward,
      priority_score = EXCLUDED.priority_score,
      last_seen_at = EXCLUDED.last_seen_at,
      source_url = EXCLUDED.source_url,
      updated_at = NOW()
    RETURNING *`,
    [
      external_id, source, fault_type, suburb, area,
      reported_at, status, resolved_at, estimated_resolution_hours,
      water_loss_litres_per_hour, description, source_url,
      severity || 'medium', ward || null, priority_score || null, last_seen_at || new Date().toISOString(),
      first_action_at || null,
    ]
  );
  return result.rows[0];
}

// Batch upsert for efficiency when ingesting multiple faults.
async function upsertFaultsBatch(faults) {
  const results = [];
  for (const fault of faults) {
    results.push(await upsertFault(fault));
  }
  return results;
}

// List faults with optional suburb/status/severity filter, ordered newest first or by priority.
async function listFaults({ suburb, status, severity, sort = 'newest', limit = 100 } = {}) {
  const params = [];
  const conditions = [];
  if (suburb) { params.push(`%${suburb}%`); conditions.push(`suburb ILIKE $${params.length}`); }
  if (status) { params.push(status); conditions.push(`status = $${params.length}`); }
  if (severity) { params.push(severity); conditions.push(`severity = $${params.length}`); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = sort === 'priority'
    ? 'priority_score DESC NULLS LAST, reported_at DESC'
    : 'reported_at DESC';
  params.push(limit);
  return pool.query(
    `SELECT * FROM faults ${where} ORDER BY ${orderBy} LIMIT $${params.length}`,
    params
  ).then(r => r.rows);
}

// Priority-ordered faults for B2G dashboard: highest priority first.
async function listPriorityFaults({ limit = 50 } = {}) {
  return pool.query(
    `SELECT * FROM faults
     WHERE status IN ('reported', 'attending')
     ORDER BY priority_score DESC NULLS LAST, reported_at DESC
     LIMIT $1`,
    [limit]
  ).then(r => r.rows);
}

// Aggregate stats for SLA display.
async function getSLAStats() {
  const active = await pool.query(
    `SELECT COUNT(*) as active FROM faults WHERE status IN ('reported','attending')`
  );
  const resolved = await pool.query(
    `SELECT COUNT(*) as total,
            COUNT(resolved_at) as resolved_count,
            AVG(EXTRACT(EPOCH FROM (resolved_at - COALESCE(first_action_at, last_seen_at, reported_at)))/3600) FILTER (WHERE resolved_at IS NOT NULL) as avg_hours_to_resolve,
            COUNT(CASE WHEN status = 'resolved' AND resolved_at <= COALESCE(first_action_at, last_seen_at, reported_at) + (estimated_resolution_hours || ' hours')::interval THEN 1 END) as sla_met
     FROM faults`
  );
  return {
    active: parseInt(active.rows[0].active),
    total: parseInt(resolved.rows[0].total),
    resolvedCount: parseInt(resolved.rows[0].resolved_count),
    avgHoursToResolve: parseFloat(resolved.rows[0].avg_hours_to_resolve || 0),
  };
}

// Water loss stats for cost ticker.
// Accepts { metro = 'johannesburg' } so the same audit guarantee holds for
// all metros — the rate and source attribution live in `municipalities`
// and are surfaced next to every figure that uses them. Slug is resolved to
// display name upstream; the SQL then CROSS JOIN-attaches the metro row so
// the rate is computed alongside the loss and supplied to the caller.
async function getActiveFaultsWaterLoss({ metro = DEFAULT_METRO_SLUG } = {}) {
  const safeSlug = isValidSlug(metro) ? metro : DEFAULT_METRO_SLUG;
  const displayName = METRO_SLUG_TO_NAME[safeSlug];
  const result = await pool.query(
    `SELECT COALESCE(SUM(water_loss_litres_per_hour), 0) as total_loss_per_hour,
            COUNT(*) as active_count,
            m.name as metro_name,
            m.water_rate_r_per_litre as rate,
            m.tariff_source_label as tariff_source_label,
            m.tariff_source_url as tariff_source_url
     FROM faults
     CROSS JOIN (
       SELECT name, water_rate_r_per_litre, tariff_source_label, tariff_source_url
       FROM municipalities
       WHERE LOWER(name) = LOWER($1)
       LIMIT 1
     ) m
     WHERE faults.status IN ('reported','attending')`,
    [displayName]
  );
  return {
    totalLitresPerHour: parseFloat(result.rows[0].total_loss_per_hour),
    activeCount: parseInt(result.rows[0].active_count),
    waterRateRPerLitre: parseFloat(result.rows[0]?.rate) || 0,
    metroName: result.rows[0]?.metro_name || displayName,
    tariffSourceLabel: result.rows[0]?.tariff_source_label || null,
    tariffSourceUrl: result.rows[0]?.tariff_source_url || null,
  };
}

// Single source of truth for the JHB water tariff. Read by every consumer
// that needs to render "Cost of Water Lost" so future rate updates land in
// one place. Returns 0 if the row is missing/degenerate.
async function getJohannesburgWaterRate() {
  const r = await pool.query(
    `SELECT water_rate_r_per_litre FROM municipalities WHERE name = 'Johannesburg' LIMIT 1`
  );
  return parseFloat(r.rows[0]?.water_rate_r_per_litre) || 0;
}

// Ward-level rankings for the councillor engagement dashboard.
// Same CROSS JOIN pattern as getMunicipalityRankedOpenFaults so every ward row
// carries the rate it was computed at — keeps cost-per-hour auditable end-to-end
// without a second round-trip. NULL wards are filtered out of the GROUP BY
// because the councillor view is only useful for numbered constituencies.
async function getWardRankings() {
  const result = await pool.query(
    `SELECT f.ward AS ward,
            COUNT(*) AS active_count,
            SUM(f.water_loss_litres_per_hour) AS total_loss_per_hour,
            SUM(f.water_loss_litres_per_hour * m.water_rate_r_per_litre) AS total_cost_per_hour
     FROM faults f
     CROSS JOIN (
       SELECT water_rate_r_per_litre
       FROM municipalities
       WHERE name = 'Johannesburg'
       LIMIT 1
     ) m
     WHERE f.status IN ('reported', 'attending')
       AND f.ward IS NOT NULL
     GROUP BY f.ward
     ORDER BY total_cost_per_hour DESC NULLS LAST,
              total_loss_per_hour DESC NULLS LAST,
              active_count DESC`
  );
  return result.rows.map(r => ({
    ward: r.ward,
    activeCount: parseInt(r.active_count),
    totalLossPerHour: parseFloat(r.total_loss_per_hour) || 0,
    totalCostPerHour: parseFloat(r.total_cost_per_hour) || 0,
  }));
}

// Open faults scoped to a single ward, ranked by financial impact.
// Reuses the same cost-per-hour and unresolved-hours expressions as the
// municipality query so both views stay numerically consistent.
// `days_open` is computed off `reported_at` (not the response clock) because
// that's the metric a councillor acts on — "how long has the fault been stuck open".
async function getFaultsForWard(ward, { limit = 10 } = {}) {
  const result = await pool.query(
    `SELECT f.*,
            EXTRACT(EPOCH FROM (NOW() - COALESCE(f.first_action_at, f.last_seen_at, f.reported_at))) / 3600 AS hours_unresolved,
            EXTRACT(EPOCH FROM (NOW() - f.reported_at)) / 86400 AS days_open,
            f.water_loss_litres_per_hour * m.water_rate_r_per_litre AS cost_per_hour
     FROM faults f
     CROSS JOIN (
       SELECT water_rate_r_per_litre
       FROM municipalities
       WHERE name = 'Johannesburg'
       LIMIT 1
     ) m
     WHERE f.status IN ('reported', 'attending')
       AND f.ward = $1
     ORDER BY cost_per_hour DESC NULLS LAST,
              hours_unresolved DESC NULLS LAST
     LIMIT $2`,
    [ward, limit]
  );
  return result.rows;
}

// Open faults ranked for the municipality engagement dashboard.
// CROSS JOIN-attaches the JHB tariff so every row carries the rate it was
// computed at — making cost_per_hour auditable end-to-end without a second
// round-trip. Ranking is fully DB-side (no JS post-sort) so two consecutive
// runs against unchanged data are byte-identical.
async function getMunicipalityRankedOpenFaults({ limit = 100 } = {}) {
  const result = await pool.query(
    `SELECT f.*,
            EXTRACT(EPOCH FROM (NOW() - COALESCE(f.first_action_at, f.last_seen_at, f.reported_at))) / 3600 AS hours_unresolved,
            f.water_loss_litres_per_hour * m.water_rate_r_per_litre AS cost_per_hour
     FROM faults f
     CROSS JOIN (
       SELECT water_rate_r_per_litre
       FROM municipalities
       WHERE name = 'Johannesburg'
       LIMIT 1
     ) m
     WHERE f.status IN ('reported', 'attending')
     ORDER BY hours_unresolved DESC NULLS LAST,
              cost_per_hour DESC NULLS LAST,
              f.water_loss_litres_per_hour DESC NULLS LAST
     LIMIT $1`,
    [limit]
  );
  return result.rows;
}

// Get all distinct suburbs for the filter dropdown.
async function getDistinctSuburbs() {
  const result = await pool.query(
    `SELECT DISTINCT suburb FROM faults ORDER BY suburb`
  );
  return result.rows.map(r => r.suburb);
}

// Get faults by source for pipeline monitoring.
async function getFaultsBySource(source) {
  return pool.query(
    `SELECT * FROM faults WHERE source = $1 ORDER BY reported_at DESC LIMIT 500`,
    [source]
  ).then(r => r.rows);
}

// Return open faults for a source whose external_id is NOT in the supplied batch.
// Used by the reconciler to find rows that dropped off the live portal.
async function findOpenFaultsNotIn(source, externalIds) {
  const result = await pool.query(
    `SELECT external_id, last_seen_at, reported_at
     FROM faults
     WHERE source = $1
       AND status IN ('reported','attending')
       AND external_id <> ALL($2)`,
    [source, externalIds]
  );
  return result.rows;
}

// Mark a set of faults as resolved. Returns the external_ids of newly-resolved rows.
// Idempotent: only touches rows whose status is not already 'resolved'.
async function markFaultsResolved(source, externalIds, resolvedAt) {
  if (!externalIds || externalIds.length === 0) return [];
  const result = await pool.query(
    `UPDATE faults
     SET status = 'resolved', resolved_at = $3, updated_at = NOW()
     WHERE source = $1
       AND status <> 'resolved'
       AND external_id = ANY($2)
     RETURNING external_id`,
    [source, externalIds, resolvedAt]
  );
  return result.rows.map((r) => r.external_id);
}

// Accountability stats: median resolution (MTD + YTD), active water loss, data range.
// Uses MEDIAN (percentile_cont 0.5) — not mean — for resolution time per spec requirement.
// Falls back to nulls gracefully so the page still renders if data is sparse.
// Accepts { metro = 'johannesburg' } so the cost figure + attribution switch
// alongside the active water loss (median resolution time is metro-agnostic —
// it measures JW's response speed, not the active metro). The rate row is
// resolved in its own query because the median aggregates don't need it
// joined into every row.
async function getAccountabilityStats({ metro = DEFAULT_METRO_SLUG } = {}) {
  const safeSlug = isValidSlug(metro) ? metro : DEFAULT_METRO_SLUG;
  const displayName = METRO_SLUG_TO_NAME[safeSlug];
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    const [mtdMedian, ytdMedian, activeLoss, dataRange, rateRow] = await Promise.all([
      pool.query(`
        SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (
          ORDER BY EXTRACT(EPOCH FROM (resolved_at - COALESCE(first_action_at, last_seen_at, reported_at)))/3600
        ) as median_hours
        FROM faults
        WHERE resolved_at IS NOT NULL
          AND resolved_at >= $1
          AND resolved_at <= NOW()
      `, [startOfMonth.toISOString()]),
      pool.query(`
        SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (
          ORDER BY EXTRACT(EPOCH FROM (resolved_at - COALESCE(first_action_at, last_seen_at, reported_at)))/3600
        ) as median_hours
        FROM faults
        WHERE resolved_at IS NOT NULL
          AND resolved_at >= $1
          AND resolved_at <= NOW()
      `, [startOfYear.toISOString()]),
      pool.query(`
        SELECT COALESCE(SUM(water_loss_litres_per_hour), 0) as total_loss_per_hour,
               COUNT(*)                      as active_count,
               NOW()                         as computed_at
        FROM faults WHERE status IN ('reported','attending')
      `),
      pool.query(`SELECT MIN(reported_at) as earliest FROM faults`),
      pool.query(
        `SELECT name as metro_name,
                water_rate_r_per_litre as rate,
                tariff_source_label,
                tariff_source_url
         FROM municipalities
         WHERE LOWER(name) = LOWER($1)
         LIMIT 1`,
        [displayName]
      ),
    ]);

    const rateRowData = rateRow.rows[0] || {};
    const costPerLitre = parseFloat(rateRowData.rate) || 0;

    return {
      medianResolutionHours: {
        mtd: parseFloat(mtdMedian.rows[0]?.median_hours) || null,
        ytd: parseFloat(ytdMedian.rows[0]?.median_hours) || null,
      },
      activeWaterLossLpH: parseFloat(activeLoss.rows[0]?.total_loss_per_hour) || 0,
      activeFaultCount: parseInt(activeLoss.rows[0]?.active_count) || 0,
      computedAt: activeLoss.rows[0]?.computed_at || null,
      costPerLitre,
      metroName: rateRowData.metro_name || displayName,
      tariffSourceLabel: rateRowData.tariff_source_label || null,
      tariffSourceUrl: rateRowData.tariff_source_url || null,
      dataSince: dataRange.rows[0]?.earliest || null,
    };
  } catch (err) {
    console.error('[getAccountabilityStats] error:', err.message);
    return {
      medianResolutionHours: { mtd: null, ytd: null },
      activeWaterLossLpH: 0,
      activeFaultCount: 0,
      computedAt: null,
      costPerLitre: 0,
      metroName: displayName,
      tariffSourceLabel: null,
      tariffSourceUrl: null,
      dataSince: null,
    };
  }
}

module.exports = {
  upsertFault,
  upsertFaultsBatch,
  listFaults,
  listPriorityFaults,
  getSLAStats,
  getActiveFaultsWaterLoss,
  getDistinctSuburbs,
  getFaultsBySource,
  getAccountabilityStats,
  findOpenFaultsNotIn,
  markFaultsResolved,
  getJohannesburgWaterRate,
  getMunicipalityRankedOpenFaults,
  getWardRankings,
  getFaultsForWard,
};