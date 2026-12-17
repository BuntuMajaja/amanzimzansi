/**
 * News API — returns water-crisis headlines, cached for 10 minutes.
 */
const express = require('express');
const { fetchNews } = require('../services/news');

const router = express.Router();

// In-memory cache — 10 minute TTL
let cache = { headlines: null, ts: 0 };
const CACHE_TTL_MS = 10 * 60 * 1000;

router.get('/', async (_req, res) => {
  try {
    const now = Date.now();
    if (cache.headlines && (now - cache.ts) < CACHE_TTL_MS) {
      return res.json(cache.headlines);
    }
    const headlines = await fetchNews();
    cache = { headlines, ts: now };
    res.json(headlines);
  } catch (err) {
    console.error('[/api/news] error:', err.message);
    const { STATIC_FALLBACK_HEADLINES } = require('../services/news');
    res.json(STATIC_FALLBACK_HEADLINES);
  }
});

module.exports = router;