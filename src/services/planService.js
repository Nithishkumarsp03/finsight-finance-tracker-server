const crypto = require('crypto');
const SpendingPlan = require('../models/SpendingPlan');
const Transaction = require('../models/Transaction');
const b2StorageService = require('./b2StorageService');
const { AppError } = require('../utils/errors');

const MAX_BILL_BYTES = 10 * 1024 * 1024; // 10 MB

function formatBill(b) {
  return {
    id: b._id.toString(),
    title: b.title,
    fileName: b.fileName,
    mimeType: b.mimeType,
    sizeBytes: b.sizeBytes,
    amountPaise: b.amountPaise || 0,
    transactionId: b.transactionId ? b.transactionId.toString() : null,
    notes: b.notes || '',
    uploadedAt: b.uploadedAt,
  };
}

function normalizeKey(value) {
  return String(value || '').trim().toLowerCase();
}

/**
 * Compute live budget rollups, payment-mode splits, and allocation comparisons
 * for a SpendingPlan and its linked transactions.
 */
function buildPlanMetrics(planDoc, txs) {
  const allocations = (planDoc.allocations || []).map((a) => ({
    id: a._id ? a._id.toString() : undefined,
    label: a.label,
    category: a.category || 'Other',
    plannedPaise: a.plannedPaise || 0,
    actualPaise: 0,
  }));

  let spentPaise = 0;
  let refundOrIncomePaise = 0;
  let cashSpentPaise = 0;
  let cardBankSpentPaise = 0;
  let unplannedSpentPaise = 0;

  for (const tx of txs) {
    if (tx.type === 'income') {
      refundOrIncomePaise += tx.amountPaise;
      continue;
    }
    if (tx.type !== 'expense') continue;

    spentPaise += tx.amountPaise;
    if (tx.paymentMethod === 'cash') {
      cashSpentPaise += tx.amountPaise;
    } else {
      cardBankSpentPaise += tx.amountPaise;
    }

    const itemKey = normalizeKey(tx.planItemLabel);
    const catKey = normalizeKey(tx.category);
    let matched = itemKey
      ? allocations.find((a) => normalizeKey(a.label) === itemKey)
      : null;

    if (!matched && catKey) {
      matched = allocations.find(
        (a) => normalizeKey(a.category) === catKey || normalizeKey(a.label) === catKey
      );
    }

    if (matched) {
      matched.actualPaise += tx.amountPaise;
    } else {
      unplannedSpentPaise += tx.amountPaise;
    }
  }

  const enrichedAllocations = allocations.map((a) => {
    const remainingPaise = a.plannedPaise - a.actualPaise;
    const utilizationPercent =
      a.plannedPaise > 0 ? Math.round((a.actualPaise / a.plannedPaise) * 100) : a.actualPaise > 0 ? 100 : 0;
    return {
      ...a,
      remainingPaise,
      utilizationPercent,
      isOver: a.actualPaise > a.plannedPaise,
    };
  });

  const allocatedPaise = enrichedAllocations.reduce((s, a) => s + a.plannedPaise, 0);
  const netSpentPaise = spentPaise - refundOrIncomePaise;
  const totalBudgetPaise = planDoc.totalBudgetPaise || 0;
  const remainingBudgetPaise = totalBudgetPaise - netSpentPaise;
  const unallocatedBufferPaise = totalBudgetPaise - allocatedPaise;
  const utilizationPercent =
    totalBudgetPaise > 0 ? Math.round((Math.max(0, netSpentPaise) / totalBudgetPaise) * 100) : 0;

  return {
    id: planDoc._id.toString(),
    title: planDoc.title,
    purpose: planDoc.purpose,
    status: planDoc.status,
    startDate: planDoc.startDate,
    endDate: planDoc.endDate,
    totalBudgetPaise,
    cashReservePaise: planDoc.cashReservePaise || 0,
    allocatedPaise,
    unallocatedBufferPaise,
    spentPaise,
    refundOrIncomePaise,
    netSpentPaise,
    cashSpentPaise,
    cardBankSpentPaise,
    unplannedSpentPaise,
    remainingBudgetPaise,
    utilizationPercent,
    isOverBudget: totalBudgetPaise > 0 && netSpentPaise > totalBudgetPaise,
    transactionCount: txs.length,
    billsCount: (planDoc.bills || []).length,
    allocations: enrichedAllocations,
    notes: planDoc.notes || '',
    createdAt: planDoc.createdAt,
  };
}

async function listPlans(userId, { status } = {}) {
  const filter = { userId };
  if (status && ['upcoming', 'active', 'completed'].includes(status)) {
    filter.status = status;
  }

  const plans = await SpendingPlan.find(filter).sort({ startDate: -1, createdAt: -1 });
  const planIds = plans.map((p) => p._id);

  const txs = planIds.length
    ? await Transaction.find({ userId, planId: { $in: planIds } })
    : [];

  const byPlan = new Map();
  for (const tx of txs) {
    const key = tx.planId.toString();
    if (!byPlan.has(key)) byPlan.set(key, []);
    byPlan.get(key).push(tx);
  }

  return plans.map((p) => buildPlanMetrics(p, byPlan.get(p._id.toString()) || []));
}

async function createPlan(userId, data) {
  const plan = await SpendingPlan.create({
    userId,
    title: data.title,
    purpose: data.purpose || 'general',
    status: data.status || 'active',
    startDate: data.startDate ? new Date(data.startDate) : new Date(),
    endDate: data.endDate ? new Date(data.endDate) : null,
    totalBudgetPaise: data.totalBudgetPaise ?? 0,
    cashReservePaise: data.cashReservePaise ?? 0,
    allocations: (data.allocations || []).map((a) => ({
      label: a.label,
      category: a.category || 'Other',
      plannedPaise: a.plannedPaise ?? 0,
    })),
    notes: data.notes || '',
  });

  return buildPlanMetrics(plan, []);
}

async function getPlanDetail(userId, planId) {
  const plan = await SpendingPlan.findOne({ _id: planId, userId });
  if (!plan) {
    throw new AppError('Plan not found', 404, 'PLAN_NOT_FOUND');
  }

  const txs = await Transaction.find({ userId, planId: plan._id })
    .populate('accountId', 'name type last4')
    .sort({ occurredAt: -1, createdAt: -1 });

  // Suggest untagged transactions inside the plan's date window (or last 14 days if open-ended)
  const windowStart = new Date(plan.startDate);
  windowStart.setDate(windowStart.getDate() - 1);
  const windowEnd = plan.endDate ? new Date(plan.endDate) : new Date();
  windowEnd.setHours(23, 59, 59, 999);

  const suggested = await Transaction.find({
    userId,
    planId: null,
    type: { $in: ['expense', 'income'] },
    occurredAt: { $gte: windowStart, $lte: windowEnd },
  })
    .populate('accountId', 'name type last4')
    .sort({ occurredAt: -1 })
    .limit(25);

  const formatRow = (tx) => ({
    id: tx._id.toString(),
    accountId: tx.accountId?._id?.toString() || tx.accountId?.toString(),
    account: tx.accountId?._id
      ? {
          id: tx.accountId._id.toString(),
          name: tx.accountId.name,
          type: tx.accountId.type,
          last4: tx.accountId.last4 || '',
        }
      : null,
    type: tx.type,
    category: tx.category,
    amountPaise: tx.amountPaise,
    merchant: tx.merchant || '',
    description: tx.description || '',
    paymentMethod: tx.paymentMethod || 'other',
    source: tx.source || 'manual',
    planItemLabel: tx.planItemLabel || '',
    occurredAt: tx.occurredAt,
  });

  const bills = [...(plan.bills || [])]
    .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))
    .map(formatBill);

  return {
    plan: buildPlanMetrics(plan, txs),
    transactions: txs.map(formatRow),
    suggestedTransactions: suggested.map(formatRow),
    bills,
  };
}

async function updatePlan(userId, planId, updates) {
  const plan = await SpendingPlan.findOne({ _id: planId, userId });
  if (!plan) {
    throw new AppError('Plan not found', 404, 'PLAN_NOT_FOUND');
  }

  if (updates.title !== undefined) plan.title = updates.title;
  if (updates.purpose !== undefined) plan.purpose = updates.purpose;
  if (updates.status !== undefined) plan.status = updates.status;
  if (updates.startDate !== undefined) plan.startDate = new Date(updates.startDate);
  if (updates.endDate !== undefined) {
    plan.endDate = updates.endDate ? new Date(updates.endDate) : null;
  }
  if (updates.totalBudgetPaise !== undefined) plan.totalBudgetPaise = updates.totalBudgetPaise;
  if (updates.cashReservePaise !== undefined) plan.cashReservePaise = updates.cashReservePaise;
  if (updates.notes !== undefined) plan.notes = updates.notes;
  if (updates.allocations !== undefined) {
    plan.allocations = updates.allocations.map((a) => ({
      label: a.label,
      category: a.category || 'Other',
      plannedPaise: a.plannedPaise ?? 0,
    }));
  }

  await plan.save();
  const txs = await Transaction.find({ userId, planId: plan._id });
  return buildPlanMetrics(plan, txs);
}

async function deletePlan(userId, planId) {
  const plan = await SpendingPlan.findOne({ _id: planId, userId });
  if (!plan) {
    throw new AppError('Plan not found', 404, 'PLAN_NOT_FOUND');
  }
  if (plan.bills && plan.bills.length > 0) {
    await Promise.allSettled(
      plan.bills.map((b) => b2StorageService.deleteObject({ key: b.b2Key }))
    );
  }
  await Transaction.updateMany(
    { userId, planId: plan._id },
    { $set: { planId: null, planItemLabel: '' } }
  );
  await SpendingPlan.deleteOne({ _id: plan._id });
  return { deleted: true };
}

async function uploadPlanBill(userId, planId, payload) {
  const plan = await SpendingPlan.findOne({ _id: planId, userId });
  if (!plan) {
    throw new AppError('Plan not found', 404, 'PLAN_NOT_FOUND');
  }

  const rawBase64 = String(payload.fileBase64 || '').replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(rawBase64, 'base64');
  if (!buffer.length) {
    throw new AppError('Uploaded bill file is empty', 400, 'EMPTY_FILE');
  }
  if (buffer.length > MAX_BILL_BYTES) {
    throw new AppError('Bill file exceeds 10 MB limit', 400, 'FILE_TOO_LARGE');
  }

  const safeName = payload.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const uid = crypto.randomBytes(6).toString('hex');
  const key = `plans/${userId}/${plan._id.toString()}/${Date.now()}_${uid}_${safeName}`;

  const uploaded = await b2StorageService.uploadObject({
    key,
    bodyBuffer: buffer,
    contentType: payload.mimeType,
  });

  plan.bills.push({
    title: payload.title?.trim() || payload.fileName,
    fileName: payload.fileName,
    mimeType: payload.mimeType,
    sizeBytes: uploaded.sizeBytes,
    b2Bucket: uploaded.bucket,
    b2Key: uploaded.key,
    amountPaise: payload.amountPaise || 0,
    transactionId: payload.transactionId || null,
    notes: payload.notes || '',
    uploadedAt: new Date(),
  });

  await plan.save();
  const created = plan.bills[plan.bills.length - 1];
  return formatBill(created);
}

async function viewPlanBill(userId, planId, billId) {
  const plan = await SpendingPlan.findOne({ _id: planId, userId });
  if (!plan) {
    throw new AppError('Plan not found', 404, 'PLAN_NOT_FOUND');
  }
  const bill = (plan.bills || []).id(billId);
  if (!bill) {
    throw new AppError('Bill attachment not found', 404, 'BILL_NOT_FOUND');
  }

  const obj = await b2StorageService.getObject({ key: bill.b2Key });
  return {
    buffer: obj.buffer,
    mimeType: bill.mimeType || obj.contentType,
    fileName: bill.fileName,
  };
}

async function deletePlanBill(userId, planId, billId) {
  const plan = await SpendingPlan.findOne({ _id: planId, userId });
  if (!plan) {
    throw new AppError('Plan not found', 404, 'PLAN_NOT_FOUND');
  }
  const bill = (plan.bills || []).id(billId);
  if (!bill) {
    throw new AppError('Bill attachment not found', 404, 'BILL_NOT_FOUND');
  }

  await b2StorageService.deleteObject({ key: bill.b2Key });
  bill.deleteOne();
  await plan.save();
  return { deleted: true };
}

async function attachTransactions(userId, planId, transactionIds, planItemLabel = '') {
  const plan = await SpendingPlan.findOne({ _id: planId, userId });
  if (!plan) {
    throw new AppError('Plan not found', 404, 'PLAN_NOT_FOUND');
  }
  const res = await Transaction.updateMany(
    { _id: { $in: transactionIds }, userId },
    { $set: { planId: plan._id, planItemLabel: planItemLabel || '' } }
  );
  return { attachedCount: res.modifiedCount || 0 };
}

async function detachTransaction(userId, planId, txId) {
  const tx = await Transaction.findOneAndUpdate(
    { _id: txId, userId, planId },
    { $set: { planId: null, planItemLabel: '' } },
    { new: true }
  );
  if (!tx) {
    throw new AppError('Transaction not linked to this plan', 404, 'TRANSACTION_NOT_FOUND');
  }
  return { detached: true };
}

module.exports = {
  buildPlanMetrics,
  listPlans,
  createPlan,
  getPlanDetail,
  updatePlan,
  deletePlan,
  attachTransactions,
  detachTransaction,
  uploadPlanBill,
  viewPlanBill,
  deletePlanBill,
};
