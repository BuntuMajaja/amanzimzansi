/**
 * Public data feed routes — stable JSON surfaces for external consumers
 * (journalists, CMSes, scrapers) so they can quote numbers without scraping HTML.
 */
const express = require('express');
const router = express.Router();
const { getAccountabilityStats } = require('../db/faults');
const { SLUG_TO_NAME } = require('../lib/municipality-context');

const SOURCES = {
  portal:          { label: 'Johannesburg Water fault portal', url: 'https://www.johannesburgwater.co.za/current-faults/' },
  twitter:         { label: '@JHBWater on X (Twitter)',        url: 'https://twitter.com/JHBWater' },
  facebook:        { label: 'Johannesburg Water Facebook',     url: 'https://www.facebook.com/JohannesburgWater' },
  linkedin:        { label: 'Johannesburg Water LinkedIn',     url: 'https://www.linkedin.com/company/johannesburg-water' },
  callCentre:      { label: 'JW call centre',                  url: 'tel:+27116881699' },
  dataPlatformUrl: { label: 'AmanziMzansi landing',            url: 'https://amanzimzansi.polsia.app' },
};

const METHODOLOGY = [
  "Active water loss = SUM(water_loss_litres_per_hour) over faults WHERE status IN ('reported','attending').",
  'Cost of water lost = active water loss × municipalities.water_rate_r_per_litre (Johannesburg Water 2024/25 domestic tariff).',
  'Median resolution time = PERCENTILE_CONT(0.5) of (resolved_at − first_action_at) in hours, MTD and YTD.',
  'Clock starts at first_action_at (JW\'s first engagement), falling back to last_seen_at then reported_at for older rows.',
];

function buildPayload(stats) {
  const activeWaterLossRPerHour = Number(
    (stats.activeWaterLossLpH * stats.costPerLitre).toFixed(0)
  );
  return {
    municipality: SLUG_TO_NAME['johannesburg-water'],
    asOf: stats.computedAt,
    tariff: { currency: 'ZAR', rateRPerLitre: stats.costPerLitre },
    headline: {
      activeWaterLoss: {
        value: stats.activeWaterLossLpH,
        unit: 'L/hr',
        faultCount: stats.activeFaultCount,
      },
      costOfWaterLost: { value: activeWaterLossRPerHour, unit: 'R/hr' },
      medianResolutionTime: {
        value: stats.medianResolutionHours.mtd,
        unit: 'hours',
        ytd: stats.medianResolutionHours.ytd,
      },
    },
    dataSince: stats.dataSince,
    sources: SOURCES,
    methodology: METHODOLOGY,
  };
}

// GET /api/feed/journalist.json — headline accountability figures
// alongside tariff, as-of timestamp, and source/methodology links so a
// reporter can quote every number on air or in copy.
router.get('/journalist.json', async (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    const stats = await getAccountabilityStats();
    res.json(buildPayload(stats));
  } catch (err) {
    // getAccountabilityStats already swallows DB errors and returns a zero
    // shape, so reaching this branch means something unexpected fell over.
    // Still serve 200 with the zero fallback rather than 500—downstream CMSes
    // must not break when our pipeline hiccups.
    console.error('[/api/feed/journalist.json] error:', err.message);
    res.json(buildPayload({
      medianResolutionHours: { mtd: null, ytd: null },
      activeWaterLossLpH: 0,
      activeFaultCount: 0,
      computedAt: null,
      costPerLitre: 0,
      dataSince: null,
    }));
  }
});

module.exports = router;
