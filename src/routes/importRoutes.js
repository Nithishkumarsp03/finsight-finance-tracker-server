const express = require('express');
const ImportBatch = require('../models/ImportBatch');
const Transaction = require('../models/Transaction');
const Account = require('../models/Account');
const parserService = require('../services/parserService');
const transactionService = require('../services/transactionService');
const gmailService = require('../services/gmailService');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const {
  parseMessageSchema,
  csvPreviewSchema,
  csvConfirmSchema,
} = require('../validators/schemas');
const { asyncHandler } = require('../utils/asyncHandler');
const { AppError } = require('../utils/errors');
const env = require('../config/env');

const router = express.Router();

// Google OAuth callback is redirected directly from Google without Bearer header
router.get(
  '/gmail/callback',
  asyncHandler(async (req, res) => {
    const { code, state, error } = req.query;
    if (error) {
      return res.redirect(`${env.clientUrl}/imports?gmailError=${encodeURIComponent(error)}`);
    }
    await gmailService.handleOAuthCallback({ code, state });
    return res.redirect(`${env.clientUrl}/imports?gmailConnected=1`);
  })
);

router.use(requireAuth);

router.post(
  '/parse-sms',
  validate(parseMessageSchema),
  asyncHandler(async (req, res) => {
    const { text, accountId, save } = req.body;
    const result = parserService.parseFinancialMessage(text, { source: 'sms' });
    if (!result.valid) {
      throw new AppError(result.error, 400, 'SMS_PARSE_FAILED');
    }

    const existingDup = await Transaction.findOne({
      userId: req.user.id,
      dedupKey: result.parsed.dedupKey,
    });

    if (!save) {
      // Suggest matching account if last4 matches
      let suggestedAccountId = accountId || null;
      if (!suggestedAccountId && result.parsed.accountRef) {
        const matched = await Account.findOne({
          userId: req.user.id,
          last4: result.parsed.accountRef,
          isActive: true,
        });
        if (matched) suggestedAccountId = matched._id.toString();
      }
      return res.json({
        success: true,
        data: {
          parsed: result.parsed,
          isDuplicate: Boolean(existingDup),
          suggestedAccountId,
        },
      });
    }

    if (!accountId) {
      throw new AppError('Account is required to save parsed SMS', 400, 'ACCOUNT_REQUIRED');
    }
    if (existingDup) {
      throw new AppError('This SMS transaction was already imported', 409, 'DUPLICATE_TRANSACTION');
    }

    const created = await transactionService.createTransaction(req.user.id, {
      accountId,
      type: result.parsed.type,
      category: result.parsed.category,
      amountPaise: result.parsed.amountPaise,
      merchant: result.parsed.merchant,
      description: result.parsed.description,
      paymentMethod: result.parsed.paymentMethod,
      source: 'sms',
      dedupKey: result.parsed.dedupKey,
      rawText: result.parsed.rawText,
      occurredAt: result.parsed.occurredAt,
    });

    await ImportBatch.create({
      userId: req.user.id,
      source: 'sms',
      totalRecords: 1,
      importedCount: 1,
      duplicateCount: 0,
      invalidCount: 0,
      transactionIds: [created.transaction.id],
    });

    return res.status(201).json({ success: true, data: created });
  })
);

router.post(
  '/parse-sms-batch',
  asyncHandler(async (req, res) => {
    const { messages = [], accountId, save = false } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new AppError('Provide at least one SMS message line', 400, 'EMPTY_MESSAGES');
    }

    const userAccounts = await Account.find({ userId: req.user.id, isActive: true });
    const items = [];
    let importedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    const transactionIds = [];

    for (const raw of messages) {
      const text = String(raw || '').trim();
      if (!text) continue;
      const result = parserService.parseFinancialMessage(text, { source: 'sms' });
      if (!result.valid) {
        invalidCount += 1;
        items.push({ rawText: text, valid: false, error: result.error });
        continue;
      }
      const existingDup = await Transaction.findOne({
        userId: req.user.id,
        dedupKey: result.parsed.dedupKey,
      });
      const matchedAcc =
        (result.parsed.accountRef &&
          userAccounts.find((a) => a.last4 === result.parsed.accountRef)) ||
        userAccounts.find((a) => a._id.toString() === accountId) ||
        userAccounts[0];

      if (existingDup) {
        duplicateCount += 1;
      }

      const item = {
        rawText: text,
        valid: true,
        isDuplicate: Boolean(existingDup),
        suggestedAccountId: matchedAcc ? matchedAcc._id.toString() : null,
        suggestedAccountName: matchedAcc ? matchedAcc.name : null,
        parsed: result.parsed,
        imported: false,
      };

      if (save && !existingDup && matchedAcc) {
        const created = await transactionService.createTransaction(req.user.id, {
          accountId: matchedAcc._id.toString(),
          type: result.parsed.type,
          category: result.parsed.category,
          amountPaise: result.parsed.amountPaise,
          merchant: result.parsed.merchant,
          description: result.parsed.description,
          paymentMethod: result.parsed.paymentMethod,
          source: 'sms',
          dedupKey: result.parsed.dedupKey,
          rawText: result.parsed.rawText,
          occurredAt: result.parsed.occurredAt,
        });
        importedCount += 1;
        transactionIds.push(created.transaction.id);
        item.imported = true;
      }

      items.push(item);
    }

    if (save && importedCount > 0) {
      await ImportBatch.create({
        userId: req.user.id,
        source: 'sms',
        totalRecords: items.length,
        importedCount,
        duplicateCount,
        invalidCount,
        transactionIds,
      });
    }

    return res.status(save ? 201 : 200).json({
      success: true,
      data: { items, importedCount, duplicateCount, invalidCount },
    });
  })
);

router.post(
  '/sample-email',
  validate(parseMessageSchema),
  asyncHandler(async (req, res) => {
    const { text, accountId, save } = req.body;
    const result = parserService.parseFinancialMessage(text, { source: 'sample_email' });
    if (!result.valid) {
      throw new AppError(result.error, 400, 'EMAIL_PARSE_FAILED');
    }

    const existingDup = await Transaction.findOne({
      userId: req.user.id,
      dedupKey: result.parsed.dedupKey,
    });

    if (!save) {
      return res.json({
        success: true,
        data: {
          parsed: result.parsed,
          isDuplicate: Boolean(existingDup),
        },
      });
    }

    if (!accountId) {
      throw new AppError('Account is required to save parsed email', 400, 'ACCOUNT_REQUIRED');
    }
    if (existingDup) {
      throw new AppError('This email transaction was already imported', 409, 'DUPLICATE_TRANSACTION');
    }

    const created = await transactionService.createTransaction(req.user.id, {
      accountId,
      type: result.parsed.type,
      category: result.parsed.category,
      amountPaise: result.parsed.amountPaise,
      merchant: result.parsed.merchant,
      description: result.parsed.description,
      paymentMethod: result.parsed.paymentMethod,
      source: 'sample_email',
      dedupKey: result.parsed.dedupKey,
      rawText: result.parsed.rawText,
      occurredAt: result.parsed.occurredAt,
    });

    await ImportBatch.create({
      userId: req.user.id,
      source: 'sample_email',
      totalRecords: 1,
      importedCount: 1,
      duplicateCount: 0,
      invalidCount: 0,
      transactionIds: [created.transaction.id],
    });

    return res.status(201).json({ success: true, data: created });
  })
);

router.post(
  '/parse-sms-batch',
  asyncHandler(async (req, res) => {
    const { messages = [], accountId, save = false } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new AppError('Provide at least one SMS message line', 400, 'EMPTY_MESSAGES');
    }

    const userAccounts = await Account.find({ userId: req.user.id, isActive: true });
    const items = [];
    let importedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    const transactionIds = [];

    for (const raw of messages) {
      const text = String(raw || '').trim();
      if (!text) continue;
      const result = parserService.parseFinancialMessage(text, { source: 'sms' });
      if (!result.valid) {
        invalidCount += 1;
        items.push({ rawText: text, valid: false, error: result.error });
        continue;
      }
      const existingDup = await Transaction.findOne({
        userId: req.user.id,
        dedupKey: result.parsed.dedupKey,
      });
      const matchedAcc =
        (result.parsed.accountRef &&
          userAccounts.find((a) => a.last4 === result.parsed.accountRef)) ||
        userAccounts.find((a) => a._id.toString() === accountId) ||
        userAccounts[0];

      if (existingDup) {
        duplicateCount += 1;
      }

      const item = {
        rawText: text,
        valid: true,
        isDuplicate: Boolean(existingDup),
        suggestedAccountId: matchedAcc ? matchedAcc._id.toString() : null,
        suggestedAccountName: matchedAcc ? matchedAcc.name : null,
        parsed: result.parsed,
        imported: false,
      };

      if (save && !existingDup && matchedAcc) {
        const created = await transactionService.createTransaction(req.user.id, {
          accountId: matchedAcc._id.toString(),
          type: result.parsed.type,
          category: result.parsed.category,
          amountPaise: result.parsed.amountPaise,
          merchant: result.parsed.merchant,
          description: result.parsed.description,
          paymentMethod: result.parsed.paymentMethod,
          source: 'sms',
          dedupKey: result.parsed.dedupKey,
          rawText: result.parsed.rawText,
          occurredAt: result.parsed.occurredAt,
        });
        importedCount += 1;
        transactionIds.push(created.transaction.id);
        item.imported = true;
      }

      items.push(item);
    }

    if (save && importedCount > 0) {
      await ImportBatch.create({
        userId: req.user.id,
        source: 'sms',
        totalRecords: items.length,
        importedCount,
        duplicateCount,
        invalidCount,
        transactionIds,
      });
    }

    return res.status(save ? 201 : 200).json({
      success: true,
      data: { items, importedCount, duplicateCount, invalidCount },
    });
  })
);

router.post(
  '/csv/preview',
  validate(csvPreviewSchema),
  asyncHandler(async (req, res) => {
    const { csvText, mapping, accountId } = req.body;
    const { headers, records } = parserService.parseCsvRows(csvText);

    if (headers.length === 0 || records.length === 0) {
      throw new AppError('CSV file contains no readable rows', 400, 'EMPTY_CSV');
    }

    // Guess column mapping if not explicitly provided
    const lower = (h) => h.toLowerCase();
    const guessedMapping = mapping || {
      dateColumn: headers.find((h) => /date|time|posted/i.test(lower(h))) || headers[0],
      descriptionColumn:
        headers.find((h) => /desc|narration|particular|memo|detail/i.test(lower(h))) || headers[1] || headers[0],
      merchantColumn: headers.find((h) => /merchant|payee|name/i.test(lower(h))) || '',
      amountColumn: headers.find((h) => /^amount$|amt|value/i.test(lower(h))) || '',
      debitColumn: headers.find((h) => /debit|withdrawal|dr/i.test(lower(h))) || '',
      creditColumn: headers.find((h) => /credit|deposit|cr/i.test(lower(h))) || '',
      typeColumn: headers.find((h) => /^type$|dr\/cr/i.test(lower(h))) || '',
      categoryColumn: headers.find((h) => /category/i.test(lower(h))) || '',
      accountId: accountId || '',
    };

    const normalized = parserService.normalizeCsvRecords(records, guessedMapping);
    const dedupKeys = normalized
      .filter((r) => r.valid)
      .map((r) => r.parsed.dedupKey);
    const existingDups = await Transaction.find({
      userId: req.user.id,
      dedupKey: { $in: dedupKeys },
    }).select('dedupKey');
    const existingSet = new Set(existingDups.map((d) => d.dedupKey));

    const previewRows = normalized.map((r) => {
      if (!r.valid) return r;
      return {
        ...r,
        isDuplicate: existingSet.has(r.parsed.dedupKey),
      };
    });

    res.json({
      success: true,
      data: {
        headers,
        mapping: guessedMapping,
        totalRows: records.length,
        validCount: previewRows.filter((r) => r.valid && !r.isDuplicate).length,
        duplicateCount: previewRows.filter((r) => r.valid && r.isDuplicate).length,
        invalidCount: previewRows.filter((r) => !r.valid).length,
        rows: previewRows,
      },
    });
  })
);

router.post(
  '/csv/confirm',
  validate(csvConfirmSchema),
  asyncHandler(async (req, res) => {
    const { accountId, fileName = 'statement.csv', records } = req.body;

    let importedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    const transactionIds = [];
    let alertsTriggered = 0;

    for (const rec of records) {
      try {
        if (rec.dedupKey) {
          const dup = await Transaction.findOne({ userId: req.user.id, dedupKey: rec.dedupKey });
          if (dup) {
            duplicateCount += 1;
            continue;
          }
        }
        const created = await transactionService.createTransaction(req.user.id, {
          accountId,
          type: rec.type,
          category: rec.category,
          amountPaise: rec.amountPaise,
          merchant: rec.merchant || '',
          description: rec.description || '',
          source: 'csv',
          dedupKey: rec.dedupKey || null,
          occurredAt: rec.occurredAt,
        });
        importedCount += 1;
        alertsTriggered += created.alertsCount;
        transactionIds.push(created.transaction.id);
      } catch {
        invalidCount += 1;
      }
    }

    const batch = await ImportBatch.create({
      userId: req.user.id,
      source: 'csv',
      fileName,
      totalRecords: records.length,
      importedCount,
      duplicateCount,
      invalidCount,
      status: invalidCount > 0 && importedCount === 0 ? 'failed' : 'completed',
      transactionIds,
    });

    res.status(201).json({
      success: true,
      data: {
        batch,
        importedCount,
        duplicateCount,
        invalidCount,
        alertsTriggered,
      },
    });
  })
);

// --- Gmail Read-Only OAuth & Sync ---
router.get(
  '/gmail/status',
  asyncHandler(async (req, res) => {
    const status = await gmailService.getConnectionStatus(req.user.id);
    res.json({ success: true, data: status });
  })
);

router.get(
  '/gmail/auth-url',
  asyncHandler(async (req, res) => {
    const authUrl = gmailService.getAuthUrl(req.user.id);
    res.json({ success: true, data: { authUrl } });
  })
);

router.post(
  '/gmail/imap-connect',
  asyncHandler(async (req, res) => {
    const status = await gmailService.connectGmailImap(req.user.id, req.body || {});
    res.json({ success: true, data: status });
  })
);

router.post(
  '/gmail/demo-connect',
  asyncHandler(async (req, res) => {
    const status = await gmailService.connectDemoMailbox(req.user.id, req.body || {});
    res.json({ success: true, data: status });
  })
);

router.patch(
  '/gmail/preferences',
  asyncHandler(async (req, res) => {
    const status = await gmailService.updatePreferences(req.user.id, req.body || {});
    res.json({ success: true, data: status });
  })
);

router.post(
  '/gmail/sync',
  asyncHandler(async (req, res) => {
    const { autoImport = false, accountId = null } = req.body || {};
    const result = await gmailService.syncAndPreviewEmails(req.user.id, {
      autoImport,
      accountId,
    });
    res.json({ success: true, data: result });
  })
);

router.post(
  '/gmail/import-selected',
  asyncHandler(async (req, res) => {
    const { items = [], accountId } = req.body || {};
    let importedCount = 0;
    let duplicateCount = 0;
    const transactionIds = [];

    for (const item of items) {
      const targetAccId = item.accountId || accountId;
      if (!targetAccId) continue;
      if (item.dedupKey) {
        const dup = await Transaction.findOne({ userId: req.user.id, dedupKey: item.dedupKey });
        if (dup) {
          duplicateCount += 1;
          continue;
        }
      }
      const created = await transactionService.createTransaction(req.user.id, {
        accountId: targetAccId,
        type: item.type,
        category: item.category,
        amountPaise: item.amountPaise,
        merchant: item.merchant || '',
        description: item.description || '',
        paymentMethod: item.paymentMethod || 'netbanking',
        source: 'gmail',
        sourceRef: item.sourceRef || '',
        dedupKey: item.dedupKey || null,
        rawText: item.rawText || '',
        occurredAt: item.occurredAt,
      });
      importedCount += 1;
      transactionIds.push(created.transaction.id);
    }

    if (importedCount > 0) {
      await ImportBatch.create({
        userId: req.user.id,
        source: 'gmail',
        totalRecords: items.length,
        importedCount,
        duplicateCount,
        invalidCount: 0,
        transactionIds,
      });
    }

    res.status(201).json({
      success: true,
      data: { importedCount, duplicateCount, transactionIds },
    });
  })
);

router.delete(
  '/gmail',
  asyncHandler(async (req, res) => {
    const status = await gmailService.disconnectGmail(req.user.id);
    res.json({ success: true, data: status });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const imports = await ImportBatch.find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ success: true, data: { imports } });
  })
);

module.exports = router;
