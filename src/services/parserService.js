const crypto = require('crypto');
const { parse: parseCsvSync } = require('csv-parse/sync');
const { toPaise } = require('../utils/money');

const CATEGORY_RULES = [
  { pattern: /\b(rent|landlord|nobroker|housing|apartment|lease)\b/i, category: 'Rent' },
  {
    pattern: /\b(uber|ola|rapido|metro|irctc|railway|petrol|fuel|diesel|shell|hpcl|bpcl|fastag|bus|flight|indigo|air\s*india|cab|auto|parking)\b/i,
    category: 'Transport',
  },
  {
    pattern: /\b(swiggy|zomato|mcdonald|dominos|starbucks|cafe|restaurant|hotel|bakery|grocer|bigbasket|blinkit|zepto|instamart|dmart|milk|food)\b/i,
    category: 'Food & Dining',
  },
  {
    pattern: /\b(emi|loan|bajaj\s*finserv|hdfc\s*loan|home\s*loan|car\s*loan|installment|repayment)\b/i,
    category: 'Loan EMI / Due',
  },
  {
    pattern: /\b(credit\s*card\s*(bill|payment|due)|cred\s*pay|card\s*payment)\b/i,
    category: 'Credit Card Payment',
  },
  {
    pattern: /\b(electricity|bescom|tneb|mseb|water\s*bill|gas|broadband|airtel|jio|vi\s|bsnl|recharge|dth|tata\s*play|utility|billdesk)\b/i,
    category: 'Utilities',
  },
  {
    pattern: /\b(amazon|flipkart|myntra|ajio|nykaa|apple|croma|reliance\s*digital|ikea|mall|store)\b/i,
    category: 'Shopping',
  },
  {
    pattern: /\b(apollo|medplus|pharmeasy|1mg|hospital|clinic|pharmacy|doctor|diagnostic|health)\b/i,
    category: 'Healthcare',
  },
  {
    pattern: /\b(netflix|spotify|prime\s*video|hotstar|bookmyshow|pvr|inox|youtube|steam|gaming)\b/i,
    category: 'Entertainment',
  },
  {
    pattern: /\b(atm\s*(wdl|withdrawal|cash)|cash\s*withdrawn)\b/i,
    category: 'Cash Withdrawal',
  },
  {
    pattern: /\b(zerodha|groww|upstox|angel|kite|sip|mutual\s*fund|nse|bse|coin|kuvera)\b/i,
    category: 'Investment',
  },
  {
    pattern: /\b(salary|payroll|stipend|credited.*salary)\b/i,
    category: 'Salary',
  },
  {
    pattern: /\b(refund|cashback|reversal)\b/i,
    category: 'Refund / Cashback',
  },
];

function inferCategory(text, type = 'expense') {
  if (!text) return type === 'income' ? 'Salary' : 'Other';
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(text)) {
      return rule.category;
    }
  }
  if (type === 'income') return 'Freelance / Business';
  return 'Other';
}

function parseDateFlexible(rawDate) {
  if (!rawDate) return new Date();
  const s = String(rawDate).trim();

  // DD-MM-YYYY or DD/MM/YYYY or DD-MMM-YYYY
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]) - 1;
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;
    const d = new Date(year, month, day, 12, 0, 0);
    if (!Number.isNaN(d.getTime())) return d;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  return new Date();
}

function buildDedupKey({ source, amountPaise, type, accountRef, merchant, occurredAt, sourceRef }) {
  if (sourceRef) {
    return crypto.createHash('sha256').update(`${source}|${sourceRef}`).digest('hex');
  }
  const dayStr = new Date(occurredAt).toISOString().slice(0, 10);
  const raw = `${type}|${amountPaise}|${(accountRef || '').toLowerCase()}|${(merchant || '')
    .toLowerCase()
    .trim()}|${dayStr}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function cleanHtmlToText(input = '') {
  return String(input || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#8377;|&\#x20b9;/gi, '₹')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses unstructured Indian/global bank SMS or financial notification email text.
 * Returns { valid: boolean, parsed?: {...}, error?: string }
 */
function parseFinancialMessage(rawText, { source = 'sms', sourceRef = '', receivedAt = null } = {}) {
  const text = cleanHtmlToText(rawText);
  if (!text || text.length < 10) {
    return { valid: false, error: 'Message text is too short to parse.' };
  }

  // 1. Extract amount (Rs. 2,499.00 | INR 500 | ₹1,200.50 | Rs 450)
  const amountMatch = text.match(/(?:Rs\.?|INR|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);
  if (!amountMatch) {
    return { valid: false, error: 'Could not detect a valid transaction amount (Rs./INR/₹).' };
  }

  let amountPaise;
  try {
    amountPaise = toPaise(amountMatch[1]);
  } catch {
    return { valid: false, error: 'Invalid numeric amount in message.' };
  }
  if (amountPaise <= 0) {
    return { valid: false, error: 'Transaction amount must be positive.' };
  }

  // 2. Detect transaction type (debit/spent/paid/withdrawn vs credit/received/deposited/refund)
  const isCredit = /\b(credited|credit\s+to|received|deposited|refund|cashback)\b/i.test(text);
  const isDebit = /\b(debited|debit\s+from|spent|paid|withdrawn|purchase|charged|sent\s+to|emi\s+deducted)\b/i.test(
    text
  );

  if (!isCredit && !isDebit) {
    return {
      valid: false,
      error: 'Could not determine whether transaction is a debit (expense) or credit (income).',
    };
  }

  const type = isCredit && !isDebit ? 'income' : 'expense';

  // 3. Detect payment instrument / account reference (XX1234, A/c *4321, Card ending 9876)
  const accMatch = text.match(
    /(?:A\/c|Acct|Account|Card(?:\s+ending)?)\s*(?:no\.?|number)?\s*(?:XX|X+|\*+)?(\d{4})/i
  );
  const accountRef = accMatch ? accMatch[1] : '';

  const isCard = /\b(credit\s*card|debit\s*card|card\s*ending|card\s*xx)/i.test(text);
  const isCreditCard = /\bcredit\s*card\b/i.test(text);
  const isUpi = /\bupi\b/i.test(text);
  const isAtm = /\batm\b/i.test(text);

  let paymentMethod = 'netbanking';
  if (isCreditCard) paymentMethod = 'credit_card';
  else if (isCard) paymentMethod = 'debit_card';
  else if (isUpi) paymentMethod = 'upi';
  else if (isAtm) paymentMethod = 'cash';

  // 4. Extract date
  const dateMatch = text.match(
    /\b(\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}[-\s](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[-\s]\d{2,4})\b/i
  );
  const occurredAt = dateMatch
    ? parseDateFlexible(dateMatch[1])
    : receivedAt
    ? new Date(receivedAt)
    : new Date();

  // 5. Extract merchant / payee
  let merchant = '';
  const merchantMatch =
    text.match(/\b(?:at|to|towards|for|via|from|merchant[:\s]+)\s+([A-Za-z0-9&._\-\s]{2,35}?)(?:\s+(?:on|ref|via|avl|bal|upi|txn|using|if\s+not)|[.,;]|$)/i) ||
    text.match(/\bInfo[:\s]+(?:UPI\/)?([A-Za-z0-9&._\-\s]{2,30}?)(?:\/|\.|,|$)/i);

  if (merchantMatch) {
    merchant = merchantMatch[1]
      .replace(/^(UPI|VPA|IMPS|NEFT)[/-]?/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (!merchant && isAtm) merchant = 'ATM Cash Withdrawal';
  if (!merchant) merchant = type === 'income' ? 'Bank Credit' : 'Card / Bank Spend';

  const category = inferCategory(`${merchant} ${text}`, type);
  const dedupKey = buildDedupKey({
    source,
    amountPaise,
    type,
    accountRef,
    merchant,
    occurredAt,
    sourceRef,
  });

  return {
    valid: true,
    parsed: {
      type,
      amountPaise,
      merchant,
      category,
      accountRef,
      paymentMethod,
      occurredAt: occurredAt.toISOString(),
      description: text.slice(0, 220),
      source,
      sourceRef,
      dedupKey,
      rawText: text,
    },
  };
}

function parseCsvRows(csvText) {
  const records = parseCsvSync(String(csvText || ''), {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });
  const headers = records.length > 0 ? Object.keys(records[0]) : [];
  return { headers, records };
}

function normalizeCsvRecords(records, mapping) {
  const results = [];
  records.forEach((row, index) => {
    const rawDate = row[mapping.dateColumn];
    const rawDesc = row[mapping.descriptionColumn] || '';
    const rawMerchant = mapping.merchantColumn ? row[mapping.merchantColumn] : '';
    const rawType = mapping.typeColumn ? String(row[mapping.typeColumn] || '').toLowerCase() : '';

    let amountVal = mapping.amountColumn ? row[mapping.amountColumn] : '';
    let type = 'expense';

    if (mapping.debitColumn || mapping.creditColumn) {
      const debit = mapping.debitColumn ? String(row[mapping.debitColumn] || '').trim() : '';
      const credit = mapping.creditColumn ? String(row[mapping.creditColumn] || '').trim() : '';
      if (credit && Number(credit.replace(/[^0-9.-]/g, '')) > 0) {
        amountVal = credit;
        type = 'income';
      } else if (debit && Number(debit.replace(/[^0-9.-]/g, '')) > 0) {
        amountVal = debit;
        type = 'expense';
      }
    } else if (rawType) {
      if (rawType.includes('cr') || rawType.includes('credit') || rawType.includes('income')) {
        type = 'income';
      } else {
        type = 'expense';
      }
    } else if (String(amountVal).trim().startsWith('-')) {
      type = 'expense';
    } else if (String(amountVal).trim().startsWith('+')) {
      type = 'income';
    }

    const cleanedAmount = String(amountVal || '')
      .replace(/[₹$,+\-\s]/g, '')
      .replace(/Rs\.?/gi, '')
      .replace(/INR/gi, '')
      .trim();

    if (!cleanedAmount || Number.isNaN(Number(cleanedAmount)) || Number(cleanedAmount) <= 0) {
      results.push({
        rowIndex: index + 1,
        valid: false,
        error: 'Missing or invalid positive amount',
        raw: row,
      });
      return;
    }

    const amountPaise = toPaise(cleanedAmount);
    const occurredAt = parseDateFlexible(rawDate);
    const merchant = (rawMerchant || rawDesc || 'Imported Entry').slice(0, 60).trim();
    const category =
      (mapping.categoryColumn && row[mapping.categoryColumn]) ||
      inferCategory(`${merchant} ${rawDesc}`, type);

    const dedupKey = buildDedupKey({
      source: 'csv',
      amountPaise,
      type,
      accountRef: mapping.accountId || '',
      merchant,
      occurredAt,
    });

    results.push({
      rowIndex: index + 1,
      valid: true,
      parsed: {
        type,
        amountPaise,
        merchant,
        category,
        description: rawDesc || merchant,
        occurredAt: occurredAt.toISOString(),
        source: 'csv',
        dedupKey,
      },
    });
  });

  return results;
}

module.exports = {
  parseFinancialMessage,
  cleanHtmlToText,
  parseCsvRows,
  normalizeCsvRecords,
  inferCategory,
  buildDedupKey,
};
