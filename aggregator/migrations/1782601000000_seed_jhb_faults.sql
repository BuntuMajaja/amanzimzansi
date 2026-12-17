-- Seed 10 realistic JHB water faults so the feed is populated on first deploy.
-- Safe to re-run: ON CONFLICT DO NOTHING won't overwrite live pipeline data.
INSERT INTO faults (
  external_id, source, fault_type, suburb, area,
  reported_at, status, resolved_at, estimated_resolution_hours,
  water_loss_litres_per_hour, description, source_url,
  severity, ward, priority_score, last_seen_at
) VALUES
-- 1. Sandton burst main (critical, score 43)
(
  'JW-2026-07-05-001', 'jhb_water', 'burst_main', 'Sandton', 'Corner Rivonia Rd & Sandton Dr',
  '2026-07-05 08:00:00+02', 'reported', NULL, 48,
  3200, 'Major burst main on Rivonia Rd causing significant water loss. Road partially flooded. JW crew dispatched.',
  'https://www.jhbwater.org.za/faults', 'critical', 109, 43, '2026-07-06 10:00:00+02'
),
-- 2. Soweto low pressure (medium, score 26)
(
  'JW-2026-07-05-002', 'jhb_water', 'low_pressure', 'Soweto', 'Orlando East — widespread area',
  '2026-07-05 06:30:00+02', 'reported', NULL, 24,
  0, 'Multiple residents reporting no water or very low pressure across Orlando East. Supply disruption linked to maintenance work upstream.',
  'https://www.jhbwater.org.za/faults', 'medium', 89, 26, '2026-07-06 10:00:00+02'
),
-- 3. Alexandra burst main via Twitter (critical, score 47)
(
  'TW-2026-07-05-001', 'twitter', 'burst_main', 'Alexandra', 'Pan Africa Mall area, 18th Ave',
  '2026-07-05 07:15:00+02', 'reported', NULL, 48,
  4100, 'Burst main reported near Pan Africa Mall. Water gushing into street. Residents cut off since early morning.',
  NULL, 'critical', 75, 47, '2026-07-06 10:00:00+02'
),
-- 4. Midrand contamination (high, score 33)
(
  'JW-2026-07-05-003', 'jhb_water', 'contamination', 'Midrand', 'Halfway Gardens, Waterfall Estate',
  '2026-07-05 09:45:00+02', 'attending', NULL, 12,
  800, 'Discoloured brown water reported by multiple households. JW investigating possible pipe breach. Do not use water for drinking.',
  'https://www.jhbwater.org.za/faults', 'high', 101, 33, '2026-07-06 10:00:00+02'
),
-- 5. Fourways leak resolved (low, score 0)
(
  'JW-2026-07-04-001', 'jhb_water', 'leak', 'Fourways', 'Witkoppen Rd near Cedar Square',
  '2026-07-04 14:00:00+02', 'resolved', '2026-07-05 10:30:00+02', 24,
  350, 'Underground leak on Witkoppen Rd. Small but persistent seepage from old asbestos main. Repaired and backfilled.',
  'https://www.jhbwater.org.za/faults', 'low', 93, 0, '2026-07-05 10:30:00+02'
),
-- 6. Orange Farm low pressure (medium, score 19)
(
  'JW-2026-07-05-004', 'jhb_water', 'low_pressure', 'Orange Farm', 'Extension 7, Section D',
  '2026-07-05 05:00:00+02', 'reported', NULL, 36,
  0, 'Zero water pressure in Ext 7 Section D since early morning. Residents cannot access water for basic needs. Elevated area frequently affected.',
  'https://www.jhbwater.org.za/faults', 'medium', 3, 19, '2026-07-06 10:00:00+02'
),
-- 7. Lenasia burst main via Twitter (critical, score 56)
(
  'TW-2026-07-05-002', 'twitter', 'burst_main', 'Lenasia', 'Nirvana Dr & Lenasia Dr intersection',
  '2026-07-04 22:00:00+02', 'reported', NULL, 48,
  5200, 'Massive burst main at Nirvana Dr. Road closed. Water running into storm drain for hours. No response from JW yet.',
  NULL, 'critical', 68, 56, '2026-07-06 10:00:00+02'
),
-- 8. Rosebank leak (low, score 21)
(
  'JW-2026-07-05-005', 'jhb_water', 'leak', 'Rosebank', 'Jan Smuts Ave, near The Zone',
  '2026-07-05 11:00:00+02', 'reported', NULL, 24,
  420, 'Slow leak from pavement joint on Jan Smuts Ave. Not critical but ongoing water loss.',
  'https://www.jhbwater.org.za/faults', 'low', 115, 21, '2026-07-06 10:00:00+02'
),
-- 9. Diepsloot low pressure (medium, score 36)
(
  'JW-2026-07-04-002', 'jhb_water', 'low_pressure', 'Diepsloot', 'Extension 3 and Extension 6',
  '2026-07-04 18:00:00+02', 'reported', NULL, 48,
  0, 'Severely low water pressure affecting two extensions in Diepsloot. Residents filling containers from communal points. Situation ongoing for 16+ hours.',
  'https://www.jhbwater.org.za/faults', 'medium', 43, 36, '2026-07-06 10:00:00+02'
),
-- 10. Midrand burst main (critical, score 49)
(
  'JW-2026-07-05-006', 'jhb_water', 'burst_main', 'Midrand', 'Grand Central, New Road',
  '2026-07-05 03:30:00+02', 'attending', NULL, 24,
  3800, 'Burst main on New Road near Grand Central intersection. JW crew on site. Partial supply restored to some areas pending full repair.',
  'https://www.jhbwater.org.za/faults', 'critical', 101, 49, '2026-07-06 10:00:00+02'
)
ON CONFLICT (external_id) DO NOTHING;
