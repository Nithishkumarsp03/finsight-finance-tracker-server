const mongoose = require('mongoose');

const dueSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    dueType: {
      type: String,
      enum: ['loan_emi', 'rent', 'credit_card_bill', 'transport_pass', 'utility', 'subscription', 'other'],
      required: true,
    },
    category: { type: String, required: true, trim: true },
    amountPaise: { type: Number, required: true, min: 1 },
    dueDate: { type: Date, required: true, index: true },
    frequency: {
      type: String,
      enum: ['one_time', 'monthly', 'quarterly', 'yearly', 'custom'],
      default: 'monthly',
    },
    intervalCount: { type: Number, min: 1, max: 365, default: 1 },
    intervalUnit: {
      type: String,
      enum: ['days', 'weeks', 'months', 'years'],
      default: 'months',
    },
    autoLog: { type: Boolean, default: false },
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
    linkedLoanOrCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
    status: {
      type: String,
      enum: ['upcoming', 'paid', 'overdue'],
      default: 'upcoming',
    },
    lastPaidAt: { type: Date, default: null },
    notes: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

dueSchema.index({ userId: 1, status: 1, dueDate: 1 });

module.exports = mongoose.model('Due', dueSchema);
