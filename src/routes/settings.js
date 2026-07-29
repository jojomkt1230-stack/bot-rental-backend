const express = require('express');
const router = express.Router();
const Settings = require('../models/Settings');

// ─── GET all public settings ──────────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const allSettings = await Settings.find({});
    const result = {};
    allSettings.forEach(s => { result[s.key] = s.value; });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── GET specific setting ─────────────────────────────────────────────────────
router.get('/:key', async (req, res) => {
  try {
    const setting = await Settings.findOne({ key: req.params.key });
    if (!setting) return res.status(404).json({ error: 'Setting not found' });
    res.json({ value: setting.value });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
