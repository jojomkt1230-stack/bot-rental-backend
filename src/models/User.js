const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    minlength: 3,
    maxlength: 30
  },
  password: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ['user', 'admin'],
    default: 'user'
  },
  diamonds: {
    type: Number,
    default: 0,
    min: 0
  },
  // Bot rental expiry
  botExpiry: {
    type: Date,
    default: null
  },
  // Which bots the user has access to
  activeBots: [{
    botId: String, // 'coin', 'invite', 'dust'
    expiresAt: Date
  }],
  // Single device session control
  sessionToken: {
    type: String,
    default: null
  },
  sessionDevice: {
    type: String,
    default: null
  },
  // User activity log
  activityLog: [{
    type: {
      type: String,
      enum: ['topup', 'rental', 'admin_adjust', 'compensation']
    },
    amount: Number,
    description: String,
    createdAt: { type: Date, default: Date.now }
  }],
  isActive: {
    type: Boolean,
    default: true
  },
  lastLogin: Date,
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Virtual: bot days remaining
userSchema.virtual('botDaysRemaining').get(function () {
  if (!this.botExpiry) return 0;
  const now = new Date();
  const diff = this.botExpiry - now;
  return diff > 0 ? Math.ceil(diff / (1000 * 60 * 60 * 24)) : 0;
});

userSchema.set('toJSON', { virtuals: true });

module.exports = mongoose.model('User', userSchema);
