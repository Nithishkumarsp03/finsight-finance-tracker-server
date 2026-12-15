const express = require('express');
const Account = require('../models/Account');
const Transaction = require('../models/Transaction');
const Due = require('../models/Due');
const Budget = require('../models/Budget');
const Holding = require('../models/Holding');
const InvestmentTransaction = require('../models/InvestmentTransaction');
const PriceHistory = require('../models/PriceHistory');
const Alert = require('../models/Alert');
const Review = require('../models/Review');
const ImportBatch = require('../models/ImportBatch');
const SpendingPlan = require('../models/SpendingPlan');
const investmentService = require('../services/investmentService');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { toRupees } = require('../utils/money');

const router = express.Router();
router.use(requireAuth);

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

router.get(
  '/transactions.csv',
  asyncHandler(async (req, res) => {
    const txs = await Transaction.find({ userId: req.user.id })
      .populate('accountId', 'name type')
      .populate('toAccountId', 'name type')
      .sort({ occurredAt: -1 });

    const header = [
      'Date',
      'Type',
      'Category',
      'Merchant',
      'Amount_INR',
      'Account',
      'To_Account',
      'Payment_Method',
      'Source',
      'Description',
    ].join(',');

    const rows = txs.map((tx) =>
      [
        new Date(tx.occurredAt).toISOString().slice(0, 10),
        tx.type,
        tx.category,
        tx.merchant || '',
        toRupees(tx.amountPaise).toFixed(2),
        tx.accountId?.name || '',
        tx.toAccountId?.name || '',
        tx.paymentMethod || '',
        tx.source || '',
        tx.description || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    const csv = [header, ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="finsight-transactions.csv"');
    res.send(csv);
  })
);

router.get(
  '/portfolio.csv',
  asyncHandler(async (req, res) => {
    const holdings = await investmentService.listHoldings(req.user.id);
    const header = [
      'Symbol',
      'Name',
      'Asset_Type',
      'Exchange',
      'Quantity',
      'Avg_Cost_INR',
      'LTP_INR',
      'Invested_INR',
      'Market_Value_INR',
      'Unrealized_PL_INR',
      'Unrealized_PL_Pct',
      'Realized_PL_INR',
      'Dividends_INR',
    ].join(',');

    const rows = holdings.map((h) =>
      [
        h.symbol,
        h.name,
        h.assetType,
        h.exchange,
        h.quantity,
        toRupees(h.avgCostPaise).toFixed(2),
        toRupees(h.ltpPaise).toFixed(2),
        toRupees(h.totalCostPaise).toFixed(2),
        toRupees(h.marketValuePaise).toFixed(2),
        toRupees(h.unrealizedPnlPaise).toFixed(2),
        h.unrealizedPnlPercent,
        toRupees(h.realizedPnlPaise).toFixed(2),
        toRupees(h.totalDividendsPaise).toFixed(2),
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    const csv = [header, ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="finsight-portfolio.csv"');
    res.send(csv);
  })
);

router.get(
  '/backup.json',
  asyncHandler(async (req, res) => {
    const userId = req.user.id;
    const [accounts, transactions, dues, budgets, plans, holdings, investmentTrades] =
      await Promise.all([
        Account.find({ userId }),
        Transaction.find({ userId }).sort({ occurredAt: -1 }),
        Due.find({ userId }),
        Budget.find({ userId }),
        SpendingPlan.find({ userId }),
        Holding.find({ userId }),
        InvestmentTransaction.find({ userId }).sort({ tradedAt: -1 }),
      ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      accounts,
      transactions,
      dues,
      budgets,
      plans,
      holdings,
      investmentTrades,
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="finsight-backup.json"');
    res.send(JSON.stringify(payload, null, 2));
  })
);

router.post(
  '/reset',
  asyncHandler(async (req, res) => {
    const userId = req.user.id;
    await Promise.all([
      Transaction.deleteMany({ userId }),
      Due.deleteMany({ userId }),
      Budget.deleteMany({ userId }),
      Holding.deleteMany({ userId }),
      InvestmentTransaction.deleteMany({ userId }),
      PriceHistory.deleteMany({ userId }),
      Alert.deleteMany({ userId }),
      Review.deleteMany({ userId }),
      ImportBatch.deleteMany({ userId }),
      SpendingPlan.deleteMany({ userId }),
      Account.deleteMany({ userId }),
    ]);

    // Recreate clean default Cash Wallet
    await Account.create({
      userId,
      name: 'Cash Wallet',
      type: 'cash',
      institution: 'Cash in Hand',
      balancePaise: 0,
      notes: 'Default cash-in-hand wallet',
    });

    res.json({ success: true, data: { reset: true } });
  })
);

module.exports = router;
