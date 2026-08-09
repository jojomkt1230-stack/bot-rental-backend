const mongoose = require('mongoose');

const legacyProfileSchema = new mongoose.Schema({
  memberCode: { type: String, required: true, unique: true, index: true },
  username: { type: String, required: true, lowercase: true, index: true },
  diamondDelta: { type: Number, default: 0 },
  adminSeedApplied: { type: Boolean, default: false },
  bridgeExpiry: { type: Date, default: null },
  lastLegacyCredits: { type: Number, default: 0 },
  lastSeenAt: { type: Date, default: Date.now },
  checkins: [{
    claimDate: String,
    streakDay: Number,
    reward: Number,
    createdAt: { type: Date, default: Date.now }
  }],
  rewardKeys: [{
    code: String,
    durationDays: { type: Number, default: 1 },
    createdAt: { type: Date, default: Date.now },
    redeemedAt: { type: Date, default: null }
  }],
  usageLogs: [{
    code: String,
    source: { type: String, enum: ['activity', 'topup', 'admin'], default: 'activity' },
    durationDays: Number,
    usedAt: Date,
    expiresAt: Date
  }]
}, { timestamps: true });

module.exports = mongoose.model('LegacyProfile', legacyProfileSchema);
