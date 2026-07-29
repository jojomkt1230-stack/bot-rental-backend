const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const rateLimit = require('express-rate-limit');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const fs = require('fs');
const { auth } = require('../middleware/auth');
const User = require('../models/User');
const Topup = require('../models/Topup');
const Order = require('../models/Order');
const AuditLog = require('../models/AuditLog');
const Settings = require('../models/Settings');
const { verifySlipThunderV2 } = require('../utils/thunderV2');
const { notifyTopup } = require('../utils/discord');

// Package Pricing Table (Server-Side Authority)
const PACKAGES_CONFIG = {
  'pkg_15_diamonds': { priceBaht: 15, credit: 15, days: 1 },
  'pkg_45_diamonds': { priceBaht: 45, credit: 45, days: 3 },
  'pkg_100_diamonds': { priceBaht: 100, credit: 100, days: 7 },
  'pkg_300_diamonds': { priceBaht: 300, credit: 300, days: 30 }
};

// Rate limiter for slip submissions per IP/User
const slipLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: { error: 'ส่งสลิปบ่อยเกินไป กรุณารอ 10 นาทีแล้วลองใหม่' }
});

// Private Storage for uploaded slips (NOT public)
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '../../uploads/slips_private');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `slip_${uuidv4()}${ext}`);
  }
});

// File validation: JPEG, PNG, GIF, WEBP, <= 4MB
const upload = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024 }, // 4MB Limit
  fileFilter: (req, file, cb) => {
    const allowedMime = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
    const allowedExt = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();

    if (allowedMime.includes(file.mimetype) && allowedExt.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('INVALID_IMAGE_FORMAT: อัปโหลดได้เฉพาะไฟล์รูปภาพ JPG, PNG, GIF, WEBP ขนาดไม่เกิน 4MB'));
    }
  }
});

// ─── 1. CREATE PAYMENT ORDER (SERVER-SIDE AUTHORITY) ─────────────────────────
router.post('/orders/create', auth, async (req, res) => {
  try {
    const { packageId, amountBaht } = req.body;
    let expectedAmountSatang = 0;
    let creditToReceive = 0;

    if (packageId && PACKAGES_CONFIG[packageId]) {
      const pkg = PACKAGES_CONFIG[packageId];
      expectedAmountSatang = pkg.priceBaht * 100;
      creditToReceive = pkg.credit;
    } else if (amountBaht && Number(amountBaht) > 0) {
      const amount = Math.floor(Number(amountBaht));
      expectedAmountSatang = amount * 100; // Integer Satang
      creditToReceive = amount; // 1 Baht = 1 Diamond
    } else {
      return res.status(400).json({ error: 'กรุณาระบุแพ็กเกจหรือจำนวนเงินที่ถูกต้อง' });
    }

    const orderId = `ORD-${Date.now()}-${uuidv4().substring(0, 6)}`;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 Mins expiry

    const order = await Order.create({
      orderId,
      userId: req.user._id,
      packageId: packageId || 'custom_topup',
      expectedAmountSatang,
      creditToReceive,
      status: 'pending',
      expiresAt
    });

    res.json({
      orderId: order.orderId,
      expectedAmountSatang: order.expectedAmountSatang,
      expectedAmountBaht: order.expectedAmountSatang / 100,
      creditToReceive: order.creditToReceive,
      expiresAt: order.expiresAt
    });
  } catch (err) {
    console.error('Order creation error:', err.message);
    res.status(500).json({ error: 'ไม่สามารถสร้างคำสั่งซื้อได้' });
  }
});

// ─── 2. VERIFY SLIP WITH THUNDER V2 (FAIL-CLOSED + ATOMIC TRANS) ────────────
// Note: Field name MUST be 'image', not 'files'
router.post('/verify-slip', auth, slipLimiter, upload.single('image'), async (req, res) => {
  let tempFilePath = req.file?.path;

  try {
    const orderId = req.body.orderId;
    if (!orderId) {
      if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      return res.status(400).json({ error: 'กรุณาระบุหมายเลขคำสั่งซื้อ (orderId)' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'กรุณาแนบไฟล์รูปสลิป' });
    }

    // 1. Fetch Order from DB (Server-Side Authority)
    const order = await Order.findOne({ orderId, userId: req.user._id });
    if (!order) {
      if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      return res.status(404).json({ error: 'ไม่พบคำสั่งซื้อนี้ในระบบ' });
    }

    if (order.expiresAt < new Date()) {
      order.status = 'expired';
      await order.save();
      if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      return res.status(400).json({ error: 'คำสั่งซื้อนี้หมดอายุแล้ว กรุณาสร้างรายการใหม่' });
    }

    // 2. Concurrency Lock: Atomic State Transition pending -> verifying
    const lockedOrder = await Order.findOneAndUpdate(
      { orderId, status: 'pending' },
      { $set: { status: 'verifying' } },
      { new: true }
    );

    if (!lockedOrder) {
      if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      return res.status(409).json({ error: 'รายการนี้กำลังถูกตรวจสอบ หรือถูกทำรายการไปแล้ว' });
    }

    // Calculate file payload hash (Layer 2 Duplicate Check)
    const fileBuffer = fs.readFileSync(tempFilePath);
    const payloadHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    // Check duplicate payloadHash in DB
    const existingHash = await Topup.findOne({ payloadHash });
    if (existingHash) {
      await Order.updateOne({ orderId }, { $set: { status: 'rejected' } });
      await Topup.create({
        orderId: order.orderId,
        userId: req.user._id,
        username: req.user.username,
        amount: order.expectedAmountSatang / 100,
        amountSatang: order.expectedAmountSatang,
        diamonds: 0,
        status: 'duplicate',
        verifiedBy: 'thunder_v2',
        adminNote: 'DUPLICATE_PAYLOAD_HASH',
        processedAt: new Date()
      });
      await AuditLog.create({
        orderId,
        userId: req.user._id.toString(),
        status: 'rejected',
        errorCode: 'DUPLICATE_PAYLOAD_HASH'
      });
      if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      return res.status(400).json({ error: '❌ รูปภาพสลิปนี้ถูกสแกนในระบบไปแล้ว ไม่สามารถใช้ซ้ำได้' });
    }

    // 3. Execute Thunder Solution API v2 Verification
    const thunderRes = await verifySlipThunderV2({
      filePath: tempFilePath,
      fileName: req.file.filename,
      mimeType: req.file.mimetype,
      orderId: order.orderId,
      expectedAmountSatang: order.expectedAmountSatang,
      orderCreatedAt: order.createdAt
    });

    // Handle Fail-Closed Response
    if (!thunderRes.success) {
      const finalStatus = thunderRes.statusText === 'pending_review' ? 'pending_review' : 'rejected';
      await Order.updateOne({ orderId }, { $set: { status: finalStatus } });

      // Keep a non-sensitive payment record so every submission is visible in Admin Panel.
      await Topup.create({
        orderId: order.orderId,
        userId: req.user._id,
        username: req.user.username,
        amount: order.expectedAmountSatang / 100,
        amountSatang: order.expectedAmountSatang,
        diamonds: 0,
        payloadHash,
        status: finalStatus,
        verifiedBy: 'thunder_v2',
        adminNote: thunderRes.errorDetail || thunderRes.errorCode,
        processedAt: new Date()
      });

      await AuditLog.create({
        orderId,
        userId: req.user._id.toString(),
        transRef: thunderRes.transRef || null,
        expectedAmountSatang: order.expectedAmountSatang,
        amountInSlipSatang: thunderRes.amountInSlipSatang || 0,
        matchedAccountId: thunderRes.matchedAccountId || null,
        isDuplicate: thunderRes.isDuplicate || false,
        isAmountMatched: thunderRes.isAmountMatched || false,
        status: finalStatus,
        errorCode: thunderRes.errorCode
      });

      if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);

      return res.status(400).json({
        status: finalStatus,
        error: thunderRes.errorDetail || 'การตรวจสอบสลิปไม่ผ่านเงื่อนไขความปลอดภัย'
      });
    }

    // 4. Layer 2 Anti-Duplicate Check in DB (transRef)
    const existingTransRef = await Topup.findOne({ slipRef: thunderRes.transRef });
    if (existingTransRef) {
      await Order.updateOne({ orderId }, { $set: { status: 'rejected' } });
      await AuditLog.create({
        orderId,
        userId: req.user._id.toString(),
        transRef: thunderRes.transRef,
        status: 'rejected',
        errorCode: 'DB_DUPLICATE_TRANS_REF'
      });
      if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      return res.status(400).json({ error: '❌ หมายเลขอ้างอิงสลิป (transRef) นี้ถูกใช้งานในฐานข้อมูลแล้ว' });
    }

    // 5. Atomic Database Transaction / State Update
    const session = await User.startSession();
    try {
      session.startTransaction();

      // Create Topup Record
      const topupRecord = await Topup.create([{
        orderId: order.orderId,
        userId: req.user._id,
        username: req.user.username,
        amount: order.expectedAmountSatang / 100,
        amountSatang: order.expectedAmountSatang,
        diamonds: order.creditToReceive,
        slipImage: req.file.filename,
        slipRef: thunderRes.transRef,
        payloadHash,
        status: 'approved',
        verifiedBy: 'thunder_v2',
        processedAt: new Date()
      }], { session });

      // Update Order Status to approved
      await Order.updateOne(
        { orderId: order.orderId, status: 'verifying' },
        { $set: { status: 'approved' } },
        { session }
      );

      // Add Credit to User (Read ONLY from order.creditToReceive)
      const user = await User.findById(req.user._id).session(session);
      user.diamonds += order.creditToReceive;
      user.activityLog.push({
        type: 'topup',
        amount: order.creditToReceive,
        description: `เติมเงิน ${order.expectedAmountSatang / 100} บาท = ${order.creditToReceive} เพชร (Thunder v2)`
      });
      await user.save({ session });

      // Create Audit Log
      await AuditLog.create([{
        orderId: order.orderId,
        userId: req.user._id.toString(),
        transRef: thunderRes.transRef,
        expectedAmountSatang: order.expectedAmountSatang,
        amountInSlipSatang: thunderRes.amountInSlipSatang,
        matchedAccountId: thunderRes.matchedAccountId,
        isDuplicate: false,
        isAmountMatched: true,
        status: 'approved',
        errorCode: null
      }], { session });

      await session.commitTransaction();

      // Cleanup private temp file
      if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);

      return res.json({
        status: 'approved',
        message: `🎉 ตรวจสอบสลิปสำเร็จ! เติมเงิน ${order.expectedAmountSatang / 100} บาท เพิ่ม ${order.creditToReceive} เพชรเรียบร้อยแล้ว`,
        diamonds: user.diamonds
      });

    } catch (dbErr) {
      await session.abortTransaction();
      console.error('Atomic DB Transaction Aborted:', dbErr.message);

      await Order.updateOne({ orderId }, { $set: { status: 'rejected' } });
      await AuditLog.create({
        orderId,
        userId: req.user._id.toString(),
        transRef: thunderRes.transRef,
        status: 'rejected',
        errorCode: 'DB_TRANSACTION_ROLLBACK'
      });

      if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      return res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบฐานข้อมูล รายการถูกยกเลิก (Rollback)' });
    } finally {
      session.endSession();
    }

  } catch (err) {
    console.error('Topup verification route error:', err.message);
    if (tempFilePath && fs.existsSync(tempFilePath)) {
      fs.unlinkSync(tempFilePath);
    }
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในการตรวจสอบสลิป' });
  }
});

module.exports = router;
