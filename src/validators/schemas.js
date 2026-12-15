const { z } = require('zod');
const { ACCOUNT_TYPES } = require('../models/Account');
const { TRANSACTION_TYPES } = require('../models/Transaction');
const { ASSET_TYPES } = require('../models/Holding');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

const watchtowerConfigSchema = z.object({
  highAmountThresholdPaise: z.number().int().min(100).optional(),
  highFrequencyWindowMinutes: z.number().int().min(5).max(1440).optional(),
  highFrequencyMaxCount: z.number().int().min(2).max(50).optional(),
  recurringVariancePercent: z.number().int().min(5).max(500).optional(),
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters').max(128),
});

const financePreferencesSchema = z.object({
  country: z.string().trim().min(2).max(5).optional(),
  currency: z.string().trim().min(3).max(5).optional(),
  numberFormat: z.enum(['indian', 'international']).optional(),
  paydayDay: z.number().int().min(1).max(31).optional(),
  fiscalYearStart: z.enum(['april', 'january']).optional(),
  monthlySavingsGoalPaise: z.number().int().min(0).optional(),
  taxBracketPercent: z.number().min(0).max(60).optional(),
  defaultPaymentMethod: z
    .enum(['upi', 'credit_card', 'debit_card', 'cash', 'netbanking'])
    .optional(),
  onboardingCompleted: z.boolean().optional(),
});

const createAccountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').max(100),
  type: z.enum(ACCOUNT_TYPES),
  institution: z.string().trim().max(100).optional(),
  last4: z.string().trim().max(4).optional(),
  cardNetwork: z.enum(['VISA', 'Mastercard', 'RuPay', 'Amex', '']).optional(),
  cardTheme: z.enum(['obsidian', 'titanium', 'midnight', 'emerald', '']).optional(),
  balancePaise: z.number().int().optional(),
  creditLimitPaise: z.number().int().min(0).optional(),
  dueDay: z.number().int().min(1).max(31).nullable().optional(),
  minimumDuePaise: z.number().int().min(0).optional(),
  interestRate: z.number().min(0).max(100).optional(),
  linkedBankAccountId: z.string().nullable().optional(),
  notes: z.string().trim().max(300).optional(),
});

const updateAccountSchema = createAccountSchema.partial().extend({
  isActive: z.boolean().optional(),
});

const createTransactionSchema = z.object({
  accountId: z.string().min(1, 'Account is required'),
  toAccountId: z.string().nullable().optional(),
  type: z.enum(TRANSACTION_TYPES),
  category: z.string().trim().min(1).max(60),
  amountPaise: z.number().int().positive('Amount must be greater than 0'),
  merchant: z.string().trim().max(120).optional(),
  description: z.string().trim().max(400).optional(),
  paymentMethod: z
    .enum(['cash', 'upi', 'debit_card', 'credit_card', 'netbanking', 'auto_debit', 'other'])
    .optional(),
  occurredAt: z.string().optional(),
  isRecurring: z.boolean().optional(),
  planId: z.string().nullable().optional(),
  planItemLabel: z.string().trim().max(80).optional(),
});

const updateTransactionSchema = createTransactionSchema.partial();

const parseMessageSchema = z.object({
  text: z.string().trim().min(10, 'Message text is required'),
  accountId: z.string().optional(),
  save: z.boolean().optional(),
});

const csvPreviewSchema = z.object({
  csvText: z.string().min(5, 'CSV content is required'),
});

const csvConfirmSchema = z.object({
  accountId: z.string().min(1, 'Target account is required'),
  fileName: z.string().optional(),
  records: z.array(
    z.object({
      type: z.enum(['income', 'expense']),
      category: z.string().min(1),
      amountPaise: z.number().int().positive(),
      merchant: z.string().optional(),
      description: z.string().optional(),
      occurredAt: z.string(),
      dedupKey: z.string().optional(),
    })
  ),
});

const addHoldingSchema = z.object({
  assetType: z.enum(ASSET_TYPES),
  symbol: z.string().trim().min(1, 'Stock/Asset symbol is required').max(30),
  name: z.string().trim().min(1, 'Name is required').max(120),
  exchange: z.string().trim().max(20).optional(),
  quantity: z.number().min(0),
  buyPricePaise: z.number().int().min(0),
  ltpPaise: z.number().int().min(0).optional(),
  feesPaise: z.number().int().min(0).optional(),
  priceSource: z.enum(['manual', 'sample']).optional(),
  notes: z.string().trim().max(300).optional(),
  tradedAt: z.string().optional(),
});

const recordTradeSchema = z.object({
  holdingId: z.string().min(1),
  tradeType: z.enum(['buy', 'sell', 'dividend']),
  quantity: z.number().min(0).optional(),
  pricePaise: z.number().int().min(0).optional(),
  feesPaise: z.number().int().min(0).optional(),
  totalAmountPaise: z.number().int().min(0).optional(),
  ltpPaise: z.number().int().min(0).optional(),
  accountId: z.string().nullable().optional(),
  notes: z.string().trim().max(300).optional(),
  tradedAt: z.string().optional(),
});

const updatePriceSchema = z.object({
  holdingId: z.string().min(1),
  ltpPaise: z.number().int().positive('LTP must be positive'),
  source: z.enum(['manual', 'sample']).optional(),
});

const reviewAlertSchema = z.object({
  decision: z.enum(['confirmed', 'flagged']),
  notes: z.string().trim().max(400).optional(),
});

const createDueSchema = z.object({
  title: z.string().trim().min(1).max(120),
  dueType: z.enum([
    'loan_emi',
    'rent',
    'credit_card_bill',
    'transport_pass',
    'utility',
    'subscription',
    'other',
  ]),
  category: z.string().trim().min(1),
  amountPaise: z.number().int().positive(),
  dueDate: z.string().min(1),
  frequency: z.enum(['one_time', 'monthly', 'quarterly', 'yearly', 'custom']).optional(),
  intervalCount: z.number().int().min(1).max(365).optional(),
  intervalUnit: z.enum(['days', 'weeks', 'months', 'years']).optional(),
  autoLog: z.boolean().optional(),
  accountId: z.string().nullable().optional(),
  linkedLoanOrCardId: z.string().nullable().optional(),
  notes: z.string().trim().max(300).optional(),
});

const upsertBudgetSchema = z.object({
  category: z.string().trim().min(1),
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Month must be YYYY-MM'),
  limitPaise: z.number().int().positive(),
});

const planAllocationSchema = z.object({
  label: z.string().trim().min(1, 'Allocation item name is required').max(80),
  category: z.string().trim().min(1).max(60).optional(),
  plannedPaise: z.number().int().min(0),
});

const createPlanSchema = z.object({
  title: z.string().trim().min(1, 'Plan name is required').max(120),
  purpose: z
    .enum([
      'travel',
      'occasion',
      'home',
      'medical',
      'education',
      'shopping',
      'project',
      'general',
    ])
    .optional(),
  status: z.enum(['upcoming', 'active', 'completed']).optional(),
  startDate: z.string().optional(),
  endDate: z.string().nullable().optional(),
  totalBudgetPaise: z.number().int().min(0),
  cashReservePaise: z.number().int().min(0).optional(),
  allocations: z.array(planAllocationSchema).optional(),
  notes: z.string().trim().max(400).optional(),
});

const updatePlanSchema = createPlanSchema.partial();

const attachPlanTransactionsSchema = z.object({
  transactionIds: z.array(z.string().min(1)).min(1),
  planItemLabel: z.string().trim().max(80).optional(),
});

const uploadPlanBillSchema = z.object({
  title: z.string().trim().max(120).optional(),
  fileName: z.string().trim().min(1, 'File name is required').max(200),
  mimeType: z.enum([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
  ]),
  fileBase64: z.string().min(1, 'File content is required'),
  amountPaise: z.number().int().min(0).optional(),
  transactionId: z.string().nullable().optional(),
  notes: z.string().trim().max(300).optional(),
});

module.exports = {
  registerSchema,
  loginSchema,
  watchtowerConfigSchema,
  financePreferencesSchema,
  updateProfileSchema,
  changePasswordSchema,
  createAccountSchema,
  updateAccountSchema,
  createTransactionSchema,
  updateTransactionSchema,
  parseMessageSchema,
  csvPreviewSchema,
  csvConfirmSchema,
  addHoldingSchema,
  recordTradeSchema,
  updatePriceSchema,
  reviewAlertSchema,
  createDueSchema,
  upsertBudgetSchema,
  createPlanSchema,
  updatePlanSchema,
  attachPlanTransactionsSchema,
  uploadPlanBillSchema,
};
