-- JHB water faults aggregation table
CREATE TABLE IF NOT EXISTS faults (
  id SERIAL PRIMARY KEY,
  external_id VARCHAR(255) UNIQUE,           -- ID from source system
  source VARCHAR(50) NOT NULL,               -- 'jhb_water', 'twitter', 'community', etc.
  fault_type VARCHAR(50) NOT NULL,            -- 'burst_main', 'low_pressure', 'contamination', 'leak', 'other'
  suburb VARCHAR(255) NOT NULL,
  area VARCHAR(255),                         -- e.g. "near Corner of X and Y"
  reported_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'reported',  -- 'reported', 'attending', 'resolved', 'unknown'
  resolved_at TIMESTAMPTZ,
  estimated_resolution_hours NUMERIC(6,2),    -- JW SLA estimate
  water_loss_litres_per_hour NUMERIC(10,1),   -- Estimated R/hour figure derived from this
  description TEXT,
  source_url VARCHAR(500),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS faults_status_idx ON faults (status);
CREATE INDEX IF NOT EXISTS faults_suburb_idx ON faults (suburb);
CREATE INDEX IF NOT EXISTS faults_reported_at_idx ON faults (reported_at DESC);
CREATE INDEX IF NOT EXISTS faults_source_idx ON faults (source);

-- Track ingestion runs for monitoring
CREATE TABLE IF NOT EXISTS ingestion_runs (
  id SERIAL PRIMARY KEY,
  source VARCHAR(100) NOT NULL,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  records_ingested INT DEFAULT 0,
  errors TEXT
);