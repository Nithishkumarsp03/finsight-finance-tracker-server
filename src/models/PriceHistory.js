const mongoose = require('mongoose');

const priceHistorySchema = new mongoose.Schema(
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
    pricePaise: { type: Number, required: true, min: 0 },
    source: { type: String, enum: ['manual', 'sample'], default: 'manual' },
    recordedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

priceHistorySchema.index({ holdingId: 1, recordedAt: -1 });

module.exports = mongoose.model('PriceHistory', priceHistorySchema);
