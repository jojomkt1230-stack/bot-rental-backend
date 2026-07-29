const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const User = require('../models/User');
const Settings = require('../models/Settings');

// ─── Verify bot access (used by bot software) ────────────────────────────────
router.post('/verify', async (req, res) => {
  try {
    const { username, botType } = req.body;
    
    if (!username) {
      return res.status(400).json({ valid: false, error: 'Username required' });
    }

    const user = await User.findOne({ username: username.toLowerCase() });
    if (!user || !user.isActive) {
      return res.status(404).json({ valid: false, error: 'User not found' });
    }

    const now = new Date();
    const isActive = user.botExpiry && user.botExpiry > now;
    
    if (!isActive) {
      return res.json({ 
        valid: false, 
        error: 'วันใช้งานหมดแล้ว กรุณาต่ออายุ',
        botExpiry: user.botExpiry
      });
    }

    // Get bot status
    const botStatusSetting = await Settings.findOne({ key: 'botStatus' });
    if (botStatusSetting?.value === 'maintenance') {
      return res.json({ 
        valid: false, 
        error: 'ระบบอยู่ระหว่างการบำรุงรักษา' 
      });
    }

    res.json({
      valid: true,
      username: user.username,
      botExpiry: user.botExpiry,
      daysRemaining: user.botDaysRemaining,
      botType: botType || 'all'
    });
  } catch (err) {
    console.error('Bot verify error:', err);
    res.status(500).json({ valid: false, error: 'Server error' });
  }
});

// ─── GET bot status (public) ──────────────────────────────────────────────────
router.get('/status', async (req, res) => {
  try {
    const statusSetting = await Settings.findOne({ key: 'botStatus' });
    const announcementSetting = await Settings.findOne({ key: 'announcement' });
    
    res.json({
      status: statusSetting?.value || 'online',
      announcement: announcementSetting?.value || ''
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
