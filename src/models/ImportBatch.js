const mongoose = require('mongoose');

const importBatchSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    source: {
      type: String,
      enum: ['sms', 'csv', 'sample_email', 'gmail'],
      required: true,
    },
    fileName: { type: String, default: '' },
    totalRecords: { type: Number, default: 0 },
    importedCount: { type: Number, default: 0 },
    duplicateCount: { type: Number, default: 0 },
    invalidCount: { type: Number, default: 0 },
    status: { type: String, enum: ['completed', 'partial', 'failed'], default: 'completed' },
    transactionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Transaction' }],
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ImportBatch', importBatchSchema);
