const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true, select: false },
    currency: { type: String, default: 'INR' },
    financePreferences: {
      country: { type: String, default: 'IN' },
      currency: { type: String, default: 'INR' },
      numberFormat: { type: String, enum: ['indian', 'international'], default: 'indian' },
      paydayDay: { type: Number, min: 1, max: 31, default: 1 },
      fiscalYearStart: { type: String, enum: ['april', 'january'], default: 'april' },
      monthlySavingsGoalPaise: { type: Number, min: 0, default: 2000000 },
      taxBracketPercent: { type: Number, min: 0, max: 60, default: 20 },
      defaultPaymentMethod: {
        type: String,
        enum: ['upi', 'credit_card', 'debit_card', 'cash', 'netbanking'],
        default: 'upi',
      },
    },
    watchtowerConfig: {
      highAmountThresholdPaise: { type: Number, default: 1000000 }, // Rs. 10,000
      highFrequencyWindowMinutes: { type: Number, default: 60 },
      highFrequencyMaxCount: { type: Number, default: 5 },
      recurringVariancePercent: { type: Number, default: 25 },
    },
    onboardingCompleted: { type: Boolean, default: true },
    refreshTokens: [{ tokenHash: String, expiresAt: Date }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
