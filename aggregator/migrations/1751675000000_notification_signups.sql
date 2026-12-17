CREATE TABLE IF NOT EXISTS notification_signups (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  signup_type VARCHAR(50) NOT NULL DEFAULT 'citizen',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notification_signups_email_idx ON notification_signups (email);
CREATE INDEX IF NOT EXISTS notification_signups_type_idx ON notification_signups (signup_type);
