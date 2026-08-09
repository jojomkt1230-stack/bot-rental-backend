const express = require('express');
const crypto = require('crypto');
const LegacyProfile = require('../models/LegacyProfile');
const FarmEvent = require('../models/FarmEvent');

const router = express.Router();
const LEGACY_ORIGIN = 'https://cookiebot-th.surijenafallon0.chatgpt.site';

function sitesToken(req) { return String(req.headers['x-sites-project-token'] || '').trim(); }
function authHeader(req) { return String(req.headers.authorization || '').trim(); }
function bangkokDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function previousDate(value) { const d = new Date(`${value}T12:00:00+07:00`); d.setDate(d.getDate() - 1); return bangkokDate(d); }
function safeInt(value, max = 2000000000) { const n = Number(value || 0); return Number.isInteger(n) && n >= 0 && n <= max ? n : null; }
function publicProfile(profile, legacy) {
  const legacyCredits = Number(legacy.credits || 0);
  const credits = Math.max(0, legacyCredits + Number(profile.diamondDelta || 0));
  const legacyExpiry = Date.parse(legacy.expiresAt || '') || 0;
  const bridgeExpiry = profile.bridgeExpiry ? profile.bridgeExpiry.getTime() : 0;
  return {
    memberCode: profile.memberCode, username: profile.username, credits,
    role: profile.username === 'aassddff123' ? 'admin' : 'user',
    expiresAt: new Date(Math.max(legacyExpiry, bridgeExpiry) || 0).toISOString(),
    valid: Math.max(legacyExpiry, bridgeExpiry) > Date.now()
  };
}

async function legacyMember(req) {
  const projectToken = sitesToken(req);
  const authorization = authHeader(req);
  if (!projectToken || !authorization.startsWith('Bearer ')) return null;
  const response = await fetch(`${LEGACY_ORIGIN}/api/member/me`, { headers: { accept: 'application/json', authorization, 'OAI-Sites-Authorization': `Bearer ${projectToken}` } });
  if (!response.ok) return null;
  const member = await response.json();
  const memberCode = String(member.memberCode || '').trim().toUpperCase();
  const username = String(member.username || '').trim().toLowerCase();
  if (!memberCode || !username) return null;
  return { ...member, memberCode, username };
}

async function syncProfile(member) {
  let profile = await LegacyProfile.findOneAndUpdate(
    { memberCode: member.memberCode },
    { $set: { username: member.username, lastLegacyCredits: Number(member.credits || 0), lastSeenAt: new Date() }, $setOnInsert: { diamondDelta: 0 } },
    { upsert: true, new: true }
  );
  if (member.username === 'aassddff123' && !profile.adminSeedApplied) {
    profile.diamondDelta = 1000 - Number(member.credits || 0);
    profile.adminSeedApplied = true;
    await profile.save();
  }
  return profile;
}

async function context(req, res) {
  const member = await legacyMember(req);
  if (!member) { res.status(401).json({ error: 'กรุณาเข้าสู่ระบบใหม่' }); return null; }
  const profile = await syncProfile(member);
  return { member, profile };
}

router.all('/sync', async (req, res) => {
  try { const ctx = await context(req, res); if (ctx) res.json(publicProfile(ctx.profile, ctx.member)); }
  catch (error) { console.error('Bridge sync:', error); res.status(503).json({ error: 'ระบบสมาชิกชั่วคราวไม่พร้อมใช้งาน' }); }
});

router.get('/activity', async (req, res) => {
  try {
    const ctx = await context(req, res); if (!ctx) return;
    const { profile, member } = ctx;
    const today = bangkokDate(); const last = profile.checkins.at(-1);
    const claimedToday = last?.claimDate === today;
    const eligible = member.username === 'aassddff123' || Boolean(member.expiresAt && Date.parse(member.expiresAt) > Date.now());
    res.json({ ...publicProfile(profile, member), eligible, claimedToday, streakDay: claimedToday || last?.claimDate === previousDate(today) ? Number(last?.streakDay || 0) : 0, rewards: [5,5,5,5,5,5,10], exchangeCost: 15, keys: profile.rewardKeys.slice(-20).reverse() });
  } catch (error) { console.error('Bridge activity:', error); res.status(503).json({ error: 'โหลดกิจกรรมไม่สำเร็จ' }); }
});

router.post('/activity/claim', async (req, res) => {
  try {
    const ctx = await context(req, res); if (!ctx) return;
    const { profile, member } = ctx; const today = bangkokDate(); const last = profile.checkins.at(-1);
    if (member.username !== 'aassddff123' && (!member.expiresAt || Date.parse(member.expiresAt) <= Date.now())) return res.status(403).json({ error: 'กิจกรรมนี้สำหรับสมาชิกที่เคยเติมเงินจริงและมีประวัติใช้วันแล้ว' });
    if (last?.claimDate === today) return res.status(409).json({ error: 'รับเพชรวันนี้แล้ว' });
    const streakDay = last?.claimDate === previousDate(today) ? (Number(last.streakDay) % 7) + 1 : 1;
    const reward = streakDay === 7 ? 10 : 5;
    profile.checkins.push({ claimDate: today, streakDay, reward }); profile.diamondDelta += reward; await profile.save();
    res.json({ ok: true, reward, streakDay, credits: publicProfile(profile, member).credits });
  } catch (error) { console.error('Bridge claim:', error); res.status(503).json({ error: 'รับรางวัลไม่สำเร็จ' }); }
});

router.post('/activity/exchange', async (req, res) => {
  try {
    const ctx = await context(req, res); if (!ctx) return;
    const { profile, member } = ctx; const balance = publicProfile(profile, member).credits;
    if (member.username !== 'aassddff123' && (!member.expiresAt || Date.parse(member.expiresAt) <= Date.now())) return res.status(403).json({ error: 'บัญชียังไม่ผ่านเงื่อนไขกิจกรรม' });
    if (balance < 15) return res.status(409).json({ error: 'เพชรไม่พอ ต้องใช้ 15 เพชร' });
    const code = `ACT-${crypto.randomBytes(4).toString('hex').toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    profile.diamondDelta -= 15; profile.rewardKeys.push({ code, durationDays: 1 }); await profile.save();
    res.status(201).json({ ok: true, code, durationDays: 1, credits: publicProfile(profile, member).credits });
  } catch (error) { console.error('Bridge exchange:', error); res.status(503).json({ error: 'สร้างคีย์ไม่สำเร็จ' }); }
});

router.post('/coupon/redeem', async (req, res) => {
  try {
    const ctx = await context(req, res); if (!ctx) return;
    const code = String(req.body?.code || req.body?.couponCode || '').trim().toUpperCase();
    const key = ctx.profile.rewardKeys.find(item => item.code === code);
    if (!key || key.redeemedAt) return res.status(400).json({ error: 'คีย์ไม่ถูกต้องหรือถูกใช้แล้ว' });
    const start = Math.max(Date.now(), Date.parse(ctx.member.expiresAt || '') || 0, ctx.profile.bridgeExpiry?.getTime() || 0);
    const expiresAt = new Date(start + 86400000 * Number(key.durationDays || 1));
    key.redeemedAt = new Date(); ctx.profile.bridgeExpiry = expiresAt;
    ctx.profile.usageLogs.push({ code, source: 'activity', durationDays: Number(key.durationDays || 1), usedAt: new Date(), expiresAt });
    await ctx.profile.save(); res.json({ ok: true, expiresAt, durationDays: key.durationDays, message: 'เพิ่มวันใช้งานสำเร็จ' });
  } catch (error) { console.error('Bridge redeem:', error); res.status(503).json({ error: 'ใช้คีย์ไม่สำเร็จ' }); }
});

router.get('/farm', async (req, res) => {
  try {
    const ctx = await context(req, res); if (!ctx) return;
    const events = await FarmEvent.find({ memberCode: ctx.member.memberCode }).sort({ occurredAt: -1 }).limit(300).lean();
    const summaries = await FarmEvent.aggregate([{ $match: { memberCode: ctx.member.memberCode } }, { $group: { _id: '$botType', rounds: { $sum: 1 }, coins: { $sum: '$coins' }, exp: { $sum: '$exp' }, powder: { $sum: '$powder' }, durationSeconds: { $sum: '$durationSeconds' }, lastAt: { $max: '$occurredAt' } } }]);
    // Additive breakdown by device label (e.g. "01".."05") so a member running
    // several bot windows on the same account can see each one's totals
    // separately. Existing `summaries`/`events` shapes are untouched.
    const deviceSummaries = await FarmEvent.aggregate([{ $match: { memberCode: ctx.member.memberCode } }, { $group: { _id: { deviceId: '$deviceId', botType: '$botType' }, rounds: { $sum: 1 }, coins: { $sum: '$coins' }, exp: { $sum: '$exp' }, powder: { $sum: '$powder' }, durationSeconds: { $sum: '$durationSeconds' }, lastAt: { $max: '$occurredAt' } } }, { $sort: { '_id.deviceId': 1 } }]);
    const latestVersion = events.find(event => event.version)?.version || '';
    res.json({ summaries: summaries.map(x => ({ botType: x._id, ...x })), deviceSummaries: deviceSummaries.map(x => ({ deviceId: x._id.deviceId, botType: x._id.botType, ...x })), latestVersion, events });
  } catch (error) { console.error('Bridge farm:', error); res.status(503).json({ error: 'โหลดข้อมูลฟาร์มไม่สำเร็จ' }); }
});

router.get('/usage-history', async (req, res) => { try { const ctx = await context(req, res); if (ctx) res.json({ history: ctx.profile.usageLogs.slice(-100).reverse() }); } catch { res.status(503).json({ error: 'โหลดประวัติไม่สำเร็จ' }); } });

router.post('/usage/log', async (req, res) => {
  try {
    const ctx = await context(req, res); if (!ctx) return;
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (!code || ctx.profile.usageLogs.some(row => row.code === code)) return res.json({ ok: true });
    const expiresAt = new Date(req.body?.expiresAt || ctx.member.expiresAt || Date.now());
    const durationDays = Math.max(1, Number(req.body?.durationDays || 1));
    ctx.profile.usageLogs.push({ code, source: 'topup', durationDays, usedAt: new Date(), expiresAt }); await ctx.profile.save();
    res.json({ ok: true });
  } catch { res.status(503).json({ error: 'บันทึกประวัติไม่สำเร็จ' }); }
});

router.post('/license/check', async (req, res) => {
  try {
    const token = sitesToken(req); const memberCode = String(req.body?.memberCode || '').trim().toUpperCase();
    if (!token || !memberCode) return res.status(400).json({ valid: false, reason: 'รหัสสมาชิกไม่ถูกต้อง' });
    const response = await fetch(`${LEGACY_ORIGIN}/api/license/check`, { method: 'POST', headers: { 'content-type': 'application/json', 'OAI-Sites-Authorization': `Bearer ${token}` }, body: JSON.stringify({ memberCode }) });
    const legacy = await response.json();
    const profile = await LegacyProfile.findOne({ memberCode });
    const legacyExpiry = Date.parse(legacy.expiresAt || '') || 0; const bridgeExpiry = profile?.bridgeExpiry?.getTime() || 0;
    const expiresAtMs = Math.max(legacyExpiry, bridgeExpiry);
    return res.json({ valid: expiresAtMs > Date.now(), memberName: legacy.memberName || profile?.username || '', expiresAt: expiresAtMs ? new Date(expiresAtMs).toISOString() : null, reason: expiresAtMs > Date.now() ? undefined : (legacy.reason || 'สิทธิ์ใช้งานหมดอายุ') });
  } catch (error) { console.error('Bridge license:', error); res.status(503).json({ valid: false, reason: 'ตรวจสอบสิทธิ์ไม่สำเร็จ' }); }
});

router.post('/farm-event', async (req, res) => {
  try {
    const token = sitesToken(req); const p = req.body || {}; const memberCode = String(p.memberCode || '').trim().toUpperCase();
    if (!token || !memberCode) return res.status(401).json({ error: 'ข้อมูลสมาชิกไม่ครบ' });
    const check = await fetch(`${LEGACY_ORIGIN}/api/license/check`, { method: 'POST', headers: { 'content-type': 'application/json', 'OAI-Sites-Authorization': `Bearer ${token}` }, body: JSON.stringify({ memberCode }) });
    const license = await check.json(); if (!check.ok || !license.valid) return res.status(403).json({ error: 'สิทธิ์สมาชิกไม่พร้อม' });
    const nums = ['runRound','coins','exp','powder','durationSeconds'].map(k => safeInt(p[k])); if (nums.some(x => x === null) || nums[0] < 1) return res.status(400).json({ error: 'ข้อมูลฟาร์มไม่ถูกต้อง' });
    const event = await FarmEvent.findOneAndUpdate({ eventId: String(p.eventId) }, { $setOnInsert: { eventId: String(p.eventId), memberCode, username: String(license.memberName || '').toLowerCase(), botType: p.botType, runId: String(p.runId), runRound: nums[0], coins: nums[1], exp: nums[2], powder: nums[3], durationSeconds: nums[4], deviceId: String(p.deviceId || ''), version: String(p.version || '').slice(0, 40), occurredAt: new Date(p.occurredAt || Date.now()) } }, { upsert: true, new: true, rawResult: true });
    res.json({ ok: true, accepted: !event?.lastErrorObject?.updatedExisting });
  } catch (error) { if (error?.code === 11000) return res.json({ ok: true, accepted: false, duplicate: true }); console.error('Farm ingest:', error); res.status(503).json({ error: 'บันทึกข้อมูลฟาร์มไม่สำเร็จ' }); }
});

router.get('/admin/farm', async (req, res) => {
  try {
    const ctx = await context(req, res); if (!ctx) return; if (ctx.member.username !== 'aassddff123') return res.status(403).json({ error: 'Admin only' });
    const events = await FarmEvent.find().sort({ occurredAt: -1 }).limit(500).lean();
    const summaries = await FarmEvent.aggregate([{ $group: { _id: { memberCode: '$memberCode', username: '$username', botType: '$botType' }, rounds: { $sum: 1 }, coins: { $sum: '$coins' }, exp: { $sum: '$exp' }, powder: { $sum: '$powder' }, lastAt: { $max: '$occurredAt' } } }, { $sort: { lastAt: -1 } }]);
    res.json({ summaries, events });
  } catch { res.status(503).json({ error: 'โหลดข้อมูลแอดมินไม่สำเร็จ' }); }
});

module.exports = router;
