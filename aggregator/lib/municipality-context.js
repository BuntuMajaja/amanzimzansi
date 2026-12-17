/**
 * Builds the render context for the municipality engagement dashboard
 * (views/municipality.ejs). Composes the ranked fault queue with the JHB
 * tariff plus the accountability-stats computedAt timestamp.
 */
const {
  getMunicipalityRankedOpenFaults,
  getJohannesburgWaterRate,
  getAccountabilityStats,
} = require('../db/faults');

// Slug → display name. Keep this in the context layer so route stays dumb.
const SLUG_TO_NAME = {
  'johannesburg-water': 'Johannesburg Water',
};

function getMunicipalityName(slug) {
  return SLUG_TO_NAME[slug] || null;
}

async function buildMunicipalityContext(slug) {
  const municipalityName = getMunicipalityName(slug);
  if (!municipalityName) {
    return { notFound: true, slug };
  }

  // Parallel fetch — same shape as routes/faults.js stats endpoint.
  // faults failure falls back to an empty list (mirrors
  // getAccountabilityStats's try/catch fallback at db/faults.js) so the
  // page still renders when DB is degraded; rate failure falls back to 0
  // so the cost column degrades to "—" instead of throwing.
  let faults = [];
  let rate = 0;
  let computedAt = null;
  try {
    const [faultRows, rateRow, accountability] = await Promise.all([
      getMunicipalityRankedOpenFaults(),
      getJohannesburgWaterRate(),
      getAccountabilityStats(),
    ]);
    faults = faultRows;
    rate = rateRow;
    computedAt = accountability?.computedAt || null;
  } catch (err) {
    console.error('[buildMunicipalityContext] fault query failed:', err.message);
  }

  return {
    slug,
    municipalityName,
    rate,
    faults,
    computedAt,
  };
}

module.exports = { buildMunicipalityContext, getMunicipalityName, SLUG_TO_NAME };
