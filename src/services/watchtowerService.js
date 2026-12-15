const Alert = require('../models/Alert');
const Review = require('../models/Review');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const { AppError } = require('../utils/errors');
const { formatINR } = require('../utils/money');

/**
 * Evaluates a newly created transaction against Watchtower's 5 explainable rules:
 * 1. High Amount
 * 2. Possible Duplicate
 * 3. Unknown Merchant
 * 4. High Frequency
 * 5. Recurring Payment Anomaly
 */
async function evaluateTransaction(userId, tx) {
  if (tx.type === 'income') {
    return [];
  }

  const user = await User.findById(userId);
  const cfg = user?.watchtowerConfig || {
    highAmountThresholdPaise: 1000000, // Rs. 10,000
    highFrequencyWindowMinutes: 60,
    highFrequencyMaxCount: 5,
    recurringVariancePercent: 25,
  };

  const alertsToCreate = [];
  const txTime = new Date(tx.occurredAt || Date.now());
  const merchantName = (tx.merchant || '').trim();
  const isRoutineTransferOrHousing =
    tx.type === 'transfer' ||
    ['Rent', 'Loan EMI / Due', 'Credit Card Payment', 'Cash Withdrawal'].includes(tx.category);

  // 1. High Amount (skip expected Rent / EMI / own-account transfers unless anomalous)
  if (!isRoutineTransferOrHousing && tx.amountPaise >= cfg.highAmountThresholdPaise) {
    alertsToCreate.push({
      rule: 'high_amount',
      severity: tx.amountPaise >= cfg.highAmountThresholdPaise * 3 ? 'high' : 'medium',
      explanation: `${formatINR(tx.amountPaise)}${merchantName ? ` at ${merchantName}` : ''} is above your ${formatINR(cfg.highAmountThresholdPaise)} alert limit.`,
    });
  }

  // 2. Possible Duplicate (same user, amount, merchant within 24 hours, excluding itself)
  const dayStart = new Date(txTime.getTime() - 24 * 60 * 60 * 1000);
  const dayEnd = new Date(txTime.getTime() + 24 * 60 * 60 * 1000);
  const dupQuery = {
    userId,
    _id: { $ne: tx._id },
    amountPaise: tx.amountPaise,
    type: tx.type,
    occurredAt: { $gte: dayStart, $lte: dayEnd },
  };
  if (merchantName) {
    dupQuery.merchant = new RegExp(`^${escapeRegex(merchantName)}$`, 'i');
  }
  const possibleDup = await Transaction.findOne(dupQuery);
  if (possibleDup) {
    alertsToCreate.push({
      rule: 'possible_duplicate',
      severity: 'high',
      explanation: `Charged twice: ${formatINR(tx.amountPaise)}${merchantName ? ` at ${merchantName}` : ''} within 24 hours.`,
    });
  }

  // 3. Unknown Merchant (only flag unfamiliar merchants for significant expenses >= 25% of high-amount threshold)
  const unknownMerchantMinPaise = Math.max(100000, Math.round(cfg.highAmountThresholdPaise * 0.25));
  if (
    tx.type === 'expense' &&
    !isRoutineTransferOrHousing &&
    merchantName &&
    tx.amountPaise >= unknownMerchantMinPaise
  ) {
    const totalPrior = await Transaction.countDocuments({ userId, _id: { $ne: tx._id } });
    if (totalPrior >= 3) {
      const priorMerchant = await Transaction.findOne({
        userId,
        _id: { $ne: tx._id },
        merchant: new RegExp(`^${escapeRegex(merchantName)}$`, 'i'),
      });
      if (!priorMerchant) {
        alertsToCreate.push({
          rule: 'unknown_merchant',
          severity: 'medium',
          explanation: `First payment of ${formatINR(tx.amountPaise)} to "${merchantName}".`,
        });
      }
    }
  }

  // 4. High Frequency (rapid burst of expenses >= Rs. 100 within short window)
  if (tx.type === 'expense' && tx.amountPaise >= 10000) {
    const windowStart = new Date(txTime.getTime() - cfg.highFrequencyWindowMinutes * 60 * 1000);
    const recentCount = await Transaction.countDocuments({
      userId,
      _id: { $ne: tx._id },
      type: 'expense',
      amountPaise: { $gte: 10000 },
      occurredAt: { $gte: windowStart, $lte: txTime },
    });
    if (recentCount + 1 >= cfg.highFrequencyMaxCount) {
      alertsToCreate.push({
        rule: 'high_frequency',
        severity: 'medium',
        explanation: `${recentCount + 1} charges in ${cfg.highFrequencyWindowMinutes} mins.`,
      });
    }
  }

  // 5. Recurring Payment Anomaly (meaningful >= Rs. 500 & % deviation from historical merchant average)
  if (tx.type === 'expense' && merchantName) {
    const historicalSameMerchant = await Transaction.find({
      userId,
      _id: { $ne: tx._id },
      type: 'expense',
      merchant: new RegExp(`^${escapeRegex(merchantName)}$`, 'i'),
    })
      .sort({ occurredAt: -1 })
      .limit(10);

    if (historicalSameMerchant.length >= 2) {
      const avgPaise =
        historicalSameMerchant.reduce((sum, item) => sum + item.amountPaise, 0) /
        historicalSameMerchant.length;
      const diffPaise = Math.abs(tx.amountPaise - avgPaise);
      const varianceRatio = diffPaise / Math.max(1, avgPaise);
      if (diffPaise >= 50000 && varianceRatio * 100 >= cfg.recurringVariancePercent) {
        alertsToCreate.push({
          rule: 'recurring_anomaly',
          severity: 'medium',
          explanation: `${merchantName} billed ${formatINR(tx.amountPaise)} (usual avg: ${formatINR(Math.round(avgPaise))}).`,
        });
      }
    }
  }

  if (alertsToCreate.length === 0) {
    return [];
  }

  const created = await Alert.insertMany(
    alertsToCreate.map((a) => ({
      userId,
      transactionId: tx._id,
      ...a,
    }))
  );

  await Transaction.updateOne(
    { _id: tx._id },
    { $set: { watchtowerStatus: 'pending_review' } }
  );

  return created;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function listAlerts(userId, { status, severity, rule } = {}) {
  const filter = { userId };
  if (status) filter.reviewStatus = status;
  if (severity) filter.severity = severity;
  if (rule) filter.rule = rule;

  const alerts = await Alert.find(filter)
    .populate({
      path: 'transactionId',
      populate: { path: 'accountId', select: 'name type last4' },
    })
    .sort({ createdAt: -1 });

  return alerts.map(formatAlert);
}

async function getAlertById(userId, alertId) {
  const alert = await Alert.findOne({ _id: alertId, userId }).populate({
    path: 'transactionId',
    populate: { path: 'accountId', select: 'name type last4' },
  });
  if (!alert) {
    throw new AppError('Alert not found', 404, 'ALERT_NOT_FOUND');
  }
  const reviews = await Review.find({ alertId: alert._id, userId }).sort({ reviewedAt: -1 });
  return { ...formatAlert(alert), reviews };
}

async function reviewAlert(userId, alertId, { decision, notes = '' }) {
  const alert = await Alert.findOne({ _id: alertId, userId });
  if (!alert) {
    throw new AppError('Alert not found', 404, 'ALERT_NOT_FOUND');
  }

  alert.reviewStatus = decision;
  alert.decision = decision;
  alert.reviewedAt = new Date();
  await alert.save();

  const review = await Review.create({
    userId,
    alertId: alert._id,
    transactionId: alert.transactionId,
    decision,
    notes,
  });

  // Update transaction watchtowerStatus based on remaining pending alerts for this tx
  const remainingPending = await Alert.countDocuments({
    userId,
    transactionId: alert.transactionId,
    reviewStatus: 'pending',
  });
  const anyFlagged = await Alert.countDocuments({
    userId,
    transactionId: alert.transactionId,
    reviewStatus: 'flagged',
  });

  let nextStatus = 'confirmed';
  if (anyFlagged > 0) nextStatus = 'flagged';
  else if (remainingPending > 0) nextStatus = 'pending_review';

  await Transaction.updateOne(
    { _id: alert.transactionId, userId },
    { $set: { watchtowerStatus: nextStatus } }
  );

  const populated = await getAlertById(userId, alert._id);
  return { alert: populated, review };
}

async function getAlertSummary(userId) {
  const [pending, confirmed, flagged, highSeverityPending, recentReviews] = await Promise.all([
    Alert.countDocuments({ userId, reviewStatus: 'pending' }),
    Alert.countDocuments({ userId, reviewStatus: 'confirmed' }),
    Alert.countDocuments({ userId, reviewStatus: 'flagged' }),
    Alert.countDocuments({ userId, reviewStatus: 'pending', severity: 'high' }),
    Review.find({ userId }).sort({ reviewedAt: -1 }).limit(10),
  ]);

  return {
    pending,
    confirmed,
    flagged,
    total: pending + confirmed + flagged,
    highSeverityPending,
    recentReviews,
  };
}

function formatAlert(a) {
  const doc = a.toObject ? a.toObject() : a;
  const tx = doc.transactionId && typeof doc.transactionId === 'object' ? doc.transactionId : null;
  return {
    id: doc._id.toString(),
    rule: doc.rule,
    severity: doc.severity,
    explanation: doc.explanation,
    reviewStatus: doc.reviewStatus,
    decision: doc.decision,
    reviewedAt: doc.reviewedAt,
    createdAt: doc.createdAt,
    transaction: tx
      ? {
          id: tx._id.toString(),
          type: tx.type,
          category: tx.category,
          amountPaise: tx.amountPaise,
          merchant: tx.merchant,
          description: tx.description,
          source: tx.source,
          occurredAt: tx.occurredAt,
          watchtowerStatus: tx.watchtowerStatus,
          account: tx.accountId
            ? {
                id: tx.accountId._id?.toString() || tx.accountId.toString(),
                name: tx.accountId.name,
                type: tx.accountId.type,
                last4: tx.accountId.last4,
              }
            : null,
        }
      : null,
  };
}

module.exports = {
  evaluateTransaction,
  listAlerts,
  getAlertById,
  reviewAlert,
  getAlertSummary,
};
