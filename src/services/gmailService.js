const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const EmailConnection = require('../models/EmailConnection');
const Transaction = require('../models/Transaction');
const Account = require('../models/Account');
const ImportBatch = require('../models/ImportBatch');
const env = require('../config/env');
const { encryptSecret, decryptSecret } = require('../utils/crypto');
const { AppError } = require('../utils/errors');
const parserService = require('./parserService');
const transactionService = require('./transactionService');

const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const USERINFO_EMAIL_SCOPE = 'https://www.googleapis.com/auth/userinfo.email';

const SAMPLE_BANK_EMAILS = [
  {
    id: 'sample-email-001',
    from: 'alerts@hdfcbank.net',
    subject: 'HDFC Bank: Rs. 1,450.00 debited from A/c XX4321',
    receivedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    body: 'Dear Customer, Rs. 1,450.00 debited from A/c XX4321 on 12-12-2026 via UPI to SWIGGY INSTAMART. Ref: 63489120.',
  },
  {
    id: 'sample-email-002',
    from: 'cards@icicibank.com',
    subject: 'Transaction alert on your ICICI Credit Card XX8821',
    receivedAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString(),
    body: 'INR 3,299.00 spent using ICICI Credit Card XX8821 at AMAZON INDIA on 13-12-2026. Available limit is Rs. 1,46,701.00.',
  },
  {
    id: 'sample-email-003',
    from: 'alerts@sbi.co.in',
    subject: 'SBI Alert: Rs. 18,500.00 debited for Home Rent / Transfer',
    receivedAt: new Date().toISOString(),
    body: 'Dear User, Rs. 18,500.00 debited from A/c XX1092 on 14-12-2026 towards HOUSE RENT TRANSFER. Ref: 99201451.',
  },
  {
    id: 'sample-email-004',
    from: 'emi@bajajfinserv.in',
    subject: 'EMI Debit Confirmation: INR 6,500.00 Loan EMI Paid',
    receivedAt: new Date().toISOString(),
    body: 'Rs. 6,500.00 debited from A/c XX4321 on 14-12-2026 towards BAJAJ FINSERV LOAN EMI. Ref: EMI88412.',
  },
  {
    id: 'sample-email-005',
    from: 'alerts@axisbank.com',
    subject: 'Axis Bank Debit Card XX1092: Rs. 480.00 spent at UBER INDIA',
    receivedAt: new Date().toISOString(),
    body: 'INR 480.00 spent on Debit Card XX1092 at UBER INDIA on 14-12-2026. Avl Bal Rs. 31,520.00.',
  },
];

function isGoogleOAuthConfigured() {
  return Boolean(env.googleClientId && env.googleClientSecret);
}

async function getConnectionStatus(userId) {
  const conn = await EmailConnection.findOne({ userId });
  return {
    oauthConfigured: isGoogleOAuthConfigured(),
    connectionMode: conn?.connectionMode || 'none',
    status: conn ? conn.status : 'disconnected',
    emailAddress: conn?.emailAddress || '',
    scopes: conn?.scopes || [],
    autoImportEnabled: Boolean(conn?.autoImportEnabled),
    defaultAccountId: conn?.defaultAccountId ? conn.defaultAccountId.toString() : null,
    lastSyncedAt: conn?.lastSyncedAt || null,
    lastSyncSummary: conn?.lastSyncSummary || '',
  };
}

function getAuthUrl(userId) {
  if (!isGoogleOAuthConfigured()) {
    throw new AppError(
      'Google OAuth Client ID/Secret not set in server/.env. You can connect immediately with Gmail Read-Only IMAP (Gmail + Google App Password) or configure GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET.',
      400,
      'GOOGLE_OAUTH_NOT_CONFIGURED'
    );
  }

  const state = jwt.sign({ sub: userId, nonce: crypto.randomUUID() }, env.jwtAccessSecret, {
    expiresIn: '10m',
  });

  const params = new URLSearchParams({
    client_id: env.googleClientId,
    redirect_uri: env.googleRedirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: `${GMAIL_READONLY_SCOPE} ${USERINFO_EMAIL_SCOPE}`,
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function handleOAuthCallback({ code, state }) {
  if (!isGoogleOAuthConfigured()) {
    throw new AppError('Google OAuth is not configured', 400, 'GOOGLE_OAUTH_NOT_CONFIGURED');
  }

  let decoded;
  try {
    decoded = jwt.verify(state, env.jwtAccessSecret);
  } catch {
    throw new AppError('Invalid or expired OAuth state', 400, 'INVALID_OAUTH_STATE');
  }
  const userId = decoded.sub;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.googleClientId,
      client_secret: env.googleClientSecret,
      redirect_uri: env.googleRedirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new AppError(
      tokenData.error_description || 'Failed to exchange Google OAuth code',
      400,
      'OAUTH_EXCHANGE_FAILED'
    );
  }

  const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const profile = await profileRes.json();

  const update = {
    connectionMode: 'oauth',
    emailAddress: profile.email || '',
    scopes: [GMAIL_READONLY_SCOPE],
    encryptedAccessToken: encryptSecret(tokenData.access_token),
    tokenExpiresAt: new Date(Date.now() + (tokenData.expires_in || 3600) * 1000),
    status: 'connected',
  };
  if (tokenData.refresh_token) {
    update.encryptedRefreshToken = encryptSecret(tokenData.refresh_token);
  }

  await EmailConnection.findOneAndUpdate(
    { userId },
    { $set: update, $setOnInsert: { userId, provider: 'gmail' } },
    { upsert: true, new: true }
  );

  return getConnectionStatus(userId);
}

/**
 * Connects a real Gmail account in strictly READ-ONLY IMAP mode using Gmail + Google App Password.
 * Tests the IMAP login against imap.gmail.com:993 before saving the AES-256-GCM encrypted credential.
 */
async function connectGmailImap(userId, { emailAddress, appPassword, defaultAccountId, autoImportEnabled = false }) {
  const email = String(emailAddress || '').trim().toLowerCase();
  const cleanPassword = String(appPassword || '').replace(/\s+/g, '');

  if (!email || !email.includes('@')) {
    throw new AppError('Valid Gmail address is required', 400, 'INVALID_EMAIL');
  }
  if (!cleanPassword || cleanPassword.length < 8) {
    throw new AppError(
      'Enter your 16-character Google App Password (without spaces or with spaces)',
      400,
      'INVALID_APP_PASSWORD'
    );
  }

  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: email, pass: cleanPassword },
    logger: false,
    connectionTimeout: 12000,
  });

  try {
    await client.connect();
    await client.mailboxOpen('INBOX', { readOnly: true });
    await client.logout();
  } catch (err) {
    try {
      client.close();
    } catch {
      // ignore
    }
    throw new AppError(
      `Could not verify Gmail IMAP login (${err.responseText || err.message}). Ensure 2-Step Verification is enabled and you entered a Google App Password.`,
      401,
      'GMAIL_IMAP_AUTH_FAILED'
    );
  }

  const conn = await EmailConnection.findOneAndUpdate(
    { userId },
    {
      $set: {
        connectionMode: 'imap',
        emailAddress: email,
        scopes: ['imap.gmail.com (read-only)'],
        encryptedAppPassword: encryptSecret(cleanPassword),
        status: 'imap_connected',
        autoImportEnabled: Boolean(autoImportEnabled),
        defaultAccountId: defaultAccountId || null,
      },
      $setOnInsert: { userId, provider: 'gmail' },
    },
    { upsert: true, new: true }
  );

  return getConnectionStatus(conn.userId);
}

async function connectDemoMailbox(userId, { emailAddress, defaultAccountId, autoImportEnabled = false }) {
  const conn = await EmailConnection.findOneAndUpdate(
    { userId },
    {
      $set: {
        connectionMode: 'demo',
        emailAddress: (emailAddress || 'demo.alerts@gmail.com').toLowerCase(),
        scopes: [GMAIL_READONLY_SCOPE],
        status: 'demo_connected',
        autoImportEnabled: Boolean(autoImportEnabled),
        defaultAccountId: defaultAccountId || null,
      },
      $setOnInsert: { userId, provider: 'gmail' },
    },
    { upsert: true, new: true }
  );

  return getConnectionStatus(conn.userId);
}

async function updatePreferences(userId, { autoImportEnabled, defaultAccountId }) {
  const conn = await EmailConnection.findOne({ userId });
  if (!conn) {
    throw new AppError('No email connection found', 404, 'EMAIL_NOT_CONNECTED');
  }
  if (autoImportEnabled !== undefined) conn.autoImportEnabled = Boolean(autoImportEnabled);
  if (defaultAccountId !== undefined) conn.defaultAccountId = defaultAccountId || null;
  await conn.save();
  return getConnectionStatus(userId);
}

async function disconnectGmail(userId) {
  await EmailConnection.findOneAndUpdate(
    { userId },
    {
      $set: {
        connectionMode: 'none',
        status: 'disconnected',
        encryptedAccessToken: '',
        encryptedRefreshToken: '',
        encryptedAppPassword: '',
        tokenExpiresAt: null,
        autoImportEnabled: false,
      },
    }
  );
  return getConnectionStatus(userId);
}

async function refreshAccessTokenIfNeeded(conn) {
  if (conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() > Date.now() + 60000) {
    const existing = decryptSecret(conn.encryptedAccessToken);
    if (existing) return existing;
  }

  const refreshToken = decryptSecret(conn.encryptedRefreshToken);
  if (!refreshToken) {
    throw new AppError('Gmail refresh token missing; please reconnect Gmail.', 401, 'GMAIL_REAUTH_REQUIRED');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.googleClientId,
      client_secret: env.googleClientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new AppError('Failed to refresh Gmail access token', 401, 'GMAIL_REFRESH_FAILED');
  }

  conn.encryptedAccessToken = encryptSecret(data.access_token);
  conn.tokenExpiresAt = new Date(Date.now() + (data.expires_in || 3600) * 1000);
  await conn.save();
  return data.access_token;
}

function decodeBase64Url(input = '') {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64').toString('utf8');
}

function extractPlainTextFromPayload(payload) {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      const text = extractPlainTextFromPayload(part);
      if (text) return text;
    }
  }
  if (payload.body?.data) {
    return parserService.cleanHtmlToText(decodeBase64Url(payload.body.data));
  }
  return '';
}

async function fetchGmailMessages(conn, maxResults = 25) {
  const accessToken = await refreshAccessTokenIfNeeded(conn);
  const query = encodeURIComponent(
    '(debited OR credited OR "credit card" OR "debit card" OR UPI OR transaction OR "loan EMI" OR spent) newer_than:30d'
  );
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${query}&maxResults=${maxResults}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const listData = await listRes.json();
  if (!listRes.ok) {
    throw new AppError(listData.error?.message || 'Gmail API error', 502, 'GMAIL_API_ERROR');
  }

  const messageRefs = listData.messages || [];
  const emails = [];

  for (const ref of messageRefs) {
    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${ref.id}?format=full`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!msgRes.ok) continue;
    const msg = await msgRes.json();
    const headers = msg.payload?.headers || [];
    const getHeader = (name) =>
      headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

    const body = extractPlainTextFromPayload(msg.payload) || msg.snippet || '';
    emails.push({
      id: msg.id,
      from: getHeader('From'),
      subject: getHeader('Subject'),
      receivedAt: msg.internalDate
        ? new Date(Number(msg.internalDate)).toISOString()
        : new Date().toISOString(),
      body,
    });
  }

  return emails;
}

/**
 * Fetches recent incoming financial/bank transaction messages from Gmail INBOX in READ-ONLY mode via IMAP.
 */
async function fetchImapMessages(conn, maxResults = 30) {
  const appPassword = decryptSecret(conn.encryptedAppPassword);
  if (!appPassword) {
    throw new AppError(
      'Gmail IMAP credential missing; please reconnect your Gmail account.',
      401,
      'GMAIL_REAUTH_REQUIRED'
    );
  }

  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: conn.emailAddress, pass: appPassword },
    logger: false,
    connectionTimeout: 15000,
  });

  const emails = [];
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX', { readOnly: true });
    try {
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      // Search recent messages (last 30 days) matching common bank/card/UPI alert keywords
      let uids = await client.search(
        {
          since,
          or: [
            { body: 'debited' },
            { body: 'credited' },
            { body: 'spent' },
            { body: 'UPI' },
            { subject: 'debited' },
            { subject: 'credited' },
            { subject: 'transaction' },
            { subject: 'Credit Card' },
            { subject: 'Debit Card' },
            { subject: 'EMI' },
          ],
        },
        { uid: true }
      );

      if (!uids || uids.length === 0) {
        // Fallback: inspect last 20 messages from INBOX so recent bank formats with unusual wording are caught
        const allRecent = await client.search({ since }, { uid: true });
        uids = (allRecent || []).slice(-20);
      } else {
        uids = uids.slice(-maxResults);
      }

      if (uids.length > 0) {
        for await (const msg of client.fetch(uids, { uid: true, source: true }, { uid: true })) {
          const parsed = await simpleParser(msg.source);
          const rawBody =
            parsed.text || parserService.cleanHtmlToText(parsed.html || '') || '';
          const messageId =
            parsed.messageId || `imap-${conn.emailAddress}-${msg.uid}`;
          emails.push({
            id: messageId,
            from: parsed.from?.text || '',
            subject: parsed.subject || '',
            receivedAt: (parsed.date || new Date()).toISOString(),
            body: rawBody,
          });
        }
      }
    } finally {
      lock.release();
    }
    await client.logout();
  } catch (err) {
    try {
      client.close();
    } catch {
      // ignore
    }
    throw new AppError(
      `Failed to read Gmail inbox (${err.message})`,
      502,
      'GMAIL_IMAP_READ_FAILED'
    );
  }

  return emails.reverse();
}

/**
 * Fetches emails from connected Gmail (OAuth, IMAP, or demo mailbox), parses financial notifications,
 * flags duplicates already in DB, and optionally auto-imports when autoImport=true.
 */
async function syncAndPreviewEmails(userId, { autoImport = false, accountId = null } = {}) {
  const conn = await EmailConnection.findOne({ userId }).select(
    '+encryptedAccessToken +encryptedRefreshToken +encryptedAppPassword'
  );

  if (!conn || conn.status === 'disconnected') {
    throw new AppError(
      'Gmail is not connected. Connect via Gmail Read-Only IMAP or Google OAuth first.',
      400,
      'GMAIL_NOT_CONNECTED'
    );
  }

  let emails = [];
  if (conn.status === 'connected') {
    emails = await fetchGmailMessages(conn);
  } else if (conn.status === 'imap_connected') {
    emails = await fetchImapMessages(conn);
  } else {
    emails = SAMPLE_BANK_EMAILS;
  }

  const userAccounts = await Account.find({ userId, isActive: true });
  const fallbackAccount =
    (accountId && userAccounts.find((a) => a._id.toString() === accountId)) ||
    (conn.defaultAccountId &&
      userAccounts.find((a) => a._id.toString() === conn.defaultAccountId.toString())) ||
    userAccounts.find((a) => a.type === 'bank') ||
    userAccounts[0];

  const previews = [];
  const importedIds = [];
  let duplicateCount = 0;
  let invalidCount = 0;

  for (const email of emails) {
    const textToParse = `${email.subject || ''} ${email.body || ''}`.trim();
    const result = parserService.parseFinancialMessage(textToParse, {
      source: 'gmail',
      sourceRef: email.id,
      receivedAt: email.receivedAt,
    });

    if (!result.valid) {
      invalidCount += 1;
      previews.push({
        emailId: email.id,
        from: email.from,
        subject: email.subject,
        receivedAt: email.receivedAt,
        valid: false,
        error: result.error,
      });
      continue;
    }

    const existingDup = await Transaction.findOne({
      userId,
      dedupKey: result.parsed.dedupKey,
    });

    // Match account by last4 if available
    const matchedAccount =
      (result.parsed.accountRef &&
        userAccounts.find((a) => a.last4 === result.parsed.accountRef)) ||
      fallbackAccount;

    const previewItem = {
      emailId: email.id,
      from: email.from,
      subject: email.subject,
      receivedAt: email.receivedAt,
      valid: true,
      isDuplicate: Boolean(existingDup),
      suggestedAccountId: matchedAccount ? matchedAccount._id.toString() : null,
      suggestedAccountName: matchedAccount ? matchedAccount.name : null,
      parsed: result.parsed,
    };

    if (existingDup) {
      duplicateCount += 1;
    } else if (autoImport && matchedAccount) {
      const created = await transactionService.createTransaction(userId, {
        accountId: matchedAccount._id.toString(),
        type: result.parsed.type,
        category: result.parsed.category,
        amountPaise: result.parsed.amountPaise,
        merchant: result.parsed.merchant,
        description: result.parsed.description,
        paymentMethod: result.parsed.paymentMethod,
        source: 'gmail',
        sourceRef: email.id,
        dedupKey: result.parsed.dedupKey,
        rawText: result.parsed.rawText,
        occurredAt: result.parsed.occurredAt,
      });
      importedIds.push(created.transaction.id);
      previewItem.imported = true;
    }

    previews.push(previewItem);
  }

  conn.lastSyncedAt = new Date();
  conn.lastSyncSummary = `Scanned ${emails.length} emails: ${importedIds.length} imported, ${duplicateCount} duplicates, ${invalidCount} non-transaction.`;
  await conn.save();

  if (autoImport && importedIds.length > 0) {
    await ImportBatch.create({
      userId,
      source: 'gmail',
      totalRecords: emails.length,
      importedCount: importedIds.length,
      duplicateCount,
      invalidCount,
      transactionIds: importedIds,
      notes: conn.lastSyncSummary,
    });
  }

  return {
    connection: await getConnectionStatus(userId),
    emailsScanned: emails.length,
    importedCount: importedIds.length,
    duplicateCount,
    invalidCount,
    previews,
  };
}

module.exports = {
  getConnectionStatus,
  getAuthUrl,
  handleOAuthCallback,
  connectGmailImap,
  connectDemoMailbox,
  updatePreferences,
  disconnectGmail,
  syncAndPreviewEmails,
  SAMPLE_BANK_EMAILS,
};
