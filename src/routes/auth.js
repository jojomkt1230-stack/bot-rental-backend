const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { v4: uuidv4 } = require('uuid');
const User = require('../models/User');
const { notifyNewUser } = require('../utils/discord');
const { createUser, verifyCredentials, initializeStorage } = require('../utils/storage');

// Strict rate limiter for auth routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Too many auth attempts. Try again in 15 minutes.' }
});

// ─── REGISTER ─────────────────────────────────────────────────────────────────
router.post('/register', authLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' });
    }
    if (username.length < 3 || username.length > 30) {
      return res.status(400).json({ error: 'ชื่อผู้ใช้ต้องมี 3-30 ตัวอักษร' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร' });
    }
    if (!/^[a-zA-Z0-9_]+$/.test(username)) {
      return res.status(400).json({ error: 'ชื่อผู้ใช้ใช้ได้เฉพาะ a-z, 0-9, _' });
    }

    let user;
    try {
      user = await User.create({
        username: username.toLowerCase(),
        password: await bcrypt.hash(password, 12)
      });
    } catch (mongoErr) {
      if (mongoErr?.code === 11000 || /duplicate|already exists/i.test(mongoErr.message || '')) {
        return res.status(409).json({ error: 'ชื่อผู้ใช้นี้ถูกใช้งานแล้ว' });
      }
      console.warn('Mongo auth register failed, using fallback storage:', mongoErr.message);
      await initializeStorage();
      user = await createUser({ username, password });
    }

    notifyNewUser(user.username).catch(() => {});
    return res.status(201).json({ message: 'สมัครสมาชิกสำเร็จ! กรุณาล็อกอิน' });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'เกิดข้อผิดพลาด กรุณาลองใหม่' });
  }
});

// ─── LOGIN ────────────────────────────────────────────────────────────────────
router.post('/login', authLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' });
    }

    let user;
    let token;
    try {
      user = await User.findOne({ username: username.toLowerCase() });
      if (!user || !user.isActive) {
        return res.status(401).json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
      }

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.status(401).json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
      }

      const sessionToken = uuidv4();
      token = jwt.sign(
        { userId: user._id, role: user.role, sessionToken },
        process.env.JWT_SECRET || 'fallback_secret',
        { expiresIn: '7d' }
      );

      user.sessionToken = token;
      user.lastLogin = new Date();
      await user.save();
    } catch (mongoErr) {
      console.warn('Mongo auth login failed, using fallback storage:', mongoErr.message);
      await initializeStorage();
      const fallback = await verifyCredentials(username, password);
      token = fallback.token;
      user = fallback.user;
    }

    return res.json({
      token,
      user: {
        id: user._id,
        username: user.username,
        role: user.role,
        diamonds: user.diamonds || 0,
        botExpiry: user.botExpiry
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'เกิดข้อผิดพลาด กรุณาลองใหม่' });
  }
});

// ─── LOGOUT ───────────────────────────────────────────────────────────────────
router.post('/logout', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const jwt_module = require('jsonwebtoken');
      const decoded = jwt_module.verify(token, process.env.JWT_SECRET || 'fallback_secret');
      const user = await User.findById(decoded.userId);
      if (user) {
        user.sessionToken = null;
        await user.save();
      }
    }
    res.json({ message: 'ออกจากระบบสำเร็จ' });
  } catch (err) {
    res.json({ message: 'ออกจากระบบสำเร็จ' });
  }
});

module.exports = router;
