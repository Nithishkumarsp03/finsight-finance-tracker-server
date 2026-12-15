const Account = require('../models/Account');
const Transaction = require('../models/Transaction');
const Due = require('../models/Due');
const Budget = require('../models/Budget');
const Holding = require('../models/Holding');
const SpendingPlan = require('../models/SpendingPlan');
const transactionService = require('../services/transactionService');
const investmentService = require('../services/investmentService');
const planService = require('../services/planService');
const { connectDB, disconnectDB } = require('../config/db');
const authService = require('../services/authService');
const User = require('../models/User');

// Full 12-month cycle from March 2026 through February 2027
const MONTHLY_SEED_SCHEDULE = [
  {
    month: '2026-03',
    salaryPaise: 8200000,
    foodPaise: 420000,
    transportPaise: 260000,
    utilitiesPaise: 175000,
    extra: { category: 'Shopping', merchant: 'Spring Apparel', paise: 480000, day: 18 },
  },
  {
    month: '2026-04',
    salaryPaise: 8200000,
    foodPaise: 380000,
    transportPaise: 230000,
    utilitiesPaise: 190000,
    extra: { category: 'Healthcare', merchant: 'Dental & Pharmacy', paise: 290000, day: 14 },
  },
  {
    month: '2026-05',
    salaryPaise: 8500000,
    bonus: { merchant: 'UI Consulting Freelance', paise: 1500000, day: 21 },
    foodPaise: 460000,
    transportPaise: 320000,
    utilitiesPaise: 210000,
    extra: { category: 'Travel', merchant: 'Hill Station Getaway', paise: 940000, day: 16 },
  },
  {
    month: '2026-06',
    salaryPaise: 8500000,
    foodPaise: 350000,
    transportPaise: 210000,
    utilitiesPaise: 185000,
    extra: { category: 'Education', merchant: 'Online Certification', paise: 390000, day: 11 },
  },
  {
    month: '2026-07',
    salaryPaise: 8500000,
    foodPaise: 390000,
    transportPaise: 240000,
    utilitiesPaise: 195000,
    extra: { category: 'Entertainment', merchant: 'Weekend Outing & Dining', paise: 310000, day: 19 },
  },
  {
    month: '2026-08',
    salaryPaise: 8500000,
    bonus: { merchant: 'Tax Refund Credit', paise: 820000, day: 24 },
    foodPaise: 410000,
    transportPaise: 250000,
    utilitiesPaise: 170000,
    extra: { category: 'Shopping', merchant: 'Home Essentials', paise: 520000, day: 15 },
  },
  {
    month: '2026-09',
    salaryPaise: 8500000,
    foodPaise: 330000,
    transportPaise: 195000,
    utilitiesPaise: 165000,
    extra: { category: 'Healthcare', merchant: 'Wellness Checkup', paise: 220000, day: 12 },
  },
  {
    month: '2026-10',
    salaryPaise: 8500000,
    foodPaise: 540000,
    transportPaise: 310000,
    utilitiesPaise: 215000,
    extra: { category: 'Shopping', merchant: 'Festive Gifting & Home', paise: 1480000, day: 22 },
  },
  {
    month: '2026-11',
    salaryPaise: 8500000,
    bonus: { merchant: 'Performance Bonus', paise: 1200000, day: 25 },
    foodPaise: 440000,
    transportPaise: 270000,
    utilitiesPaise: 168000,
    extra: { category: 'Shopping', merchant: 'Wardrobe Refresh', paise: 720000, day: 17 },
  },
  {
    month: '2026-12',
    salaryPaise: 8500000,
    foodPaise: 360000,
    transportPaise: 185000,
    utilitiesPaise: 149900,
    extra: { category: 'Shopping', merchant: 'Croma Electronics', paise: 620000, day: 10 },
  },
  {
    month: '2027-01',
    salaryPaise: 8800000,
    foodPaise: 410000,
    transportPaise: 245000,
    utilitiesPaise: 180000,
    extra: { category: 'Travel', merchant: 'New Year Family Visit', paise: 590000, day: 8 },
  },
  {
    month: '2027-02',
    salaryPaise: 8800000,
    foodPaise: 340000,
    transportPaise: 190000,
    utilitiesPaise: 162000,
    extra: { category: 'Other', merchant: 'Annual Club Renewal', paise: 280000, day: 14 },
  },
];

function makeIsoOnMonthDay(monthStr, day) {
  const [y, m] = monthStr.split('-').map(Number);
  return new Date(y, m - 1, day, 12, 0, 0).toISOString();
}

async function seedDemoForUser(userId) {
  const existingAccounts = await Account.find({ userId });

  let cashAcc = existingAccounts.find((a) => a.type === 'cash');
  if (!cashAcc) {
    cashAcc = await Account.create({
      userId,
      name: 'Cash Wallet',
      type: 'cash',
      institution: 'Cash in Hand',
      balancePaise: 850000,
    });
  } else if (cashAcc.balancePaise === 0) {
    cashAcc.balancePaise = 850000;
    await cashAcc.save();
  }

  let bankAcc = existingAccounts.find((a) => a.type === 'bank');
  if (!bankAcc) {
    bankAcc = await Account.create({
      userId,
      name: 'HDFC Salary Account',
      type: 'bank',
      institution: 'HDFC Bank',
      last4: '4321',
      balancePaise: 14500000,
    });
  }

  let creditCard = existingAccounts.find((a) => a.type === 'credit_card');
  if (!creditCard) {
    creditCard = await Account.create({
      userId,
      name: 'ICICI Amazon Pay Card',
      type: 'credit_card',
      institution: 'ICICI Bank',
      last4: '8821',
      cardNetwork: 'VISA',
      cardTheme: 'obsidian',
      balancePaise: 1240000,
      creditLimitPaise: 15000000,
      dueDay: 18,
      minimumDuePaise: 150000,
    });
  }

  let debitCard = existingAccounts.find((a) => a.type === 'debit_card');
  if (!debitCard) {
    debitCard = await Account.create({
      userId,
      name: 'SBI Everyday Debit Card',
      type: 'debit_card',
      institution: 'State Bank of India',
      last4: '1092',
      cardNetwork: 'RuPay',
      cardTheme: 'midnight',
      balancePaise: 3200000,
      linkedBankAccountId: bankAcc._id,
    });
  }

  let loanAcc = existingAccounts.find((a) => a.type === 'loan');
  if (!loanAcc) {
    loanAcc = await Account.create({
      userId,
      name: 'Education / Bike Loan',
      type: 'loan',
      institution: 'Bajaj Finserv',
      last4: '7701',
      balancePaise: 18500000,
      dueDay: 5,
      minimumDuePaise: 650000,
      interestRate: 9.5,
    });
  }

  // Seed each empty month from March 2026 through February 2027
  for (const cfg of MONTHLY_SEED_SCHEDULE) {
    const [y, m] = cfg.month.split('-').map(Number);
    const monthStart = new Date(y, m - 1, 1, 0, 0, 0, 0);
    const monthEnd = new Date(y, m, 0, 23, 59, 59, 999);

    const existingInMonth = await Transaction.countDocuments({
      userId,
      occurredAt: { $gte: monthStart, $lte: monthEnd },
    });

    if (existingInMonth === 0) {
      const monthTxs = [
        {
          accountId: bankAcc._id.toString(),
          type: 'income',
          category: 'Salary',
          amountPaise: cfg.salaryPaise,
          merchant: 'Frigga Tech Payroll',
          description: `Monthly salary (${cfg.month})`,
          paymentMethod: 'netbanking',
          occurredAt: makeIsoOnMonthDay(cfg.month, 1),
        },
        {
          accountId: bankAcc._id.toString(),
          type: 'expense',
          category: 'Rent',
          amountPaise: 1850000,
          merchant: 'Greenview Apartments',
          description: 'Monthly house rent',
          paymentMethod: 'upi',
          occurredAt: makeIsoOnMonthDay(cfg.month, 5),
          isRecurring: true,
        },
        {
          accountId: debitCard._id.toString(),
          type: 'expense',
          category: 'Transport',
          amountPaise: cfg.transportPaise,
          merchant: 'Metro & Fuel Commute',
          description: 'Monthly commute and fuel',
          paymentMethod: 'debit_card',
          occurredAt: makeIsoOnMonthDay(cfg.month, 7),
        },
        {
          accountId: cashAcc._id.toString(),
          type: 'expense',
          category: 'Food & Dining',
          amountPaise: Math.round(cfg.foodPaise * 0.4),
          merchant: 'Fresh Produce & Cafe',
          description: 'Cash groceries and meals',
          paymentMethod: 'cash',
          occurredAt: makeIsoOnMonthDay(cfg.month, 9),
        },
        {
          accountId: bankAcc._id.toString(),
          type: 'expense',
          category: 'Food & Dining',
          amountPaise: Math.round(cfg.foodPaise * 0.6),
          merchant: 'Supermarket & Dining',
          description: 'Monthly food and dining',
          paymentMethod: 'upi',
          occurredAt: makeIsoOnMonthDay(cfg.month, 21),
        },
        {
          accountId: bankAcc._id.toString(),
          type: 'expense',
          category: 'Utilities',
          amountPaise: cfg.utilitiesPaise,
          merchant: 'Fiber, Power & Mobile',
          description: 'Monthly utility bills',
          paymentMethod: 'upi',
          occurredAt: makeIsoOnMonthDay(cfg.month, 13),
        },
        {
          accountId: creditCard._id.toString(),
          type: 'expense',
          category: cfg.extra.category,
          amountPaise: cfg.extra.paise,
          merchant: cfg.extra.merchant,
          description: `${cfg.month} card spend`,
          paymentMethod: 'credit_card',
          occurredAt: makeIsoOnMonthDay(cfg.month, cfg.extra.day),
        },
      ];

      if (cfg.bonus) {
        monthTxs.push({
          accountId: bankAcc._id.toString(),
          type: 'income',
          category: 'Freelance / Business',
          amountPaise: cfg.bonus.paise,
          merchant: cfg.bonus.merchant,
          description: 'Additional income credit',
          paymentMethod: 'netbanking',
          occurredAt: makeIsoOnMonthDay(cfg.month, cfg.bonus.day),
        });
      }

      for (const tx of monthTxs) {
        await transactionService.createTransaction(userId, tx, { skipWatchtower: true });
      }
    }

    const budgetCount = await Budget.countDocuments({ userId, month: cfg.month });
    if (budgetCount === 0) {
      await Budget.insertMany([
        { userId, category: 'Food & Dining', month: cfg.month, limitPaise: 600000 },
        { userId, category: 'Transport', month: cfg.month, limitPaise: 350000 },
        { userId, category: 'Shopping', month: cfg.month, limitPaise: 1000000 },
        { userId, category: 'Rent', month: cfg.month, limitPaise: 2000000 },
      ]);
    }
  }

  const dueCount = await Due.countDocuments({ userId });
  if (dueCount === 0) {
    await Due.insertMany([
      {
        userId,
        title: 'Monthly House Rent',
        dueType: 'rent',
        category: 'Rent',
        amountPaise: 1850000,
        dueDate: new Date('2027-01-05T12:00:00Z'),
        frequency: 'monthly',
        autoLog: true,
        accountId: bankAcc._id,
      },
      {
        userId,
        title: 'Loan EMI - Bajaj Finserv',
        dueType: 'loan_emi',
        category: 'Loan EMI / Due',
        amountPaise: 650000,
        dueDate: new Date('2027-01-05T12:00:00Z'),
        frequency: 'monthly',
        accountId: bankAcc._id,
        linkedLoanOrCardId: loanAcc._id,
      },
      {
        userId,
        title: 'ICICI Credit Card Statement Due',
        dueType: 'credit_card_bill',
        category: 'Credit Card Payment',
        amountPaise: 1240000,
        dueDate: new Date('2026-12-18T12:00:00Z'),
        frequency: 'monthly',
        accountId: bankAcc._id,
        linkedLoanOrCardId: creditCard._id,
      },
      {
        userId,
        title: 'Quarterly Broadband & Maintenance',
        dueType: 'utility',
        category: 'Utilities',
        amountPaise: 420000,
        dueDate: new Date('2027-01-15T12:00:00Z'),
        frequency: 'quarterly',
        intervalCount: 3,
        intervalUnit: 'months',
        autoLog: true,
        accountId: bankAcc._id,
      },
    ]);
  }

  const holdingCount = await Holding.countDocuments({ userId });
  if (holdingCount === 0) {
    await investmentService.addHolding(userId, {
      assetType: 'stock',
      symbol: 'TCS',
      name: 'Tata Consultancy Services Ltd',
      exchange: 'NSE',
      quantity: 12,
      buyPricePaise: 382000,
      ltpPaise: 418500,
      priceSource: 'sample',
    });
    await investmentService.addHolding(userId, {
      assetType: 'stock',
      symbol: 'HDFCBANK',
      name: 'HDFC Bank Ltd',
      exchange: 'NSE',
      quantity: 25,
      buyPricePaise: 158000,
      ltpPaise: 174500,
      priceSource: 'sample',
    });
    await investmentService.addHolding(userId, {
      assetType: 'etf',
      symbol: 'NIFTYBEES',
      name: 'Nippon India Nifty 50 BeES ETF',
      exchange: 'NSE',
      quantity: 100,
      buyPricePaise: 24500,
      ltpPaise: 27200,
      priceSource: 'sample',
    });
    await investmentService.addHolding(userId, {
      assetType: 'mutual_fund',
      symbol: 'PPFAS-FLEXI',
      name: 'Parag Parikh Flexi Cap Direct Growth',
      exchange: 'AMFI',
      quantity: 450,
      buyPricePaise: 7200,
      ltpPaise: 8450,
      priceSource: 'sample',
    });
  }

  const planCount = await SpendingPlan.countDocuments({ userId });
  if (planCount === 0) {
    const summerPlan = await planService.createPlan(userId, {
      title: 'May Hill Station Trip',
      purpose: 'travel',
      status: 'completed',
      startDate: '2026-05-14',
      endDate: '2026-05-18',
      totalBudgetPaise: 1800000,
      cashReservePaise: 400000,
      allocations: [
        { label: 'Stay & Cab', category: 'Travel', plannedPaise: 1000000 },
        { label: 'Food & Local', category: 'Food & Dining', plannedPaise: 500000 },
      ],
      notes: 'Completed May 2026 family vacation',
    });

    const travelPlan = await planService.createPlan(userId, {
      title: 'Weekend Coastal Trip',
      purpose: 'travel',
      status: 'active',
      startDate: '2026-12-11',
      endDate: '2026-12-19',
      totalBudgetPaise: 2500000,
      cashReservePaise: 500000,
      allocations: [
        { label: 'Stay & Booking', category: 'Travel', plannedPaise: 1000000 },
        { label: 'Transport & Fuel', category: 'Transport', plannedPaise: 600000 },
        { label: 'Food & Local', category: 'Food & Dining', plannedPaise: 600000 },
      ],
      notes: 'Hotel, fuel, tolls, and cash pocket money',
    });

    const homePlan = await planService.createPlan(userId, {
      title: 'Home Workspace Setup',
      purpose: 'home',
      status: 'active',
      startDate: '2026-12-05',
      endDate: '2026-12-28',
      totalBudgetPaise: 2200000,
      cashReservePaise: 200000,
      allocations: [
        { label: 'Desk & Seating', category: 'Shopping', plannedPaise: 1200000 },
        { label: 'Lighting & Cables', category: 'Utilities', plannedPaise: 800000 },
      ],
      notes: 'Chair, desk lamp, and surge accessories',
    });

    await planService.createPlan(userId, {
      title: 'Annual Health Checkup',
      purpose: 'medical',
      status: 'upcoming',
      startDate: '2027-01-10',
      endDate: '2027-01-16',
      totalBudgetPaise: 1200000,
      cashReservePaise: 150000,
      allocations: [
        { label: 'Lab Screening', category: 'Healthcare', plannedPaise: 650000 },
        { label: 'Consultations', category: 'Healthcare', plannedPaise: 300000 },
        { label: 'Pharmacy', category: 'Healthcare', plannedPaise: 250000 },
      ],
      notes: 'Planned Jan 2027 checkup & dental visit',
    });

    await planService.createPlan(userId, {
      title: 'February Family Celebration',
      purpose: 'occasion',
      status: 'upcoming',
      startDate: '2027-02-12',
      endDate: '2027-02-16',
      totalBudgetPaise: 3500000,
      cashReservePaise: 800000,
      allocations: [
        { label: 'Venue & Catering', category: 'Food & Dining', plannedPaise: 2000000 },
        { label: 'Gifts & Clothing', category: 'Shopping', plannedPaise: 1000000 },
        { label: 'Travel Guests', category: 'Transport', plannedPaise: 500000 },
      ],
      notes: 'Planned Feb 2027 occasion budget',
    });

    const planTxs = [
      {
        accountId: creditCard._id.toString(),
        type: 'expense',
        category: 'Travel',
        amountPaise: 940000,
        merchant: 'Valley View Cottages',
        description: 'May trip accommodation',
        paymentMethod: 'credit_card',
        planId: summerPlan.id,
        planItemLabel: 'Stay & Cab',
        occurredAt: '2026-05-15T12:00:00Z',
      },
      {
        accountId: cashAcc._id.toString(),
        type: 'expense',
        category: 'Food & Dining',
        amountPaise: 320000,
        merchant: 'Local Estate Kitchen',
        description: 'Cash dining during trip',
        paymentMethod: 'cash',
        planId: summerPlan.id,
        planItemLabel: 'Food & Local',
        occurredAt: '2026-05-16T12:00:00Z',
      },
      {
        accountId: creditCard._id.toString(),
        type: 'expense',
        category: 'Travel',
        amountPaise: 850000,
        merchant: 'Seaview Resort',
        description: '2-night stay booking',
        paymentMethod: 'credit_card',
        planId: travelPlan.id,
        planItemLabel: 'Stay & Booking',
        occurredAt: '2026-12-12T12:00:00Z',
      },
      {
        accountId: debitCard._id.toString(),
        type: 'expense',
        category: 'Transport',
        amountPaise: 210000,
        merchant: 'Highway Fuel & Toll',
        description: 'Fuel top-up and FASTag',
        paymentMethod: 'debit_card',
        planId: travelPlan.id,
        planItemLabel: 'Transport & Fuel',
        occurredAt: '2026-12-13T12:00:00Z',
      },
      {
        accountId: cashAcc._id.toString(),
        type: 'expense',
        category: 'Food & Dining',
        amountPaise: 125000,
        merchant: 'Coastal Cafe',
        description: 'Cash lunch and snacks',
        paymentMethod: 'cash',
        planId: travelPlan.id,
        planItemLabel: 'Food & Local',
        occurredAt: '2026-12-14T12:00:00Z',
      },
      {
        accountId: debitCard._id.toString(),
        type: 'expense',
        category: 'Shopping',
        amountPaise: 980000,
        merchant: 'Featherlite Furniture',
        description: 'Ergonomic study chair',
        paymentMethod: 'debit_card',
        planId: homePlan.id,
        planItemLabel: 'Desk & Seating',
        occurredAt: '2026-12-09T12:00:00Z',
      },
      {
        accountId: cashAcc._id.toString(),
        type: 'expense',
        category: 'Utilities',
        amountPaise: 145000,
        merchant: 'Local Electricals',
        description: 'Extension board & desk lamp in cash',
        paymentMethod: 'cash',
        planId: homePlan.id,
        planItemLabel: 'Lighting & Cables',
        occurredAt: '2026-12-11T12:00:00Z',
      },
    ];

    for (const ptx of planTxs) {
      await transactionService.createTransaction(userId, ptx, { skipWatchtower: true });
    }
  }

  return { seeded: true, monthsCovered: MONTHLY_SEED_SCHEDULE.map((s) => s.month) };
}

if (require.main === module) {
  (async () => {
    try {
      await connectDB();
      let user = await User.findOne({ email: 'demo@finsight.app' });
      if (!user) {
        const res = await authService.register({
          name: 'Nithish Kumar',
          email: 'demo@finsight.app',
          password: 'Password123!',
        });
        user = await User.findById(res.user.id);
      }
      await seedDemoForUser(user._id);
      console.log('Seeded March 2026 to Feb 2027 data for demo@finsight.app / Password123!');
    } finally {
      await disconnectDB();
    }
  })();
}

module.exports = { seedDemoForUser };
