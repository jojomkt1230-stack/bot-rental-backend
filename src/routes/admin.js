const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { adminAuth } = require('../middleware/auth');
const User = require('../models/User');
const Topup = require('../models/Topup');
const Settings = require('../models/Settings');

// ─── GET all users ────────────────────────────────────────────────────────────
router.get('/users', adminAuth, async (req, res) => {
  try {
    const { search, page = 1, limit = 20 } = req.query;
    const query = { role: 'user' };
    
    if (search) {
      query.username = { $regex: search, $options: 'i' };
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const users = await User.find(query)
      .select('-password -sessionToken -activityLog')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));
    
    const total = await User.countDocuments(query);
    
    res.json({ users, total, page: parseInt(page), pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── GET single user ──────────────────────────────────────────────────────────
router.get('/users/:id', adminAuth, async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select('-password -sessionToken');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/users/:id', adminAuth, async (req, res) => {
  try {
    const username = String(req.body?.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      return res.status(400).json({ error: 'ชื่อผู้ใช้ต้องมี 3-30 ตัว และใช้เฉพาะ a-z, 0-9, _' });
    }
    const duplicate = await User.findOne({ username, _id: { $ne: req.params.id } });
    if (duplicate) return res.status(409).json({ error: 'ชื่อผู้ใช้นี้ถูกใช้งานแล้ว' });
    const user = await User.findByIdAndUpdate(req.params.id, { username }, { new: true })
      .select('-password -sessionToken -activityLog');
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json({ message: 'อัปเดตชื่อผู้ใช้สำเร็จ', user });
  } catch (err) {
    return res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/users/:id', adminAuth, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.role === 'admin') return res.status(403).json({ error: 'Cannot delete an admin account' });
    await Promise.all([
      User.deleteOne({ _id: user._id }),
      Topup.deleteMany({ userId: user._id })
    ]);
    return res.json({ message: 'ลบบัญชีสมาชิกสำเร็จ' });
  } catch (err) {
    return res.status(500).json({ error: 'Server error' });
  }
});

// ─── UPDATE user diamonds ─────────────────────────────────────────────────────
router.patch('/users/:id/diamonds', adminAuth, async (req, res) => {
  try {
    const { diamonds, note } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const diff = diamonds - user.diamonds;
    user.diamonds = Math.max(0, diamonds);
    user.activityLog.push({
      type: 'admin_adjust',
      amount: diff,
      description: note || `แอดมินปรับยอดเพชร`
    });
    await user.save();
    
    res.json({ message: 'อัปเดตเพชรสำเร็จ', diamonds: user.diamonds });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── UPDATE user bot expiry (add/subtract days) ───────────────────────────────
router.patch('/users/:id/days', adminAuth, async (req, res) => {
  try {
    const { days, note } = req.body;
    const amount = Number(days);
    if (!Number.isFinite(amount) || amount === 0) {
      return res.status(400).json({ error: 'Invalid duration' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const now = new Date();
    const base = (user.botExpiry && user.botExpiry > now) ? user.botExpiry : now;
    user.botExpiry = new Date(base.getTime() + amount * 24 * 60 * 60 * 1000);

    user.activityLog.push({
      type: 'admin_adjust',
      amount,
      description: note || `แอดมินปรับวันใช้งาน ${days > 0 ? '+' : ''}${days} วัน`
    });
    await user.save();
    
    res.json({ message: 'อัปเดตวันใช้งานสำเร็จ', botExpiry: user.botExpiry });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── RESET user password ──────────────────────────────────────────────────────
router.patch('/users/:id/reset-password', adminAuth, async (req, res) => {
  try {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร' });
    }
    
    const hashed = await bcrypt.hash(newPassword, 12);
    await User.findByIdAndUpdate(req.params.id, { password: hashed, sessionToken: null });
    
    res.json({ message: 'รีเซ็ตรหัสผ่านสำเร็จ' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── RESET user session ───────────────────────────────────────────────────────
router.patch('/users/:id/reset-session', adminAuth, async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.params.id, { sessionToken: null });
    res.json({ message: 'รีเซ็ตเซสชันสำเร็จ (ผู้ใช้จะถูก Kick ออกจากระบบ)' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── TOGGLE user active status ────────────────────────────────────────────────
router.patch('/users/:id/toggle-active', adminAuth, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    user.isActive = !user.isActive;
    if (!user.isActive) user.sessionToken = null;
    await user.save();
    
    res.json({ message: `${user.isActive ? 'เปิด' : 'ปิด'}บัญชีสำเร็จ`, isActive: user.isActive });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── MASS COMPENSATION (add days to all users) ────────────────────────────────
router.post('/mass-compensation', adminAuth, async (req, res) => {
  try {
    const { days, note } = req.body;
    const amount = Number(days);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'กรุณาระบุจำนวนวันที่ถูกต้อง' });
    }

    const users = await User.find({ role: 'user', isActive: true });
    const now = new Date();
    let count = 0;

    for (const user of users) {
      const base = (user.botExpiry && user.botExpiry > now) ? user.botExpiry : now;
      user.botExpiry = new Date(base.getTime() + amount * 24 * 60 * 60 * 1000);
      user.activityLog.push({
        type: 'compensation',
        amount,
        description: note || `ชดเชยวัน ${days} วัน จากแอดมิน`
      });
      await user.save();
      count++;
    }

    res.json({ message: `ชดเชยวัน ${days} วัน ให้ผู้ใช้ทั้งหมด ${count} คน สำเร็จ` });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── GET all topup history ────────────────────────────────────────────────────
router.get('/topups', adminAuth, async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const query = {};
    if (status) query.status = status;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const topups = await Topup.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));
    
    const total = await Topup.countDocuments(query);
    
    res.json({ topups, total, page: parseInt(page), pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── APPROVE/REJECT topup ─────────────────────────────────────────────────────
router.patch('/topups/:id', adminAuth, async (req, res) => {
  try {
    const { status, adminNote, diamonds } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid topup status' });
    }
    const topup = await Topup.findById(req.params.id);
    if (!topup) return res.status(404).json({ error: 'Topup not found' });

    if (!['pending', 'pending_review'].includes(topup.status)) {
      return res.status(400).json({ error: 'Topup already processed' });
    }

    topup.status = status;
    topup.adminNote = adminNote;
    topup.verifiedBy = 'admin';
    topup.processedAt = new Date();

    if (status === 'approved') {
      const diamondAmount = Number.isFinite(Number(diamonds))
        ? Math.max(0, Number(diamonds))
        : Math.floor(topup.amount);
      topup.diamonds = diamondAmount;
      
      const user = await User.findById(topup.userId);
      if (user) {
        user.diamonds += diamondAmount;
        user.activityLog.push({
          type: 'topup',
          amount: diamondAmount,
          description: `เติมเงิน ${topup.amount} บาท = ${diamondAmount} เพชร (แอดมินอนุมัติ)`
        });
        await user.save();
      }
    }

    await topup.save();
    res.json({ message: `${status === 'approved' ? 'อนุมัติ' : 'ปฏิเสธ'}การเติมเงินสำเร็จ` });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── UPDATE settings ──────────────────────────────────────────────────────────
router.put('/settings/:key', adminAuth, async (req, res) => {
  try {
    const { value } = req.body;
    await Settings.findOneAndUpdate(
      { key: req.params.key },
      { value },
      { upsert: true, new: true }
    );
    res.json({ message: 'อัปเดตการตั้งค่าสำเร็จ' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── GET all settings (admin) ─────────────────────────────────────────────────
// The admin panel's savePaymentPlans()/savePromptPaySettings() reload via this
// endpoint after saving; it was missing entirely so the reload (and the admin
// panel's initial load) silently fell back to stale cached values.
router.get('/settings', adminAuth, async (req, res) => {
  try {
    const allSettings = await Settings.find({});
    const result = {};
    allSettings.forEach(s => { result[s.key] = s.value; });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── BATCH update settings (admin) ─────────────────────────────────────────────
// savePaymentPlans()/savePromptPaySettings() POST a flat {key: value, ...} body
// here in one call instead of one PUT /settings/:key per field. This route did
// not exist, so every save 404'd and no price/PromptPay change ever persisted.
router.post('/settings', adminAuth, async (req, res) => {
  try {
    const entries = Object.entries(req.body || {});
    if (!entries.length) {
      return res.status(400).json({ error: 'ไม่มีข้อมูลให้บันทึก' });
    }
    await Promise.all(entries.map(([key, value]) =>
      Settings.findOneAndUpdate({ key }, { value }, { upsert: true, new: true })
    ));
    res.json({ message: 'อัปเดตการตั้งค่าสำเร็จ' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── GET dashboard stats ──────────────────────────────────────────────────────
router.get('/stats', adminAuth, async (req, res) => {
  try {
    const totalUsers = await User.countDocuments({ role: 'user' });
    const activeUsers = await User.countDocuments({
      role: 'user',
      botExpiry: { $gt: new Date() }
    });
    const pendingTopups = await Topup.countDocuments({ status: 'pending' });

    // The server runs in UTC (Vercel/Render), but "today" for a Thai admin
    // means the Thailand calendar day -- compute midnight in Asia/Bangkok
    // explicitly instead of the host's local time, so day/week/month buckets
    // (and the $dateToString grouping below) don't drift by the UTC+7 offset.
    const bangkokDateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
    const todayStart = new Date(`${bangkokDateKey}T00:00:00+07:00`);
    const weekStart = new Date(todayStart);
    weekStart.setUTCDate(weekStart.getUTCDate() - 6); // last 7 calendar days, today inclusive
    const monthStart = new Date(todayStart);
    monthStart.setUTCDate(monthStart.getUTCDate() - 29); // last 30 calendar days, today inclusive

    const [todayTopups, weekTopups, monthTopups, revenueHistory] = await Promise.all([
      Topup.aggregate([
        { $match: { status: 'approved', createdAt: { $gte: todayStart } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      Topup.aggregate([
        { $match: { status: 'approved', createdAt: { $gte: weekStart } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      Topup.aggregate([
        { $match: { status: 'approved', createdAt: { $gte: monthStart } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      // One row per Thailand calendar day that ever had an approved top-up,
      // as far back as the collection goes -- powers the daily/weekly/monthly
      // history view in the admin overview so old revenue isn't just today's
      // snapshot.
      Topup.aggregate([
        { $match: { status: 'approved' } },
        { $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Bangkok' } },
          total: { $sum: '$amount' },
          count: { $sum: 1 }
        } },
        { $sort: { _id: -1 } }
      ])
    ]);

    res.json({
      totalUsers,
      activeUsers,
      pendingTopups,
      todayRevenue: todayTopups[0]?.total || 0,
      weekRevenue: weekTopups[0]?.total || 0,
      monthRevenue: monthTopups[0]?.total || 0,
      revenueHistory: revenueHistory.map((row) => ({
        date: row._id,
        total: row.total,
        count: row.count
      }))
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
