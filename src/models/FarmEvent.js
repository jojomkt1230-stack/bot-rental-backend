const mongoose = require('mongoose');

const farmEventSchema = new mongoose.Schema({
  eventId: { type: String, required: true, unique: true, index: true },
  memberCode: { type: String, required: true, index: true },
  username: { type: String, default: '' },
  botType: { type: String, enum: ['coin', 'powder'], required: true },
  runId: { type: String, required: true },
  runRound: { type: Number, required: true, min: 1 },
  coins: { type: Number, default: 0, min: 0 },
  exp: { type: Number, default: 0, min: 0 },
  powder: { type: Number, default: 0, min: 0 },
  durationSeconds: { type: Number, default: 0, min: 0 },
  deviceId: { type: String, default: '' },
  version: { type: String, default: '' },
  occurredAt: { type: Date, required: true }
}, { timestamps: true });

farmEventSchema.index({ memberCode: 1, botType: 1, runId: 1, runRound: 1 }, { unique: true });
module.exports = mongoose.model('FarmEvent', farmEventSchema);
