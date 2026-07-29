const mongoose = require('mongoose');

const settingsSchema = new mongoose.Schema({
  key: { type: String, unique: true, required: true },
  value: mongoose.Schema.Types.Mixed
});

// Default settings structure:
// botStatus: 'online' | 'maintenance'
// announcement: String
// promptPayNumber: String
// videoUrl: String (tutorial video)
// steps: [{ id, text }]
// bots: [{ id, name, version, downloadUrl, description }]
// packages: [{ days, diamonds, label }]
// botDownloadName: String
// botVersion: String
// botDownloadUrl: String

module.exports = mongoose.model('Settings', settingsSchema);
