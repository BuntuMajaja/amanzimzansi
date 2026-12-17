-- Audit table for citizen-notify deliveries on citizen fault submissions.
-- submission_id is the citizen-facing external_id (`COMM-<ts>-<rand>`) the
-- POST handler mints, so a notify row stays linked to the same identity
-- the citizen submitted against even though faults.id is a serial PK.

CREATE TABLE IF NOT EXISTS submission_notifications (
  id SERIAL PRIMARY KEY,
  submission_id VARCHAR(255) NOT NULL,
  channel VARCHAR(50) NOT NULL,
  contact VARCHAR(255),
  status VARCHAR(50) NOT NULL,
  sent_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS submission_notifications_submission_id_idx
  ON submission_notifications (submission_id);
CREATE INDEX IF NOT EXISTS submission_notifications_status_idx
  ON submission_notifications (status);
