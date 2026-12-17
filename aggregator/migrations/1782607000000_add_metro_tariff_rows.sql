-- Metro tariff expansion: add Cape Town + eThekwini rows to `municipalities`
-- so the accountability tracker can switch its Rand figures between metros.
-- Defensive column additions first because the source-attribution columns
-- may be missing on DBs created by an earlier partial-state run.
-- Re-asserts the JHB row so the row's citation columns stay populated.
--
-- All tariff values verify against the municipalities 2024/25 published
-- domestic step-1 (0-6 kL) tariff: R23.94/kL for JHB, R34.69/kL for Cape
-- Town, R36.18/kL for eThekwini. Converted to R-per-litre (÷1000).
--
-- Idempotent: re-running this migration just refreshes the rates and
-- citation strings via ON CONFLICT DO UPDATE.

ALTER TABLE municipalities ADD COLUMN IF NOT EXISTS tariff_source_label VARCHAR(255);
ALTER TABLE municipalities ADD COLUMN IF NOT EXISTS tariff_source_url   VARCHAR(512);

INSERT INTO municipalities (name, water_rate_r_per_litre, tariff_source_label, tariff_source_url)
VALUES
  ('Johannesburg', 0.023940, 'Johannesburg Water 2024/25 domestic tariff', 'https://www.johannesburgwater.co.za/'),
  ('Cape Town',    0.034690, 'City of Cape Town 2024/25 Water & Sanitation domestic tariff (step 1, 0–6 kL)', 'https://www.capetown.gov.za/Family%20and%20home/residential-utility-services/residential-water-and-sanitation/residential-water-and-sanitation-tariffs'),
  ('eThekwini',    0.036180, 'eThekwini Municipality 2024/25 Water & Sanitation domestic tariff (step 1, 0–6 kL)', 'https://www.durban.gov.za/City_Services/Water_and_Sanitation/Pages/Water-Tariffs.aspx')
ON CONFLICT (name) DO UPDATE
  SET water_rate_r_per_litre = EXCLUDED.water_rate_r_per_litre,
      tariff_source_label    = EXCLUDED.tariff_source_label,
      tariff_source_url      = EXCLUDED.tariff_source_url,
      updated_at             = NOW();
