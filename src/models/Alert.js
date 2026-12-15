const mongoose = require('mongoose');

const ALERT_RULES = [
  'high_amount',
  'possible_duplicate',
  'unknown_merchant',
  'high_frequency',
  'recurring_anomaly',
];

const alertSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    transactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
      required: true,
      index: true,
    },
    rule: { type: String, enum: ALERT_RULES, required: true },
    severity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    explanation: { type: String, required: true },
    reviewStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'flagged'],
      default: 'pending',
      index: true,
    },
    decision: { type: String, enum: ['confirmed', 'flagged', null], default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

alertSchema.index({ userId: 1, reviewStatus: 1, createdAt: -1 });

module.exports = mongoose.model('Alert', alertSchema);
module.exports.ALERT_RULES = ALERT_RULES;
