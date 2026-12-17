-- First-action timestamp: when JW first engaged with a fault (NULL before schema existed
-- or for legacy/backfilled rows). Nullable is intentional — the SQL uses COALESCE to fall
-- back to last_seen_at then reported_at so behaviour stays defined on legacy data.
ALTER TABLE faults ADD COLUMN IF NOT EXISTS first_action_at TIMESTAMPTZ;
