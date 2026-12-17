const express = require('express');
const router = express.Router();
const { recordSignup } = require('../db/notification-signups');

// POST /api/notify — record email signup for citizen or municipal beta list
router.post('/', async (req, res) => {
  const { email, type } = req.body;
  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email required' });
  }
  const signupType = type === 'municipal' ? 'municipal' : 'citizen';
  try {
    await recordSignup(email, signupType);
    res.json({ ok: true });
  } catch (err) {
    console.error('[/api/notify] error:', err.message);
    res.status(500).json({ error: 'Failed to save signup' });
  }
});

module.exports = router;
