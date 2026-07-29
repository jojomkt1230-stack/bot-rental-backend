const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');

const router = express.Router();

// Compatibility endpoint used by desktop bots after credential login.
router.post('/check', async (req, res) => {
  try {
    const memberCode = String(req.body?.memberCode || '').trim();
    if (!mongoose.isValidObjectId(memberCode)) {
      return res.status(400).json({ valid: false, reason: 'รหัสสมาชิกไม่ถูกต้อง' });
    }

    const user = await User.findById(memberCode).select('username botExpiry isActive');
    if (!user || !user.isActive) {
      return res.status(404).json({ valid: false, reason: 'ไม่พบบัญชีสมาชิก' });
    }

    const expiresAt = user.botExpiry ? user.botExpiry.toISOString() : '';
    if (!user.botExpiry || user.botExpiry.getTime() <= Date.now()) {
      return res.json({ valid: false, reason: 'สิทธิ์ใช้งานหมดอายุ กรุณาต่ออายุ', expiresAt });
    }

    return res.json({ valid: true, memberName: user.username, expiresAt });
  } catch (error) {
    console.error('License check error:', error.message);
    return res.status(503).json({
      valid: false,
      reason: 'ระบบฐานข้อมูลไม่พร้อมใช้งาน กรุณาลองใหม่อีกครั้ง'
    });
  }
});

module.exports = router;
