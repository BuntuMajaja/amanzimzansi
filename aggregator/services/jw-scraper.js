/**
 * Johannesburg Water fault portal scraper.
 *
 * Scrapes the JW website fault page and the City of Joburg OpenData portal
 * for reported water faults. Returns normalized fault objects ready for upsert.
 *
 * Does NOT own: database writes, job scheduling, app routing.
 * Run via: node services/jw-scraper.js (standalone or as part of ingest.js)
 */

const JW_PORTAL_URL = 'https://www.johannesburgwater.co.za/incidents/';
const JW_OPENDATA_BASE = 'https://joburgopendata.joca.co/api';

const SOURCE = 'jhb_water';

/**
 * Fetch and parse JW fault page. JW has no public API — the fault page
 * is a static HTML table updated manually by JW staff.
 * We scrape it for: external_id, suburb, area, fault_type, reported_at, status.
 *
 * Falls back to seeded data structure if site is unreachable.
 */
async function scrapeJWPortal() {
  try {
    const response = await fetch(JW_PORTAL_URL, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AmanziMzansi/1.0; water-fault-aggregator)',
      },
    });

    if (!response.ok) throw new Error(`JW portal HTTP ${response.status}`);

    const html = await response.text();
    return parseJWPortalHTML(html);
  } catch (err) {
    console.warn(`[jw-scraper] Portal unreachable (${err.message}), using offline mode`);
    return [];
  }
}

/**
 * Parse the JW fault page HTML. JW uses a table-based layout with columns:
 * Reference No. | Area | Fault Type | Status | Reported | Resolved Target
 *
 * Returns an array of normalized fault objects.
 */
function parseJWPortalHTML(html) {
  const faults = [];

  // Pass 1: extract each <tr> block
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch;

  while ((trMatch = trRe.exec(html)) !== null) {
    const rowHtml = trMatch[1];

    // Pass 0: extract per-row <a> href before stripping tags
    const anchorRe = /<a[^>]+href=["']([^"']+)["'][^>]*>/gi;
    let hrefMatch, rowUrl = null;
    while ((hrefMatch = anchorRe.exec(rowHtml)) !== null) { rowUrl = hrefMatch[1]; }

    // Pass 1: extract each <td> innerHTML then strip tags for clean text
    const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    const cells = [];
    let tdMatch;
    while ((tdMatch = tdRe.exec(rowHtml)) !== null) {
      cells.push(tdMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    }

    if (cells.length < 6) continue;

    const [refNo, area, faultType, status, reported, resolvedTarget] = cells;
    const normalized = normalizeFaultRecord({
      external_id: `JW-${refNo.replace(/\//g, '-').replace(/\//g, '')}`,
      area: area.replace(/<[^>]+>/g, ''),
      fault_type: mapFaultType(faultType),
      status: mapStatus(status),
      reported_at: parseDate(reported),
      source: SOURCE,
      source_url: rowUrl,
      suburb: extractSuburb(area),
    });
    if (normalized) faults.push(normalized);
  }

  return faults;
}

/**
 * Map raw JW fault type strings to our canonical fault_type values.
 */
function mapFaultType(raw) {
  const lower = raw.toLowerCase();
  if (lower.includes('burst')) return 'burst_main';
  if (lower.includes('leak')) return 'leak';
  if (lower.includes('pressure') || lower.includes('no water')) return 'low_pressure';
  if (lower.includes('contaminat') || lower.includes('discolor')) return 'contamination';
  return 'other';
}

/**
 * Map JW status strings to our canonical status values.
 */
function mapStatus(raw) {
  const lower = raw.toLowerCase();
  if (lower.includes('resolved') || lower.includes('complete')) return 'resolved';
  if (lower.includes('attending') || lower.includes('in progress')) return 'attending';
  if (lower.includes('pending') || lower.includes('reported')) return 'reported';
  return 'unknown';
}

/**
 * Parse JW's date format (typically "DD/MM/YYYY HH:MM" or "YYYY-MM-DD HH:MM").
 */
function parseDate(dateStr) {
  if (!dateStr) return null;
  // DD/MM/YYYY HH:MM — rearrange to ISO before parsing
  const dmyRe = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/;
  const m = dateStr.match(dmyRe);
  if (m) {
    const [, dd, mm, yyyy, hh = '00', min = '00'] = m;
    const d = new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:00`);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  // Fall back to native parsing (handles ISO 8601 and similar)
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Extract suburb from the area string. JW areas often include suburb in parentheses.
 * Fallback: take the first comma-separated segment.
 */
function extractSuburb(area) {
  const parenMatch = area.match(/\b([A-Z][a-zA-Z ]+)\b/);
  if (parenMatch) return parenMatch[1].trim();
  return area.split(',')[0].trim().split(' ').slice(0, 2).join(' ');
}

/**
 * Normalize and validate a raw fault record into our canonical schema.
 * Returns null if the record is missing required fields.
 */
function normalizeFaultRecord(raw) {
  if (!raw.external_id || !raw.area || !raw.fault_type) return null;

  return {
    external_id: String(raw.external_id).slice(0, 255),
    source: raw.source || SOURCE,
    fault_type: raw.fault_type,
    suburb: raw.suburb || 'Unknown',
    area: raw.area,
    reported_at: raw.reported_at || new Date().toISOString(),
    status: raw.status || 'reported',
    resolved_at: raw.resolved_at || null,
    estimated_resolution_hours: raw.estimated_resolution_hours || null,
    water_loss_litres_per_hour: raw.water_loss_litres_per_hour || 0,
    description: raw.description || null,
    source_url: raw.source_url || null,
    severity: raw.severity || inferSeverity(raw),
    ward: raw.ward || null,
  };
}

/**
 * Infer severity from fault_type and water_loss_litres_per_hour.
 * Used when severity is not explicitly set by the source.
 */
function inferSeverity(raw) {
  if (raw.water_loss_litres_per_hour > 3000) return 'critical';
  if (raw.fault_type === 'burst_main') return 'high';
  if (raw.fault_type === 'contamination') return 'high';
  if (raw.fault_type === 'low_pressure') return 'medium';
  return 'low';
}

/**
 * Main entry point for CLI use: node services/jw-scraper.js
 */
async function main() {
  require('../db/index'); // ensure pool initialized
  const { scrapeAndIngest } = require('./ingest');

  const faults = await scrapeJWPortal();
  if (!faults.length) {
    console.log('[jw-scraper] No faults scraped — portal unreachable or page changed');
    process.exit(0);
  }

  await scrapeAndIngest(faults, SOURCE);
  console.log(`[jw-scraper] Done. Ingested ${faults.length} faults from JW portal.`);
  process.exit(0);
}

module.exports = {
  scrapeJWPortal,
  parseJWPortalHTML,
  normalizeFaultRecord,
  inferSeverity,
};