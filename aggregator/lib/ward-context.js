/**
 * Builds the render context for the ward councillor view
 * (views/ward-index.ejs and views/ward.ejs). Composes the ward-level
 * rankings + per-ward fault queue with the JHB tariff plus the
 * accountability-stats computedAt timestamp.
 *
 * Both builders mirror lib/municipality-context.js's pattern: parallel
 * Promise.all fetch with a try/catch fallback so the page still renders
 * when the DB degrades.
 */
const {
  getWardRankings,
  getFaultsForWard,
  getJohannesburgWaterRate,
  getAccountabilityStats,
} = require('../db/faults');

async function buildWardIndexContext() {
  // Parallel fetch — same shape as lib/municipality-context.js. Fallbacks
  // match: empty wards on failure, 0 rate, null computedAt.
  let wards = [];
  let rate = 0;
  let computedAt = null;
  try {
    const [wardRows, rateRow, accountability] = await Promise.all([
      getWardRankings(),
      getJohannesburgWaterRate(),
      getAccountabilityStats(),
    ]);
    wards = wardRows;
    rate = rateRow;
    computedAt = accountability?.computedAt || null;
  } catch (err) {
    console.error('[buildWardIndexContext] ward query failed:', err.message);
  }

  // Cheap summary derived from the same rows the table renders, so the
  // numbers in the strip never diverge from what's listed below.
  const totalWards = wards.length;
  const totalActiveAcrossWards = wards.reduce((s, w) => s + (w.activeCount || 0), 0);

  return {
    wards,
    rate,
    computedAt,
    totalWards,
    totalActiveAcrossWards,
  };
}

async function buildWardDetailContext(wardCode) {
  // Parallel fetch — both the per-ward faults and the ward rankings go in the
  // same Promise.all so we cut one round-trip vs. a serial check. torn-down
  // data still renders because every consumer falls back to []/0/null on
  // error, which lets the notFound check below do the right thing.
  let faults = [];
  let wards = [];
  let rate = 0;
  let computedAt = null;
  try {
    const [faultRows, wardRows, rateRow, accountability] = await Promise.all([
      getFaultsForWard(wardCode, { limit: 25 }),
      getWardRankings(),
      getJohannesburgWaterRate(),
      getAccountabilityStats(),
    ]);
    faults = faultRows;
    wards = wardRows;
    rate = rateRow;
    computedAt = accountability?.computedAt || null;
  } catch (err) {
    console.error('[buildWardDetailContext] ward query failed:', err.message);
  }

  // A ward shows up in the rankings only when it has active faults with a
  // non-NULL ward number. Both "no faults" and "no such ward" → 404 here.
  const wardSummary = wards.find(w => String(w.ward) === String(wardCode)) || null;
  if (!wardSummary) {
    return { notFound: true, ward_code: wardCode };
  }

  return {
    ward_code: wardCode,
    faults,
    topFaults: faults.slice(0, 10),
    rate,
    computedAt,
    wardSummary,
  };
}

module.exports = { buildWardIndexContext, buildWardDetailContext };
