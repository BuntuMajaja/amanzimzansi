/**
 * Submission notification audit queries.
 * One row per (submission, channel, lifecycle stage). Used to track
 * confirmation + status-update deliveries for citizen fault submissions.
 *
 * Does NOT own: HTTP routing, sending providers (see services/notify.js).
 */
const { pool } = require('./index');

async function recordNotification({ submissionId, channel, contact, status, sentAt, error }) {
  const result = await pool.query(
    `INSERT INTO submission_notifications
       (submission_id, channel, contact, status, sent_at, error)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      submissionId,
      channel,
      contact || null,
      status,
      sentAt || null,
      error || null,
    ]
  );
  return result.rows[0];
}

async function listBySubmissionId(submissionId) {
  const result = await pool.query(
    `SELECT * FROM submission_notifications
     WHERE submission_id = $1
     ORDER BY created_at`,
    [submissionId]
  );
  return result.rows;
}

module.exports = { recordNotification, listBySubmissionId };
