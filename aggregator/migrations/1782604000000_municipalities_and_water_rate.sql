-- Municipalities reference table (mutable, future-proof for non-JHB cities).
-- Idempotent across the partial-state shapes it might find on retry, in particular
-- the case where a previous run created `municipalities` on a live DB copy without
-- every column this migration references — bringing each one up to spec individually
-- is the only safe way to retry without dropping data.
CREATE TABLE IF NOT EXISTS municipalities (
  id                     SERIAL PRIMARY KEY,
  name                   VARCHAR(120) NOT NULL,
  water_rate_r_per_litre NUMERIC(10,6) NOT NULL,
  created_at             TIMESTAMPTZ DEFAULT NOW(),
  updated_at             TIMESTAMPTZ DEFAULT NOW()
);

-- Defensive column additions for a partially-created table from a prior run.
-- Done BEFORE the INSERT because the INSERT ... ON CONFLICT DO UPDATE references
-- every column, including updated_at, which was missing on the live DB rehearsal.
ALTER TABLE municipalities ADD COLUMN IF NOT EXISTS name                   VARCHAR(120);
ALTER TABLE municipalities ADD COLUMN IF NOT EXISTS water_rate_r_per_litre NUMERIC(10,6);
ALTER TABLE municipalities ADD COLUMN IF NOT EXISTS created_at             TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE municipalities ADD COLUMN IF NOT EXISTS updated_at             TIMESTAMPTZ DEFAULT NOW();

-- Defensive UNIQUE on name: required by ON CONFLICT (name) below. CREATE UNIQUE
-- INDEX IF NOT EXISTS is the only way to add a UNIQUE arbiter without a DO block.
CREATE UNIQUE INDEX IF NOT EXISTS municipalities_name_unique_idx ON municipalities (name);

-- Seed: Johannesburg Water 2024/25 domestic tariff (R23.94/kL = R0.02394/L).
-- ON CONFLICT (name) refreshes the rate column so future tariff changes can be
-- applied by re-running this migration without manual cleanup.
INSERT INTO municipalities (name, water_rate_r_per_litre)
VALUES ('Johannesburg', 0.02394)
ON CONFLICT (name) DO UPDATE
  SET water_rate_r_per_litre = EXCLUDED.water_rate_r_per_litre,
      updated_at = NOW();
