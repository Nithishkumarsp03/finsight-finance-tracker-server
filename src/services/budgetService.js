const Budget = require('../models/Budget');
const Transaction = require('../models/Transaction');
const { AppError } = require('../utils/errors');

async function upsertBudget(userId, { category, month, limitPaise }) {
  const budget = await Budget.findOneAndUpdate(
    { userId, category: category.trim(), month },
    { $set: { limitPaise } },
    { upsert: true, new: true }
  );
  return {
    id: budget._id.toString(),
    category: budget.category,
    month: budget.month,
    limitPaise: budget.limitPaise,
  };
}

async function listBudgetsWithProgress(userId, month) {
  const targetMonth = month || new Date().toISOString().slice(0, 7);
  const [year, m] = targetMonth.split('-').map(Number);
  const start = new Date(year, m - 1, 1);
  const end = new Date(year, m, 0, 23, 59, 59, 999);

  const [budgets, expenses] = await Promise.all([
    Budget.find({ userId, month: targetMonth }).sort({ category: 1 }),
    Transaction.find({
      userId,
      type: 'expense',
      occurredAt: { $gte: start, $lte: end },
    }),
  ]);

  const spentByCategory = {};
  for (const tx of expenses) {
    spentByCategory[tx.category] = (spentByCategory[tx.category] || 0) + tx.amountPaise;
  }

  return budgets.map((b) => {
    const spentPaise = spentByCategory[b.category] || 0;
    const utilizationPercent =
      b.limitPaise > 0 ? Math.round((spentPaise / b.limitPaise) * 100) : 0;
    return {
      id: b._id.toString(),
      category: b.category,
      month: b.month,
      limitPaise: b.limitPaise,
      spentPaise,
      remainingPaise: Math.max(0, b.limitPaise - spentPaise),
      utilizationPercent,
      isExceeded: spentPaise > b.limitPaise,
    };
  });
}

async function deleteBudget(userId, budgetId) {
  const res = await Budget.deleteOne({ _id: budgetId, userId });
  if (res.deletedCount === 0) {
    throw new AppError('Budget not found', 404, 'BUDGET_NOT_FOUND');
  }
  return { deleted: true };
}

module.exports = {
  upsertBudget,
  listBudgetsWithProgress,
  deleteBudget,
};
