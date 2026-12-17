-- Extend faults schema with severity, ward, and priority scoring fields
-- Also add ingestion run tracking for SLA monitoring

ALTER TABLE faults ADD COLUMN IF NOT EXISTS severity VARCHAR(20) DEFAULT 'medium';
ALTER TABLE faults ADD COLUMN IF NOT EXISTS ward VARCHAR(50);
ALTER TABLE faults ADD COLUMN IF NOT EXISTS priority_score NUMERIC(5,2);  -- 0-100, higher = more urgent
ALTER TABLE faults ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;     -- last time source confirmed this fault active

CREATE INDEX IF NOT EXISTS faults_severity_idx ON faults (severity);
CREATE INDEX IF NOT EXISTS faults_ward_idx ON faults (ward);
CREATE INDEX IF NOT EXISTS faults_priority_score_idx ON faults (priority_score DESC);