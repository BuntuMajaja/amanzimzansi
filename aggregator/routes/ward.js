/**
 * Ward councillor view — renders the ward-ranked fault queue
 * (views/ward-index.ejs) at "/ward" and the per-ward detail
 * (views/ward.ejs) at "/ward/:ward_code". Unknown wards return 404.
 */
const express = require('express');
const router = express.Router();
const { buildWardIndexContext, buildWardDetailContext } = require('../lib/ward-context');

router.get('/', async (_req, res) => {
  try {
    const ctx = await buildWardIndexContext();
    res.render('ward-index', ctx);
  } catch (err) {
    console.error('[/ward] error:', err.message);
    res.status(500).send('Failed to load ward rankings');
  }
});

router.get('/:ward_code', async (req, res) => {
  try {
    const ctx = await buildWardDetailContext(req.params.ward_code);
    if (ctx.notFound) {
      return res.status(404).send('No active faults reported for that ward');
    }
    res.render('ward', ctx);
  } catch (err) {
    console.error('[/ward/:ward_code] error:', err.message);
    res.status(500).send('Failed to load ward detail');
  }
});

module.exports = router;
