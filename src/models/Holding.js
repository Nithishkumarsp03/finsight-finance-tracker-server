const mongoose = require('mongoose');

const ASSET_TYPES = ['stock', 'mutual_fund', 'etf'];

const holdingSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    assetType: { type: String, enum: ASSET_TYPES, required: true },
    symbol: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    exchange: { type: String, trim: true, default: 'NSE' },
    quantity: { type: Number, default: 0, min: 0 },
    avgCostPaise: { type: Number, default: 0, min: 0 },
    totalCostPaise: { type: Number, default: 0, min: 0 },
    ltpPaise: { type: Number, default: 0, min: 0 },
    realizedPnlPaise: { type: Number, default: 0 },
    totalDividendsPaise: { type: Number, default: 0 },
    priceSource: { type: String, enum: ['manual', 'sample'], default: 'manual' },
    lastPriceUpdatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

holdingSchema.index({ userId: 1, symbol: 1, assetType: 1 }, { unique: true });

module.exports = mongoose.model('Holding', holdingSchema);
module.exports.ASSET_TYPES = ASSET_TYPES;
