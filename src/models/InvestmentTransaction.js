const mongoose = require('mongoose');

const investmentTransactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    holdingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Holding',
      required: true,
      index: true,
    },
    tradeType: { type: String, enum: ['buy', 'sell', 'dividend'], required: true },
    quantity: { type: Number, default: 0, min: 0 },
    pricePaise: { type: Number, default: 0, min: 0 },
    feesPaise: { type: Number, default: 0, min: 0 },
    totalAmountPaise: { type: Number, required: true, min: 0 },
    realizedPnlPaise: { type: Number, default: 0 },
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
    notes: { type: String, default: '' },
    tradedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

investmentTransactionSchema.index({ userId: 1, tradedAt: -1 });

module.exports = mongoose.model('InvestmentTransaction', investmentTransactionSchema);
