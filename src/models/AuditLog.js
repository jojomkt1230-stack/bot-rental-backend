const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  orderId: {
    type: String,
    index: true
  },
  userId: {
    type: String,
    index: true
  },
  transRef: {
    type: String,
    index: true
  },
  expectedAmountSatang: {
    type: Number
  },
  amountInSlipSatang: {
    type: Number
  },
  matchedAccountId: {
    type: String
  },
  isDuplicate: {
    type: Boolean
  },
  isAmountMatched: {
    type: Boolean
  },
  status: {
    type: String,
    required: true
  },
  errorCode: {
    type: String,
    default: null
  },
  timestamp: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('AuditLog', auditLogSchema);
