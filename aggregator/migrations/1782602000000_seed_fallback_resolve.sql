-- One-time seed-fallback reconciliation.
-- The seeded faults in 1782601000000_seed_jhb_faults.sql were inserted with
-- status='reported'/'attending' so the landing page had data on first deploy.
-- Most of those rows are not on the live JW portal today; mark them resolved
-- so the feed starts from a clean state. Idempotent: the status guard keeps
-- re-runs from bumping resolved_at on already-closed rows.
-- Fourways (JW-2026-07-04-001) is intentionally excluded — it was already
-- resolved in the seed.
UPDATE faults
SET status = 'resolved',
    resolved_at = COALESCE(last_seen_at, reported_at, NOW()),
    updated_at = NOW()
WHERE external_id IN (
  'JW-2026-07-05-001',
  'JW-2026-07-05-002',
  'TW-2026-07-05-001',
  'JW-2026-07-05-003',
  'JW-2026-07-05-004',
  'TW-2026-07-05-002',
  'JW-2026-07-05-005',
  'JW-2026-07-04-002',
  'JW-2026-07-05-006'
)
AND status <> 'resolved';
