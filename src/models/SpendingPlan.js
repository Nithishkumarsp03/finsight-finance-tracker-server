const mongoose = require('mongoose');

const PLAN_PURPOSES = [
  'travel',
  'occasion',
  'home',
  'medical',
  'education',
  'shopping',
  'project',
  'general',
];

const PLAN_STATUSES = ['upcoming', 'active', 'completed'];

const allocationItemSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, trim: true, default: 'Other', maxlength: 60 },
    plannedPaise: { type: Number, required: true, min: 0 },
  },
  { _id: true }
);

const billAttachmentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    mimeType: { type: String, required: true, trim: true, maxlength: 100 },
    sizeBytes: { type: Number, required: true, min: 1 },
    b2Bucket: { type: String, required: true, trim: true },
    b2Key: { type: String, required: true, trim: true },
    amountPaise: { type: Number, min: 0, default: 0 },
    transactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    notes: { type: String, trim: true, default: '', maxlength: 300 },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const spendingPlanSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    purpose: { type: String, enum: PLAN_PURPOSES, default: 'general' },
    status: { type: String, enum: PLAN_STATUSES, default: 'active', index: true },
    startDate: { type: Date, required: true, default: Date.now },
    endDate: { type: Date, default: null },
    totalBudgetPaise: { type: Number, required: true, min: 0, default: 0 },
    cashReservePaise: { type: Number, min: 0, default: 0 },
    allocations: { type: [allocationItemSchema], default: [] },
    bills: { type: [billAttachmentSchema], default: [] },
    notes: { type: String, trim: true, default: '', maxlength: 400 },
  },
  { timestamps: true }
);

spendingPlanSchema.index({ userId: 1, status: 1, startDate: -1 });

module.exports = mongoose.model('SpendingPlan', spendingPlanSchema);
module.exports.PLAN_PURPOSES = PLAN_PURPOSES;
module.exports.PLAN_STATUSES = PLAN_STATUSES;
