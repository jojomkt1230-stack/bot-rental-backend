const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  orderId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  packageId: {
    type: String,
    required: true
  },
  expectedAmountSatang: {
    type: Number,
    required: true // Integer in Satang, e.g. 1500 for 15.00 THB
  },
  creditToReceive: {
    type: Number,
    required: true // Integer number of diamonds to credit
  },
  status: {
    type: String,
    enum: ['pending', 'verifying', 'approved', 'rejected', 'pending_review', 'expired'],
    default: 'pending',
    index: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  expiresAt: {
    type: Date,
    required: true
  }
});

module.exports = mongoose.model('Order', orderSchema);
