const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const User = require('../models/User');
const Settings = require('../models/Settings');

// ─── GET current user profile ─────────────────────────────────────────────────
router.get('/me', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password -sessionToken');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── GET user activity log ────────────────────────────────────────────────────
router.get('/activity', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('activityLog');
    res.json({ activityLog: user.activityLog.reverse() });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── RENT BOT package ─────────────────────────────────────────────────────────
router.post('/rent', auth, async (req, res) => {
  try {
    const { days } = req.body;
    
    // Get package pricing from settings
    const packagesSetting = await Settings.findOne({ key: 'packages' });
    const packages = packagesSetting?.value || [];
    
    const pkg = packages.find(p => p.days === parseInt(days));
    if (!pkg) {
      return res.status(400).json({ error: 'แพ็กเกจไม่ถูกต้อง' });
    }

    const user = await User.findById(req.user._id);
    if (user.diamonds < pkg.diamonds) {
      return res.status(400).json({ 
        error: `เพชรไม่พอ ต้องการ ${pkg.diamonds} เพชร (มีอยู่ ${user.diamonds} เพชร)` 
      });
    }

    // Deduct diamonds and extend expiry
    user.diamonds -= pkg.diamonds;
    
    const now = new Date();
    const currentExpiry = user.botExpiry && user.botExpiry > now ? user.botExpiry : now;
    user.botExpiry = new Date(currentExpiry.getTime() + days * 24 * 60 * 60 * 1000);

    // Add activity log
    user.activityLog.push({
      type: 'rental',
      amount: -pkg.diamonds,
      description: `เช่าบอท ${pkg.label} (${pkg.diamonds} เพชร)`
    });
    
    await user.save();
    
    res.json({
      message: `เช่าบอทสำเร็จ! ${pkg.label}`,
      diamonds: user.diamonds,
      botExpiry: user.botExpiry
    });
  } catch (err) {
    console.error('Rent error:', err);
    res.status(500).json({ error: 'เกิดข้อผิดพลาด' });
  }
});

// ─── GET bot access info ──────────────────────────────────────────────────────
router.get('/bot-access', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('botExpiry username');
    const botNameSetting = await Settings.findOne({ key: 'botName' });
    const botVersionSetting = await Settings.findOne({ key: 'botVersion' });
    const botDownloadSetting = await Settings.findOne({ key: 'botDownloadUrl' });

    const now = new Date();
    const isActive = user.botExpiry && user.botExpiry > now;
    
    res.json({
      botName: botNameSetting?.value || 'CKRCS Bot',
      botVersion: botVersionSetting?.value || 'v2.9.0',
      downloadUrl: isActive ? (botDownloadSetting?.value || '#') : null,
      botExpiry: user.botExpiry,
      isActive,
      username: user.username
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
