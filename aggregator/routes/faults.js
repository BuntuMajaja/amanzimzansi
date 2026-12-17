/**
 * Fault API routes — serves fault data to the frontend.
 * Does NOT own: database queries (db/faults.js), business logic, UI.
 */
const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { listFaults, getSLAStats, getActiveFaultsWaterLoss, getDistinctSuburbs, getAccountabilityStats, upsertFault } = require('../db/faults');
const { getLastSuccessfulRun } = require('../db/ingestion-runs');
const { enrichFault } = require('../services/ingest');
const { notifySubmitter } = require('../services/notify');
const { isValidSlug, DEFAULT_METRO_SLUG } = require('../lib/metro-options');
const { recordNotification } = require('../db/submission-notifications');

// `?metro=<slug>` for the accountability header — valid slugs come from
// lib/metro-options (default: johannesburg). Anything else falls back to the
// default so a vague query param can't break the page.
function resolveMetroParam(req) {
  const raw = typeof req.query.metro === 'string' ? req.query.metro : '';
  return isValidSlug(raw) ? raw : DEFAULT_METRO_SLUG;
}

// GET /api/faults — list all faults, optionally filtered by suburb
router.get('/', async (req, res) => {
  try {
    const { suburb, status, severity, sort, limit } = req.query;
    const faults = await listFaults({
      suburb: suburb || undefined,
      status: status || undefined,
      severity: severity || undefined,
      sort: sort || 'newest',
      limit: parseInt(limit) || 100,
    });
    res.json({ faults });
  } catch (err) {
    console.error('[/api/faults] error:', err.message);
    res.status(500).json({ error: 'Failed to fetch faults' });
  }
});

// GET /api/faults/stats — SLA stats + water loss ticker data
router.get('/stats', async (req, res) => {
  try {
    const metro = resolveMetroParam(req);
    const [sla, waterLoss, suburbs] = await Promise.all([
      getSLAStats(),
      getActiveFaultsWaterLoss({ metro }),
      getDistinctSuburbs(),
    ]);
    res.json({ sla, waterLoss, suburbs });
  } catch (err) {
    console.error('[/api/faults/stats] error:', err.message);
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

// GET /api/faults/accountability-stats — MTD + YTD accountability metrics
router.get('/accountability-stats', async (req, res) => {
  try {
    const metro = resolveMetroParam(req);
    const stats = await getAccountabilityStats({ metro });
    res.json(stats);
  } catch (err) {
    console.error('[/api/faults/accountability-stats] error:', err.message);
    res.status(500).json({ error: 'Failed to fetch accountability stats' });
  }
});

// GET /api/faults/last-ingest — most recent completed ingestion run for jhb_water
router.get('/last-ingest', async (req, res) => {
  try {
    const run = await getLastSuccessfulRun('jhb_water');
    if (!run) return res.json({ lastRun: null });
    res.json({
      source: run.source,
      completedAt: run.completed_at,
      recordsIngested: run.records_ingested,
    });
  } catch (err) {
    console.error('[/api/faults/last-ingest] error:', err.message);
    res.status(500).json({ error: 'Failed to fetch last ingest' });
  }
});

// POST /api/faults — citizen fault submission
const VALID_FAULT_TYPES = ['burst_main', 'low_pressure', 'contamination', 'leak', 'other'];
const DESCRIPTION_MAX_LEN = 1000;
const CONTACT_MAX_LEN = 255;

const MIN_SUBMIT_MS = 2000;
const HONEYPOT_FIELD = 'website'; // generic name bots love to fill

// Rate limit: 10 submissions / IP / hour. Custom handler audits the rejection
// to submission_notifications so the citizen-notify handler keeps a clean
// record of every attempt (accepted and rejected alike).
const submitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res, _next, _options) => {
    const ip = req.ip || 'unknown';
    const submissionId = `RATE_LIMITED-${ip}-${Date.now()}`;
    const reason = 'IP submission rate exceeded (10/hour)';
    recordNotification({
      submissionId,
      channel: 'rate_limit',
      contact: null,
      status: 'rejected',
      sentAt: null,
      error: reason,
    }).catch((err) => console.warn('[rate-limit] audit insert failed:', err.message));
    res.status(429).json({
      error: 'Too many submissions from this IP — try again later',
      retryAfterHours: 1,
    });
  },
});

// Strict numeric picker — accepts only finite numbers. Strings, NaN, and
// Infinity all return NaN so the caller can reject as "obviously bogus".
function pickFiniteNumber(source, keys) {
  if (!source || typeof source !== 'object') return NaN;
  for (const k of keys) {
    if (typeof source[k] === 'number' && Number.isFinite(source[k])) return source[k];
  }
  return NaN;
}

router.post('/', submitLimiter, async (req, res) => {
  const body = req.body || {};
  const submissionId = `COMM-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  // Synchronous audit helper for 400 rejections. Never lets an audit failure
  // turn into a successful response — validation must hold regardless.
  const rejectWith = (reason, errorMessage) => {
    recordNotification({
      submissionId,
      channel: 'validation',
      contact: null,
      status: 'rejected',
      sentAt: null,
      error: reason,
    }).catch((err) => console.warn('[validate] audit insert failed:', err.message));
    return res.status(400).json({ error: errorMessage });
  };

  // Honeypot: real users never see/fill this hidden input. Anything
  // non-empty here means a bot autofilled the whole form.
  const honeypot = typeof body[HONEYPOT_FIELD] === 'string' ? body[HONEYPOT_FIELD].trim() : '';
  if (honeypot) {
    console.warn('[POST /api/faults] honeypot triggered:', { ip: req.ip, submissionId });
    recordNotification({
      submissionId,
      channel: 'honeypot',
      contact: null,
      status: 'rejected',
      sentAt: null,
      error: 'honeypot field was filled',
    }).catch((err) => console.warn('[honeypot] audit insert failed:', err.message));
    return res.status(400).json({ error: 'Submission rejected' });
  }

  // Timing: __form_started_at is set client-side on page load. If it's
  // missing, non-numeric, or the gap to now is <2s the submit is scripted.
  const startedAt = pickFiniteNumber(body, ['__form_started_at']);
  const elapsedMs = Number.isFinite(startedAt) ? Date.now() - startedAt : -1;
  if (!Number.isFinite(startedAt) || elapsedMs < MIN_SUBMIT_MS) {
    console.warn('[POST /api/faults] timing trap triggered:', { ip: req.ip, submissionId, elapsedMs });
    recordNotification({
      submissionId,
      channel: 'timing',
      contact: null,
      status: 'rejected',
      sentAt: null,
      error: `submitted in ${Number.isFinite(elapsedMs) ? elapsedMs + 'ms' : 'no timestamp'}`,
    }).catch((err) => console.warn('[timing] audit insert failed:', err.message));
    return res.status(400).json({ error: 'Submission too quick — please try again' });
  }

  // locality — accept locality OR suburb for back-compat.
  const localityRaw = (typeof body.locality === 'string' ? body.locality : null)
    || (typeof body.suburb === 'string' ? body.suburb : null);
  const locality = localityRaw ? localityRaw.trim() : '';
  if (!locality) return rejectWith('locality is required', 'locality is required');

  // fault_type
  const fault_type = body.fault_type;
  if (!fault_type || !VALID_FAULT_TYPES.includes(fault_type)) {
    return rejectWith('fault_type is required', 'fault_type is required');
  }

  // coordinates — must be finite numbers in valid global bounds. Accepted
  // under body.coordinates (with lat/latitude, lng/longitude) OR top-level
  // body.lat/body.latitude, body.lng/body.longitude. Zero-zero rejected as
  // obviously bogus per spec.
  const latCoords = pickFiniteNumber(body.coordinates, ['lat', 'latitude']);
  const latTop = pickFiniteNumber(body, ['lat', 'latitude']);
  const lat = Number.isFinite(latCoords) ? latCoords : latTop;
  const lngCoords = pickFiniteNumber(body.coordinates, ['lng', 'longitude']);
  const lngTop = pickFiniteNumber(body, ['lng', 'longitude']);
  const lng = Number.isFinite(lngCoords) ? lngCoords : lngTop;

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return rejectWith('coordinates are required', 'coordinates are required');
  }
  if (lat === 0 && lng === 0) {
    return rejectWith('coordinates out of range', 'coordinates out of range');
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return rejectWith('coordinates out of range', 'coordinates out of range');
  }

  // description cap (post-trim)
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (description.length > DESCRIPTION_MAX_LEN) {
    return rejectWith('description too long', 'description exceeds 1000 character limit');
  }

  // Soft cap contact fields to fit VARCHAR(255) on submission_notifications.
  const rawEmail = typeof body.email === 'string' ? body.email.trim().slice(0, CONTACT_MAX_LEN) : '';
  const rawWhatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.trim().slice(0, CONTACT_MAX_LEN) : '';
  const contact = {
    email: rawEmail || undefined,
    whatsapp: rawWhatsapp || undefined,
  };

  try {
    const coordTag = ` (lat=${lat}, lng=${lng})`;
    const areaInput = typeof body.area === 'string' ? body.area.trim() : '';
    const area = (areaInput + coordTag).trim();
    const raw = {
      external_id: submissionId,
      source: 'citizen_report',
      fault_type,
      suburb: locality,
      area,
      description: description || null,
      reported_at: new Date().toISOString(),
      status: 'reported',
      source_url: null,
    };
    const enriched = enrichFault(raw);
    const fault = await upsertFault(enriched);
    setImmediate(() => {
      notifySubmitter(fault, contact)
        .catch((err) => console.error('[notify] unhandled:', err.message));
    });
    res.status(201).json({ fault });
  } catch (err) {
    console.error('[POST /api/faults] error:', err.message);
    res.status(500).json({ error: 'Failed to save fault report' });
  }
});

module.exports = router;