/**
 * Ingestion run tracking — logs each data ingestion job for monitoring.
 * Does NOT own: scraping logic, fault writes, job scheduling.
 */
const { pool } = require('./index');

// Start a new ingestion run and return its ID.
async function startRun(source) {
  const result = await pool.query(
    `INSERT INTO ingestion_runs (source, started_at) VALUES ($1, NOW()) RETURNING id`,
    [source]
  );
  return result.rows[0].id;
}

// Record completion of an ingestion run.
async function completeRun(runId, recordsIngested, errors = []) {
  const errorStr = errors.length ? errors.slice(0, 20).join('; ') : null;
  await pool.query(
    `UPDATE ingestion_runs
     SET completed_at = NOW(), records_ingested = $2, errors = $3
     WHERE id = $1`,
    [runId, recordsIngested, errorStr]
  );
}

// Get recent ingestion runs for monitoring.
async function getRecentRuns({ limit = 10 } = {}) {
  return pool.query(
    `SELECT * FROM ingestion_runs ORDER BY started_at DESC LIMIT $1`,
    [limit]
  ).then(r => r.rows);
}

// Get last successful run for a given source.
async function getLastSuccessfulRun(source) {
  return pool.query(
    `SELECT * FROM ingestion_runs
     WHERE source = $1 AND records_ingested > 0 AND completed_at IS NOT NULL
     ORDER BY started_at DESC LIMIT 1`,
    [source]
  ).then(r => r.rows[0] || null);
}

module.exports = { startRun, completeRun, getRecentRuns, getLastSuccessfulRun };