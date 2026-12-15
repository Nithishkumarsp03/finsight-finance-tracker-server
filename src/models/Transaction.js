const mongoose = require('mongoose');

const TRANSACTION_TYPES = ['income', 'expense', 'transfer'];
const TRANSACTION_SOURCES = ['manual', 'sms', 'csv', 'sample_email', 'gmail'];
const DEFAULT_CATEGORIES = [
  'Food & Dining',
  'Transport',
  'Rent',
  'Utilities',
  'Loan EMI / Due',
  'Credit Card Payment',
  'Shopping',
  'Healthcare',
  'Entertainment',
  'Education',
  'Travel',
  'Cash Withdrawal',
  'Investment',
  'Salary',
  'Freelance / Business',
  'Refund / Cashback',
  'Transfer',
  'Other',
];

const transactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    accountId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
      index: true,
    },
    toAccountId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
    },
    type: { type: String, enum: TRANSACTION_TYPES, required: true },
    category: { type: String, required: true, trim: true, default: 'Other' },
    amountPaise: { type: Number, required: true, min: 1 },
    merchant: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '' },
    paymentMethod: {
      type: String,
      enum: ['cash', 'upi', 'debit_card', 'credit_card', 'netbanking', 'auto_debit', 'other'],
      default: 'other',
    },
    source: { type: String, enum: TRANSACTION_SOURCES, default: 'manual' },
    sourceRef: { type: String, trim: true, default: '' },
    dedupKey: { type: String, trim: true, default: null },
    rawText: { type: String, default: '' },
    occurredAt: { type: Date, required: true, default: Date.now, index: true },
    watchtowerStatus: {
      type: String,
      enum: ['clean', 'pending_review', 'confirmed', 'flagged'],
      default: 'clean',
    },
    isRecurring: { type: Boolean, default: false },
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SpendingPlan',
      default: null,
      index: true,
    },
    planItemLabel: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

transactionSchema.index({ userId: 1, occurredAt: -1 });
transactionSchema.index(
  { userId: 1, dedupKey: 1 },
  { unique: true, partialFilterExpression: { dedupKey: { $type: 'string' } } }
);

module.exports = mongoose.model('Transaction', transactionSchema);
module.exports.TRANSACTION_TYPES = TRANSACTION_TYPES;
module.exports.TRANSACTION_SOURCES = TRANSACTION_SOURCES;
module.exports.DEFAULT_CATEGORIES = DEFAULT_CATEGORIES;
