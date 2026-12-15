const Transaction = require('../models/Transaction');
const User = require('../models/User');
const accountService = require('./accountService');
const investmentService = require('./investmentService');
const watchtowerService = require('./watchtowerService');
const dueService = require('./dueService');

function resolvePreviousRange(granularity, start) {
  if (granularity === 'day') {
    const prevStart = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() - 1,
      0,
      0,
      0,
      0
    );
    const prevEnd = new Date(
      prevStart.getFullYear(),
      prevStart.getMonth(),
      prevStart.getDate(),
      23,
      59,
      59,
      999
    );
    return { prevStart, prevEnd, previousLabel: 'Yesterday' };
  }

  const prevStart = new Date(start.getFullYear(), start.getMonth() - 1, 1, 0, 0, 0, 0);
  const prevEnd = new Date(start.getFullYear(), start.getMonth(), 0, 23, 59, 59, 999);
  const previousLabel = prevStart.toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
  return { prevStart, prevEnd, previousLabel };
}

function buildSavingsComparison(currentTxs, previousTxs, previousLabel = 'Last Month') {
  let currentExpensePaise = 0;
  let currentIncomePaise = 0;
  let prevExpensePaise = 0;
  let prevIncomePaise = 0;
  const curByCat = {};
  const prevByCat = {};

  for (const tx of currentTxs) {
    if (tx.type === 'expense') {
      currentExpensePaise += tx.amountPaise;
      curByCat[tx.category] = (curByCat[tx.category] || 0) + tx.amountPaise;
    } else if (tx.type === 'income') {
      currentIncomePaise += tx.amountPaise;
    }
  }

  for (const tx of previousTxs) {
    if (tx.type === 'expense') {
      prevExpensePaise += tx.amountPaise;
      prevByCat[tx.category] = (prevByCat[tx.category] || 0) + tx.amountPaise;
    } else if (tx.type === 'income') {
      prevIncomePaise += tx.amountPaise;
    }
  }

  const savedAmountPaise = prevExpensePaise - currentExpensePaise;
  const savedPercent =
    prevExpensePaise > 0
      ? Number(((Math.abs(savedAmountPaise) / prevExpensePaise) * 100).toFixed(1))
      : 0;

  let direction = 'no_baseline';
  if (prevExpensePaise > 0) {
    if (savedAmountPaise > 0) direction = 'saved';
    else if (savedAmountPaise < 0) direction = 'increased';
    else direction = 'equal';
  }

  const allCats = new Set([...Object.keys(curByCat), ...Object.keys(prevByCat)]);
  const categoryDiffs = [];
  for (const category of allCats) {
    const prevPaise = prevByCat[category] || 0;
    const currentPaise = curByCat[category] || 0;
    if (prevPaise <= 0) continue;
    const diffPaise = prevPaise - currentPaise;
    const percent = Number(((Math.abs(diffPaise) / prevPaise) * 100).toFixed(1));
    categoryDiffs.push({
      category,
      prevPaise,
      currentPaise,
      savedPaise: diffPaise,
      percent,
      direction: diffPaise > 0 ? 'saved' : diffPaise < 0 ? 'increased' : 'equal',
    });
  }

  const savedCategories = categoryDiffs
    .filter((c) => c.savedPaise > 0)
    .sort((a, b) => b.savedPaise - a.savedPaise)
    .slice(0, 3);

  const increasedCategories = categoryDiffs
    .filter((c) => c.savedPaise < 0)
    .sort((a, b) => a.savedPaise - b.savedPaise)
    .slice(0, 2);

  return {
    previousLabel,
    hasBaseline: prevExpensePaise > 0,
    prevExpensePaise,
    prevIncomePaise,
    currentExpensePaise,
    currentIncomePaise,
    savedAmountPaise,
    savedPercent,
    direction,
    savedCategories,
    increasedCategories,
  };
}

function resolvePeriodRange({ granularity = 'month', month, date } = {}) {
  const now = new Date();

  if (granularity === 'day') {
    const target = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00`) : now;
    const start = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 0, 0, 0, 0);
    const end = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 23, 59, 59, 999);
    const label = start.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return { granularity: 'day', start, end, label };
  }

  let year = now.getFullYear();
  let m = now.getMonth();
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [yStr, mStr] = month.split('-');
    year = Number(yStr);
    m = Number(mStr) - 1;
  }
  const start = new Date(year, m, 1, 0, 0, 0, 0);
  const end = new Date(year, m + 1, 0, 23, 59, 59, 999);
  const label = start.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  return { granularity: 'month', start, end, label };
}

async function getOverview(userId, query = {}) {
  const { granularity, start, end, label } = resolvePeriodRange(query);
  const { prevStart, prevEnd, previousLabel } = resolvePreviousRange(granularity, start);

  const [
    { accounts, summary: accountSummary },
    periodTxs,
    prevPeriodTxs,
    portfolio,
    watchtower,
    dues,
    recentTxs,
    userDoc,
  ] = await Promise.all([
    accountService.listAccounts(userId),
    Transaction.find({ userId, occurredAt: { $gte: start, $lte: end } }),
    Transaction.find({ userId, occurredAt: { $gte: prevStart, $lte: prevEnd } }),
    investmentService.getPortfolioSummary(userId),
    watchtowerService.getAlertSummary(userId),
    dueService.listDues(userId),
    Transaction.find({ userId, occurredAt: { $gte: start, $lte: end } })
      .populate('accountId', 'name type last4')
      .sort({ occurredAt: -1 })
      .limit(8),
    User.findById(userId).select('financePreferences'),
  ]);

  let monthlyIncomePaise = 0;
  let monthlyExpensePaise = 0;
  for (const tx of periodTxs) {
    if (tx.type === 'income') monthlyIncomePaise += tx.amountPaise;
    else if (tx.type === 'expense') monthlyExpensePaise += tx.amountPaise;
  }

  const savingsComparison = buildSavingsComparison(periodTxs, prevPeriodTxs, previousLabel);
  const savingsGoalPaise = userDoc?.financePreferences?.monthlySavingsGoalPaise ?? 2000000;
  const monthlySavingsPaise = monthlyIncomePaise - monthlyExpensePaise;
  const goalProgressPercent =
    savingsGoalPaise > 0 ? Math.max(0, Math.round((monthlySavingsPaise / savingsGoalPaise) * 100)) : 0;

  let safeSpendCeilingPaise = 0;
  let safeDailyAllowancePaise = 0;
  if (granularity === 'month' && monthlyIncomePaise > savingsGoalPaise) {
    safeSpendCeilingPaise = monthlyIncomePaise - savingsGoalPaise;
    const now = new Date();
    const isCurrentMonth =
      now.getFullYear() === start.getFullYear() && now.getMonth() === start.getMonth();
    const daysLeft = isCurrentMonth ? Math.max(1, end.getDate() - now.getDate() + 1) : end.getDate();
    safeDailyAllowancePaise = Math.max(
      0,
      Math.round((safeSpendCeilingPaise - monthlyExpensePaise) / daysLeft)
    );
  }

  const totalAssetsPaise =
    accountSummary.cashBalancePaise +
    accountSummary.bankBalancePaise +
    portfolio.currentValuePaise;
  const totalLiabilitiesPaise =
    accountSummary.creditCardDebtPaise + accountSummary.loanDuePaise;
  const netWorthPaise = totalAssetsPaise - totalLiabilitiesPaise;

  const upcomingDues = dues.filter((d) => d.status !== 'paid').slice(0, 5);

  return {
    period: { granularity, label, start, end },
    netWorthPaise,
    totalAssetsPaise,
    totalLiabilitiesPaise,
    accountsSummary: accountSummary,
    accountsCount: accounts.length,
    accounts: accounts.slice(0, 6),
    monthlyIncomePaise,
    monthlyExpensePaise,
    monthlySavingsPaise,
    savingsGoalPaise,
    goalProgressPercent,
    safeSpendCeilingPaise,
    safeDailyAllowancePaise,
    savingsComparison,
    investmentSummary: {
      holdingsCount: portfolio.holdingsCount,
      totalInvestedPaise: portfolio.totalInvestedPaise,
      currentValuePaise: portfolio.currentValuePaise,
      unrealizedPnlPaise: portfolio.unrealizedPnlPaise,
      realizedPnlPaise: portfolio.realizedPnlPaise,
      totalReturnPercent: portfolio.totalReturnPercent,
    },
    watchtowerSummary: watchtower,
    upcomingDues,
    recentTransactions: recentTxs.map((tx) => ({
      id: tx._id.toString(),
      type: tx.type,
      category: tx.category,
      amountPaise: tx.amountPaise,
      merchant: tx.merchant,
      source: tx.source,
      occurredAt: tx.occurredAt,
      watchtowerStatus: tx.watchtowerStatus,
      accountName: tx.accountId?.name || '',
    })),
  };
}

async function getCashFlow(userId, { granularity = 'month', months = 6, month, date } = {}) {
  if (granularity === 'day') {
    // Show every day in the selected month (or month of selected date)
    const refDate =
      date && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? new Date(`${date}T00:00:00`)
        : month && /^\d{4}-\d{2}$/.test(month)
        ? new Date(`${month}-01T00:00:00`)
        : new Date();

    const year = refDate.getFullYear();
    const m = refDate.getMonth();
    const start = new Date(year, m, 1, 0, 0, 0, 0);
    const end = new Date(year, m + 1, 0, 23, 59, 59, 999);
    const totalDays = end.getDate();

    const txs = await Transaction.find({
      userId,
      occurredAt: { $gte: start, $lte: end },
      type: { $in: ['income', 'expense'] },
    });

    const buckets = [];
    const map = {};
    for (let day = 1; day <= totalDays; day += 1) {
      const d = new Date(year, m, day);
      const key = `${year}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      const entry = {
        date: key,
        label,
        incomePaise: 0,
        expensePaise: 0,
        netPaise: 0,
        txCount: 0,
        byCategory: {},
      };
      buckets.push(entry);
      map[key] = entry;
    }

    for (const tx of txs) {
      const d = new Date(tx.occurredAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      if (!map[key]) continue;
      map[key].txCount += 1;
      if (tx.type === 'income') {
        map[key].incomePaise += tx.amountPaise;
      } else if (tx.type === 'expense') {
        map[key].expensePaise += tx.amountPaise;
        map[key].byCategory[tx.category] =
          (map[key].byCategory[tx.category] || 0) + tx.amountPaise;
      }
    }

    for (const b of buckets) {
      b.netPaise = b.incomePaise - b.expensePaise;
      b.topCategories = Object.entries(b.byCategory)
        .map(([category, amountPaise]) => ({ category, amountPaise }))
        .sort((a, b) => b.amountPaise - a.amountPaise)
        .slice(0, 3);
      delete b.byCategory;
    }
    return buckets;
  }

  // Month-wise buckets anchored at selected month (or current month)
  const anchor =
    month && /^\d{4}-\d{2}$/.test(month) ? new Date(`${month}-01T00:00:00`) : new Date();
  const count = Math.min(24, Math.max(3, Number(months) || 6));
  const start = new Date(anchor.getFullYear(), anchor.getMonth() - (count - 1), 1);
  const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 23, 59, 59, 999);

  const txs = await Transaction.find({
    userId,
    occurredAt: { $gte: start, $lte: end },
    type: { $in: ['income', 'expense'] },
  });

  const buckets = [];
  const map = {};
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleString('en-US', { month: 'short', year: '2-digit' });
    const entry = { month: key, label, incomePaise: 0, expensePaise: 0, netPaise: 0 };
    buckets.push(entry);
    map[key] = entry;
  }

  for (const tx of txs) {
    const d = new Date(tx.occurredAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!map[key]) continue;
    if (tx.type === 'income') map[key].incomePaise += tx.amountPaise;
    else if (tx.type === 'expense') map[key].expensePaise += tx.amountPaise;
  }

  for (const b of buckets) {
    b.netPaise = b.incomePaise - b.expensePaise;
  }

  return buckets;
}

async function getExpenseBreakdown(userId, query = {}) {
  const { start, end, label, granularity } = resolvePeriodRange(query);

  const txs = await Transaction.find({
    userId,
    type: 'expense',
    occurredAt: { $gte: start, $lte: end },
  });

  const totals = {};
  let grandTotalPaise = 0;
  for (const tx of txs) {
    totals[tx.category] = (totals[tx.category] || 0) + tx.amountPaise;
    grandTotalPaise += tx.amountPaise;
  }

  const breakdown = Object.entries(totals)
    .map(([category, amountPaise]) => ({
      category,
      amountPaise,
      percentage:
        grandTotalPaise > 0 ? Number(((amountPaise / grandTotalPaise) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.amountPaise - a.amountPaise);

  return { granularity, label, grandTotalPaise, breakdown };
}

module.exports = {
  getOverview,
  getCashFlow,
  getExpenseBreakdown,
  buildSavingsComparison,
};
