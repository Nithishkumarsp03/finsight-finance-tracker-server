const mongoose = require('mongoose');

const ACCOUNT_TYPES = ['bank', 'cash', 'credit_card', 'debit_card', 'loan'];

const accountSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    type: { type: String, enum: ACCOUNT_TYPES, required: true },
    institution: { type: String, trim: true, default: '' },
    last4: { type: String, trim: true, maxlength: 4, default: '' },
    cardNetwork: {
      type: String,
      enum: ['VISA', 'Mastercard', 'RuPay', 'Amex', ''],
      default: '',
    },
    cardTheme: {
      type: String,
      enum: ['obsidian', 'titanium', 'midnight', 'emerald', ''],
      default: 'obsidian',
    },
    // For bank/cash/debit_card: positive = available funds
    // For credit_card: positive = current outstanding spent on card
    // For loan: positive = remaining principal/loan due
    balancePaise: { type: Number, default: 0 },
    creditLimitPaise: { type: Number, default: 0 },
    dueDay: { type: Number, min: 1, max: 31, default: null },
    minimumDuePaise: { type: Number, default: 0 },
    interestRate: { type: Number, default: 0 },
    linkedBankAccountId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
    },
    notes: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

accountSchema.index({ userId: 1, type: 1, isActive: 1 });

module.exports = mongoose.model('Account', accountSchema);
module.exports.ACCOUNT_TYPES = ACCOUNT_TYPES;
