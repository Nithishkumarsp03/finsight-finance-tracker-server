const Due = require('../models/Due');
const { AppError } = require('../utils/errors');
const transactionService = require('./transactionService');

function resolveInterval(doc) {
  if (doc.frequency === 'one_time') return { count: 0, unit: 'months' };
  if (doc.frequency === 'quarterly') return { count: doc.intervalCount > 1 ? doc.intervalCount : 3, unit: 'months' };
  if (doc.frequency === 'yearly') return { count: doc.intervalCount || 1, unit: 'years' };
  if (doc.frequency === 'monthly') return { count: doc.intervalCount || 1, unit: 'months' };
  return { count: doc.intervalCount || 1, unit: doc.intervalUnit || 'months' };
}

function formatIntervalLabel(doc) {
  if (doc.frequency === 'one_time') return 'One-time';
  const { count, unit } = resolveInterval(doc);
  if (count === 1 && unit === 'months') return 'Every month';
  if (count === 1 && unit === 'years') return 'Every year';
  const unitLabel = count === 1 ? unit.replace(/s$/, '') : unit;
  return `Every ${count} ${unitLabel}`;
}

function formatDue(d) {
  const doc = d.toObject ? d.toObject() : d;
  const now = new Date();
  let effectiveStatus = doc.status;
  if (doc.status === 'upcoming' && new Date(doc.dueDate) < new Date(now.setHours(0, 0, 0, 0))) {
    effectiveStatus = 'overdue';
  }
  const { count, unit } = resolveInterval(doc);
  return {
    id: doc._id.toString(),
    title: doc.title,
    dueType: doc.dueType,
    category: doc.category,
    amountPaise: doc.amountPaise,
    dueDate: doc.dueDate,
    frequency: doc.frequency,
    intervalCount: count,
    intervalUnit: unit,
    intervalLabel: formatIntervalLabel(doc),
    autoLog: Boolean(doc.autoLog),
    accountId: doc.accountId ? doc.accountId.toString() : null,
    linkedLoanOrCardId: doc.linkedLoanOrCardId ? doc.linkedLoanOrCardId.toString() : null,
    status: effectiveStatus,
    lastPaidAt: doc.lastPaidAt,
    notes: doc.notes || '',
  };
}

function advanceDateByInterval(date, doc) {
  const d = new Date(date);
  const { count, unit } = resolveInterval(doc);
  if (count <= 0) return d;
  if (unit === 'days') d.setDate(d.getDate() + count);
  else if (unit === 'weeks') d.setDate(d.getDate() + count * 7);
  else if (unit === 'months') d.setMonth(d.getMonth() + count);
  else if (unit === 'years') d.setFullYear(d.getFullYear() + count);
  return d;
}

async function recordDuePaymentTransaction(userId, due, payAccountId, payAmount, occurredAt) {
  if (due.linkedLoanOrCardId) {
    return transactionService.createTransaction(userId, {
      accountId: payAccountId,
      toAccountId: due.linkedLoanOrCardId.toString(),
      type: 'transfer',
      category: due.category || 'Loan EMI / Due',
      amountPaise: payAmount,
      merchant: due.title,
      description: `Recurring due (${formatIntervalLabel(due)}): ${due.title}`,
      occurredAt,
      isRecurring: true,
    });
  }

  return transactionService.createTransaction(userId, {
    accountId: payAccountId,
    type: 'expense',
    category: due.category || 'Utilities',
    amountPaise: payAmount,
    merchant: due.title,
    description: `Recurring due (${formatIntervalLabel(due)}): ${due.title}`,
    occurredAt,
    isRecurring: true,
  });
}

/**
 * Automatically logs transactions for recurring dues with autoLog=true whose dueDate <= end of today.
 * Advances dueDate by the configured interval (capped at 12 catch-up cycles per call for safety).
 */
async function processAutoDues(userId) {
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const dueItems = await Due.find({
    userId,
    autoLog: true,
    status: { $ne: 'paid' },
    dueDate: { $lte: endOfToday },
    accountId: { $ne: null },
  });

  let autoLoggedCount = 0;
  for (const due of dueItems) {
    let safety = 0;
    while (due.dueDate <= endOfToday && due.status !== 'paid' && safety < 12) {
      safety += 1;
      try {
        await recordDuePaymentTransaction(
          userId,
          due,
          due.accountId.toString(),
          due.amountPaise,
          new Date(due.dueDate)
        );
        autoLoggedCount += 1;
        due.lastPaidAt = new Date(due.dueDate);
        if (due.frequency === 'one_time') {
          due.status = 'paid';
        } else {
          due.dueDate = advanceDateByInterval(due.dueDate, due);
          due.status = 'upcoming';
        }
        await due.save();
      } catch {
        break;
      }
    }
  }
  return autoLoggedCount;
}

async function createDue(userId, data) {
  const frequency = data.frequency || 'monthly';
  let intervalCount = Number(data.intervalCount || 1);
  let intervalUnit = data.intervalUnit || 'months';

  if (frequency === 'quarterly' && !data.intervalCount) {
    intervalCount = 3;
    intervalUnit = 'months';
  } else if (frequency === 'yearly' && !data.intervalCount) {
    intervalCount = 1;
    intervalUnit = 'years';
  }

  const due = await Due.create({
    userId,
    title: data.title,
    dueType: data.dueType,
    category: data.category,
    amountPaise: data.amountPaise,
    dueDate: new Date(data.dueDate),
    frequency,
    intervalCount,
    intervalUnit,
    autoLog: Boolean(data.autoLog),
    accountId: data.accountId || null,
    linkedLoanOrCardId: data.linkedLoanOrCardId || null,
    notes: data.notes || '',
  });

  // If autoLog is enabled and dueDate is today or earlier, log immediately
  if (due.autoLog && due.accountId) {
    await processAutoDues(userId);
    const refreshed = await Due.findById(due._id);
    if (refreshed) return formatDue(refreshed);
  }

  return formatDue(due);
}

async function listDues(userId, { status } = {}) {
  await processAutoDues(userId);
  const dues = await Due.find({ userId }).sort({ dueDate: 1 });
  const formatted = dues.map(formatDue);
  if (status) {
    return formatted.filter((d) => d.status === status);
  }
  return formatted;
}

async function payDue(userId, dueId, { accountId, amountPaise } = {}) {
  const due = await Due.findOne({ _id: dueId, userId });
  if (!due) {
    throw new AppError('Due entry not found', 404, 'DUE_NOT_FOUND');
  }

  const payAccountId = accountId || due.accountId?.toString();
  if (!payAccountId) {
    throw new AppError('Please select a payment account', 400, 'ACCOUNT_REQUIRED');
  }

  const payAmount = amountPaise || due.amountPaise;
  const txResult = await recordDuePaymentTransaction(
    userId,
    due,
    payAccountId,
    payAmount,
    new Date()
  );

  due.lastPaidAt = new Date();
  if (due.frequency === 'one_time') {
    due.status = 'paid';
  } else {
    due.dueDate = advanceDateByInterval(due.dueDate, due);
    due.status = 'upcoming';
  }
  await due.save();

  return {
    due: formatDue(due),
    transaction: txResult.transaction,
  };
}

async function updateDue(userId, dueId, updates) {
  const due = await Due.findOne({ _id: dueId, userId });
  if (!due) {
    throw new AppError('Due entry not found', 404, 'DUE_NOT_FOUND');
  }
  const fields = [
    'title',
    'dueType',
    'category',
    'amountPaise',
    'dueDate',
    'frequency',
    'intervalCount',
    'intervalUnit',
    'autoLog',
    'accountId',
    'linkedLoanOrCardId',
    'notes',
  ];
  for (const f of fields) {
    if (updates[f] !== undefined) {
      due[f] = f === 'dueDate' ? new Date(updates[f]) : updates[f];
    }
  }
  await due.save();
  return formatDue(due);
}

async function deleteDue(userId, dueId) {
  const res = await Due.deleteOne({ _id: dueId, userId });
  if (res.deletedCount === 0) {
    throw new AppError('Due entry not found', 404, 'DUE_NOT_FOUND');
  }
  return { deleted: true };
}

module.exports = {
  createDue,
  listDues,
  payDue,
  updateDue,
  deleteDue,
  processAutoDues,
};
