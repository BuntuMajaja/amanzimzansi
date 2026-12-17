/**
 * Builds the render context passed to `views/layout.ejs`.
 * Also loads the initial set of suburbs for the filter dropdown.
 */
const fs = require('fs');
const path = require('path');
const { pool } = require('../db/index');
const { METRO_SLUGS, METRO_SLUG_TO_NAME, DEFAULT_METRO_SLUG } = require('./metro-options');

const CSS_DIR = path.join(__dirname, '..', 'public', 'css');

function buildThemeCSS() {
  if (!fs.existsSync(CSS_DIR)) return '';
  const files = fs.readdirSync(CSS_DIR)
    .filter(f => f.endsWith('.css'))
    .sort();
  if (files.length === 0) return '';
  return files.map(f => `<link rel="stylesheet" href="/css/${f}">`).join('\n');
}

function buildAnalyticsSnippet() {
  return ''; // no third-party analytics
}

async function loadSuburbs() {
  try {
    const result = await pool.query(
      `SELECT DISTINCT suburb FROM faults ORDER BY suburb`
    );
    return result.rows.map(r => r.suburb);
  } catch {
    return [];
  }
}

function buildMetros() {
  return METRO_SLUGS.map(slug => ({ slug, name: METRO_SLUG_TO_NAME[slug] }));
}

async function buildLandingContext() {
  const slug = process.env.ANALYTICS_SLUG || '';
  const suburbs = await loadSuburbs();
  return {
    slug,
    theme: {},
    themeCSS: buildThemeCSS(),
    analyticsSnippet: buildAnalyticsSnippet(slug),
    suburbs,
    metros: buildMetros(),
    defaultMetroSlug: DEFAULT_METRO_SLUG,
  };
}

module.exports = { buildLandingContext, buildThemeCSS, buildAnalyticsSnippet };