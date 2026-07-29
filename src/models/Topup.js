const mongoose = require('mongoose');

const topupSchema = new mongoose.Schema({
  orderId: {
    type: String,
    unique: true,
    sparse: true,
    index: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  username: String,
  amount: {
    type: Number,
    required: true
  },
  amountSatang: {
    type: Number
  },
  diamonds: Number,
  slipImage: String, // filename in /uploads
  slipRef: {
    type: String,
    unique: true,
    sparse: true,
    index: true
  },
  payloadHash: {
    type: String,
    unique: true,
    sparse: true,
    index: true
  },
  status: {
    type: String,
    enum: ['pending', 'verifying', 'approved', 'rejected', 'pending_review', 'duplicate'],
    default: 'pending'
  },
  verifiedBy: {
    type: String,
    enum: ['thunder_v2', 'admin', 'manual'],
    default: 'thunder_v2'
  },
  adminNote: String,
  createdAt: {
    type: Date,
    default: Date.now
  },
  processedAt: Date
});

module.exports = mongoose.model('Topup', topupSchema);
