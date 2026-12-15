const mongoose = require('mongoose');

const emailConnectionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    provider: { type: String, enum: ['gmail'], default: 'gmail' },
    connectionMode: {
      type: String,
      enum: ['none', 'oauth', 'imap', 'demo'],
      default: 'none',
    },
    emailAddress: { type: String, trim: true, lowercase: true, default: '' },
    scopes: [{ type: String }],
    encryptedRefreshToken: { type: String, default: '', select: false },
    encryptedAccessToken: { type: String, default: '', select: false },
    encryptedAppPassword: { type: String, default: '', select: false },
    tokenExpiresAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ['disconnected', 'connected', 'imap_connected', 'demo_connected'],
      default: 'disconnected',
    },
    autoImportEnabled: { type: Boolean, default: false },
    defaultAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
    lastSyncedAt: { type: Date, default: null },
    lastSyncSummary: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('EmailConnection', emailConnectionSchema);
