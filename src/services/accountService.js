const Account = require('../models/Account');
const { AppError } = require('../utils/errors');

function formatAccount(acc) {
  const doc = acc.toObject ? acc.toObject() : acc;
  return {
    id: doc._id.toString(),
    name: doc.name,
    type: doc.type,
    institution: doc.institution || '',
    last4: doc.last4 || '',
    cardNetwork: doc.cardNetwork || '',
    cardTheme: doc.cardTheme || 'obsidian',
    balancePaise: doc.balancePaise || 0,
    creditLimitPaise: doc.creditLimitPaise || 0,
    availableCreditPaise:
      doc.type === 'credit_card'
        ? Math.max(0, (doc.creditLimitPaise || 0) - (doc.balancePaise || 0))
        : 0,
    dueDay: doc.dueDay || null,
    minimumDuePaise: doc.minimumDuePaise || 0,
    interestRate: doc.interestRate || 0,
    linkedBankAccountId: doc.linkedBankAccountId ? doc.linkedBankAccountId.toString() : null,
    notes: doc.notes || '',
    isActive: doc.isActive,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function createAccount(userId, data) {
  if (data.linkedBankAccountId) {
    const linked = await Account.findOne({ _id: data.linkedBankAccountId, userId });
    if (!linked) {
      throw new AppError('Linked bank account not found', 404, 'ACCOUNT_NOT_FOUND');
    }
  }

  const account = await Account.create({
    userId,
    name: data.name,
    type: data.type,
    institution: data.institution || '',
    last4: data.last4 || '',
    cardNetwork: data.cardNetwork || '',
    cardTheme: data.cardTheme || 'obsidian',
    balancePaise: data.balancePaise ?? 0,
    creditLimitPaise: data.creditLimitPaise ?? 0,
    dueDay: data.dueDay ?? null,
    minimumDuePaise: data.minimumDuePaise ?? 0,
    interestRate: data.interestRate ?? 0,
    linkedBankAccountId: data.linkedBankAccountId || null,
    notes: data.notes || '',
    isActive: true,
  });

  return formatAccount(account);
}

async function listAccounts(userId, { includeInactive = false, type } = {}) {
  const filter = { userId };
  if (!includeInactive) filter.isActive = true;
  if (type) filter.type = type;

  const accounts = await Account.find(filter).sort({ createdAt: 1 });
  const formatted = accounts.map(formatAccount);

  const summary = formatted.reduce(
    (acc, item) => {
      if (!item.isActive) return acc;
      if (item.type === 'cash') acc.cashBalancePaise += item.balancePaise;
      else if (item.type === 'bank' || item.type === 'debit_card')
        acc.bankBalancePaise += item.balancePaise;
      else if (item.type === 'credit_card') {
        acc.creditCardDebtPaise += item.balancePaise;
        acc.creditCardLimitPaise += item.creditLimitPaise;
      } else if (item.type === 'loan') {
        acc.loanDuePaise += item.balancePaise;
      }
      return acc;
    },
    {
      cashBalancePaise: 0,
      bankBalancePaise: 0,
      creditCardDebtPaise: 0,
      creditCardLimitPaise: 0,
      loanDuePaise: 0,
    }
  );

  return { accounts: formatted, summary };
}

async function getAccountById(userId, accountId) {
  const account = await Account.findOne({ _id: accountId, userId });
  if (!account) {
    throw new AppError('Account not found', 404, 'ACCOUNT_NOT_FOUND');
  }
  return formatAccount(account);
}

async function updateAccount(userId, accountId, updates) {
  const account = await Account.findOne({ _id: accountId, userId });
  if (!account) {
    throw new AppError('Account not found', 404, 'ACCOUNT_NOT_FOUND');
  }

  const allowed = [
    'name',
    'institution',
    'last4',
    'cardNetwork',
    'cardTheme',
    'balancePaise',
    'creditLimitPaise',
    'dueDay',
    'minimumDuePaise',
    'interestRate',
    'linkedBankAccountId',
    'notes',
    'isActive',
  ];
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      account[key] = updates[key];
    }
  }
  await account.save();
  return formatAccount(account);
}

async function deactivateAccount(userId, accountId) {
  const account = await Account.findOne({ _id: accountId, userId });
  if (!account) {
    throw new AppError('Account not found', 404, 'ACCOUNT_NOT_FOUND');
  }
  account.isActive = false;
  await account.save();
  return formatAccount(account);
}

/**
 * Adjusts account balance when a transaction is applied (direction = 1) or reverted (-1).
 * For bank/cash/debit_card: income adds, expense subtracts.
 * For credit_card/loan: expense/charge increases outstanding debt, income/repayment decreases it.
 */
async function applyBalanceDelta(userId, transaction, direction = 1) {
  const account = await Account.findOne({ _id: transaction.accountId, userId });
  if (!account) return;

  const amt = transaction.amountPaise * direction;

  if (transaction.type === 'expense') {
    if (account.type === 'credit_card' || account.type === 'loan') {
      account.balancePaise += amt;
    } else {
      account.balancePaise -= amt;
    }
    await account.save();
    return;
  }

  if (transaction.type === 'income') {
    if (account.type === 'credit_card' || account.type === 'loan') {
      account.balancePaise = Math.max(0, account.balancePaise - amt);
    } else {
      account.balancePaise += amt;
    }
    await account.save();
    return;
  }

  if (transaction.type === 'transfer') {
    // Source account loses funds (or increases card debt if cash advance)
    if (account.type === 'credit_card' || account.type === 'loan') {
      account.balancePaise += amt;
    } else {
      account.balancePaise -= amt;
    }
    await account.save();

    if (transaction.toAccountId) {
      const target = await Account.findOne({ _id: transaction.toAccountId, userId });
      if (target) {
        if (target.type === 'credit_card' || target.type === 'loan') {
          // Transfer into credit card or loan = paying off bill/EMI
          target.balancePaise = Math.max(0, target.balancePaise - amt);
        } else {
          // Transfer into bank or cash wallet (e.g., ATM withdrawal -> cash)
          target.balancePaise += amt;
        }
        await target.save();
      }
    }
  }
}

module.exports = {
  createAccount,
  listAccounts,
  getAccountById,
  updateAccount,
  deactivateAccount,
  applyBalanceDelta,
  formatAccount,
};
