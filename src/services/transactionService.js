const Transaction = require('../models/Transaction');
const Account = require('../models/Account');
const Alert = require('../models/Alert');
const SpendingPlan = require('../models/SpendingPlan');
const { AppError } = require('../utils/errors');
const accountService = require('./accountService');
const watchtowerService = require('./watchtowerService');

function formatTransaction(tx) {
  const doc = tx.toObject ? tx.toObject() : tx;
  const acc = doc.accountId && typeof doc.accountId === 'object' ? doc.accountId : null;
  const toAcc = doc.toAccountId && typeof doc.toAccountId === 'object' ? doc.toAccountId : null;
  const planObj = doc.planId && typeof doc.planId === 'object' ? doc.planId : null;
  return {
    id: doc._id.toString(),
    accountId: acc ? acc._id.toString() : doc.accountId?.toString(),
    account: acc
      ? { id: acc._id.toString(), name: acc.name, type: acc.type, last4: acc.last4 || '' }
      : null,
    toAccountId: toAcc ? toAcc._id.toString() : doc.toAccountId?.toString() || null,
    toAccount: toAcc
      ? { id: toAcc._id.toString(), name: toAcc.name, type: toAcc.type, last4: toAcc.last4 || '' }
      : null,
    planId: planObj ? planObj._id.toString() : doc.planId?.toString() || null,
    plan: planObj
      ? { id: planObj._id.toString(), title: planObj.title, purpose: planObj.purpose }
      : null,
    planItemLabel: doc.planItemLabel || '',
    type: doc.type,
    category: doc.category,
    amountPaise: doc.amountPaise,
    merchant: doc.merchant || '',
    description: doc.description || '',
    paymentMethod: doc.paymentMethod || 'other',
    source: doc.source || 'manual',
    sourceRef: doc.sourceRef || '',
    occurredAt: doc.occurredAt,
    watchtowerStatus: doc.watchtowerStatus || 'clean',
    isRecurring: Boolean(doc.isRecurring),
    createdAt: doc.createdAt,
  };
}

async function createTransaction(userId, data, { skipWatchtower = false } = {}) {
  const account = await Account.findOne({ _id: data.accountId, userId, isActive: true });
  if (!account) {
    throw new AppError('Account not found or inactive', 404, 'ACCOUNT_NOT_FOUND');
  }

  let toAccount = null;
  if (data.type === 'transfer' && data.toAccountId) {
    toAccount = await Account.findOne({ _id: data.toAccountId, userId, isActive: true });
    if (!toAccount) {
      throw new AppError('Destination account not found', 404, 'TARGET_ACCOUNT_NOT_FOUND');
    }
    if (toAccount._id.equals(account._id)) {
      throw new AppError('Source and destination accounts must differ', 400, 'SAME_ACCOUNT_TRANSFER');
    }
  }

  if (data.dedupKey) {
    const dup = await Transaction.findOne({ userId, dedupKey: data.dedupKey });
    if (dup) {
      throw new AppError('Duplicate transaction already imported', 409, 'DUPLICATE_TRANSACTION');
    }
  }

  const defaultPaymentMethod =
    account.type === 'cash'
      ? 'cash'
      : account.type === 'credit_card'
      ? 'credit_card'
      : account.type === 'debit_card'
      ? 'debit_card'
      : 'netbanking';

  let resolvedPlanId = null;
  if (data.planId) {
    const plan = await SpendingPlan.findOne({ _id: data.planId, userId });
    if (!plan) {
      throw new AppError('Plan not found', 404, 'PLAN_NOT_FOUND');
    }
    resolvedPlanId = plan._id;
  }

  const tx = await Transaction.create({
    userId,
    accountId: account._id,
    toAccountId: toAccount ? toAccount._id : null,
    planId: resolvedPlanId,
    planItemLabel: data.planItemLabel || '',
    type: data.type,
    category: data.category || (data.type === 'transfer' ? 'Transfer' : 'Other'),
    amountPaise: data.amountPaise,
    merchant: data.merchant || '',
    description: data.description || '',
    paymentMethod: data.paymentMethod || defaultPaymentMethod,
    source: data.source || 'manual',
    sourceRef: data.sourceRef || '',
    dedupKey: data.dedupKey || null,
    rawText: data.rawText || '',
    occurredAt: data.occurredAt ? new Date(data.occurredAt) : new Date(),
    isRecurring: Boolean(data.isRecurring),
  });

  await accountService.applyBalanceDelta(userId, tx, 1);

  let alerts = [];
  if (!skipWatchtower) {
    alerts = await watchtowerService.evaluateTransaction(userId, tx);
  }

  const populated = await Transaction.findById(tx._id)
    .populate('accountId', 'name type last4')
    .populate('toAccountId', 'name type last4')
    .populate('planId', 'title purpose');

  return {
    transaction: formatTransaction(populated),
    alertsCount: alerts.length,
  };
}

async function listTransactions(userId, query = {}) {
  const filter = { userId };

  if (query.type) filter.type = query.type;
  if (query.category) filter.category = query.category;
  if (query.source) filter.source = query.source;
  if (query.planId) filter.planId = query.planId;
  if (query.accountId) {
    filter.$or = [{ accountId: query.accountId }, { toAccountId: query.accountId }];
  }
  if (query.startDate || query.endDate) {
    filter.occurredAt = {};
    if (query.startDate) filter.occurredAt.$gte = new Date(query.startDate);
    if (query.endDate) {
      const end = new Date(query.endDate);
      if (query.endDate.length <= 10) end.setHours(23, 59, 59, 999);
      filter.occurredAt.$lte = end;
    }
  }
  if (query.minAmountPaise || query.maxAmountPaise) {
    filter.amountPaise = {};
    if (query.minAmountPaise) filter.amountPaise.$gte = Number(query.minAmountPaise);
    if (query.maxAmountPaise) filter.amountPaise.$lte = Number(query.maxAmountPaise);
  }
  if (query.search) {
    const regex = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$and = filter.$and || [];
    filter.$and.push({
      $or: [{ merchant: regex }, { description: regex }, { category: regex }],
    });
  }

  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Transaction.find(filter)
      .populate('accountId', 'name type last4')
      .populate('toAccountId', 'name type last4')
      .populate('planId', 'title purpose')
      .sort({ occurredAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Transaction.countDocuments(filter),
  ]);

  return {
    transactions: items.map(formatTransaction),
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit) || 1,
    },
  };
}

async function getTransactionById(userId, txId) {
  const tx = await Transaction.findOne({ _id: txId, userId })
    .populate('accountId', 'name type last4')
    .populate('toAccountId', 'name type last4')
    .populate('planId', 'title purpose');
  if (!tx) {
    throw new AppError('Transaction not found', 404, 'TRANSACTION_NOT_FOUND');
  }
  return formatTransaction(tx);
}

async function updateTransaction(userId, txId, updates) {
  const existing = await Transaction.findOne({ _id: txId, userId });
  if (!existing) {
    throw new AppError('Transaction not found', 404, 'TRANSACTION_NOT_FOUND');
  }

  // Revert previous balance impact before applying updates
  await accountService.applyBalanceDelta(userId, existing, -1);

  if (updates.accountId && updates.accountId !== existing.accountId.toString()) {
    const acc = await Account.findOne({ _id: updates.accountId, userId, isActive: true });
    if (!acc) throw new AppError('Account not found', 404, 'ACCOUNT_NOT_FOUND');
    existing.accountId = acc._id;
  }
  if (updates.toAccountId !== undefined) {
    existing.toAccountId = updates.toAccountId || null;
  }
  if (updates.planId !== undefined) {
    if (updates.planId) {
      const plan = await SpendingPlan.findOne({ _id: updates.planId, userId });
      if (!plan) throw new AppError('Plan not found', 404, 'PLAN_NOT_FOUND');
      existing.planId = plan._id;
    } else {
      existing.planId = null;
      existing.planItemLabel = '';
    }
  }

  const fields = [
    'type',
    'category',
    'amountPaise',
    'merchant',
    'description',
    'paymentMethod',
    'occurredAt',
    'isRecurring',
    'planItemLabel',
  ];
  for (const field of fields) {
    if (updates[field] !== undefined) {
      existing[field] = field === 'occurredAt' ? new Date(updates[field]) : updates[field];
    }
  }
  await existing.save();

  await accountService.applyBalanceDelta(userId, existing, 1);

  const populated = await Transaction.findById(existing._id)
    .populate('accountId', 'name type last4')
    .populate('toAccountId', 'name type last4')
    .populate('planId', 'title purpose');
  return formatTransaction(populated);
}

async function deleteTransaction(userId, txId) {
  const existing = await Transaction.findOne({ _id: txId, userId });
  if (!existing) {
    throw new AppError('Transaction not found', 404, 'TRANSACTION_NOT_FOUND');
  }

  await accountService.applyBalanceDelta(userId, existing, -1);
  await Alert.deleteMany({ userId, transactionId: existing._id });
  await Transaction.deleteOne({ _id: existing._id });
  return { deleted: true };
}

async function getTransactionSummary(userId, { startDate, endDate } = {}) {
  const { buildSavingsComparison } = require('./dashboardService');
  const now = new Date();
  const start = startDate
    ? new Date(startDate)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const end = endDate
    ? new Date(endDate)
    : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

  const prevStart = new Date(start.getFullYear(), start.getMonth() - 1, 1, 0, 0, 0, 0);
  const prevEnd = new Date(start.getFullYear(), start.getMonth(), 0, 23, 59, 59, 999);
  const previousLabel = prevStart.toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });

  const [txs, prevTxs] = await Promise.all([
    Transaction.find({ userId, occurredAt: { $gte: start, $lte: end } }),
    Transaction.find({ userId, occurredAt: { $gte: prevStart, $lte: prevEnd } }),
  ]);

  let incomePaise = 0;
  let expensePaise = 0;
  let transferPaise = 0;
  const byCategory = {};

  for (const tx of txs) {
    if (tx.type === 'income') {
      incomePaise += tx.amountPaise;
    } else if (tx.type === 'expense') {
      expensePaise += tx.amountPaise;
      byCategory[tx.category] = (byCategory[tx.category] || 0) + tx.amountPaise;
    } else if (tx.type === 'transfer') {
      transferPaise += tx.amountPaise;
    }
  }

  return {
    period: { startDate: start, endDate: end },
    incomePaise,
    expensePaise,
    transferPaise,
    netSavingsPaise: incomePaise - expensePaise,
    savingsComparison: buildSavingsComparison(txs, prevTxs, previousLabel),
    transactionCount: txs.length,
    categoryBreakdown: Object.entries(byCategory)
      .map(([category, amountPaise]) => ({ category, amountPaise }))
      .sort((a, b) => b.amountPaise - a.amountPaise),
  };
}

module.exports = {
  createTransaction,
  listTransactions,
  getTransactionById,
  updateTransaction,
  deleteTransaction,
  getTransactionSummary,
  formatTransaction,
};
