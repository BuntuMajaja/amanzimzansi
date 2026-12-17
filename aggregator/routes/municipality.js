/**
 * Municipality engagement dashboard — renders the ranked fault queue
 * (views/municipality.ejs) for one municipality at a time. Currently only
 * 'johannesburg-water' is supported; unknown slugs return 404.
 */
const express = require('express');
const router = express.Router();
const { buildMunicipalityContext } = require('../lib/municipality-context');

router.get('/:slug', async (req, res) => {
  try {
    const ctx = await buildMunicipalityContext(req.params.slug);
    if (ctx.notFound) {
      return res.status(404).send('Municipality not found');
    }
    res.render('municipality', ctx);
  } catch (err) {
    console.error('[/municipality/:slug] error:', err.message);
    res.status(500).send('Failed to load municipality dashboard');
  }
});

module.exports = router;
