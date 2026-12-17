/**
 * Single source of truth for the metro slug list surfaced by the
 * accountability tracker dropdown. Centralised so the route, the view
 * dropdown, and the JS defaulting all read the same canonical list.
 *
 * The display names in METRO_SLUG_TO_NAME MUST match the rows in the
 * `municipalities` table exactly (db/faults.js resolves the slug to a row
 * by lowercased/slugified name lookup).
 */

const DEFAULT_METRO_SLUG = 'johannesburg';

const METRO_SLUGS = ['johannesburg', 'cape-town', 'ethekwini'];

const METRO_SLUG_TO_NAME = {
  'johannesburg': 'Johannesburg',
  'cape-town': 'Cape Town',
  'ethekwini': 'eThekwini',
};

function isValidSlug(slug) {
  return METRO_SLUGS.includes(slug);
}

function resolveMetro(slug) {
  return METRO_SLUG_TO_NAME[slug] || METRO_SLUG_TO_NAME[DEFAULT_METRO_SLUG];
}

module.exports = {
  DEFAULT_METRO_SLUG,
  METRO_SLUGS,
  METRO_SLUG_TO_NAME,
  isValidSlug,
  resolveMetro,
};
