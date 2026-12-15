const request = require('supertest');
const app = require('../src/app');

async function setupUserAndAccounts() {
  const reg = await request(app).post('/api/v1/auth/register').send({
    name: 'Test User',
    email: `tx_${Date.now()}@example.com`,
    password: 'Password123',
  });
  const token = reg.body.data.accessToken;

  const list = await request(app)
    .get('/api/v1/accounts')
    .set('Authorization', `Bearer ${token}`);
  const cashAcc = list.body.data.accounts.find((a) => a.type === 'cash');

  const bankRes = await request(app)
    .post('/api/v1/accounts')
    .set('Authorization', `Bearer ${token}`)
    .send({
      name: 'HDFC Bank',
      type: 'bank',
      last4: '1234',
      balancePaise: 5000000,
    });
  const bankAcc = bankRes.body.data.account;

  const cardRes = await request(app)
    .post('/api/v1/accounts')
    .set('Authorization', `Bearer ${token}`)
    .send({
      name: 'Axis Credit Card',
      type: 'credit_card',
      last4: '8821',
      balancePaise: 0,
      creditLimitPaise: 10000000,
    });
  const cardAcc = cardRes.body.data.account;

  return { token, cashAcc, bankAcc, cardAcc };
}

describe('Transactions, Cash Wallet & Multi-source Imports', () => {
  test('tracks ATM cash transfer from bank to Cash Wallet and cash expenses', async () => {
    const { token, cashAcc, bankAcc } = await setupUserAndAccounts();

    // Transfer Rs. 2,000 from bank to cash
    const transfer = await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: bankAcc.id,
        toAccountId: cashAcc.id,
        type: 'transfer',
        category: 'Cash Withdrawal',
        amountPaise: 200000,
        merchant: 'ATM Withdrawal',
      });
    expect(transfer.status).toBe(201);

    // Spend Rs. 350 in cash
    const cashSpend = await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: cashAcc.id,
        type: 'expense',
        category: 'Transport',
        amountPaise: 35000,
        merchant: 'Auto Rickshaw',
      });
    expect(cashSpend.status).toBe(201);

    const accs = await request(app)
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`);
    expect(accs.body.data.summary.cashBalancePaise).toBe(165000); // Rs. 1,650
    expect(accs.body.data.summary.bankBalancePaise).toBe(4800000); // Rs. 48,000
  });

  test('parses SMS debit, SMS credit, rejects invalid SMS, and prevents duplicate imports', async () => {
    const { token, bankAcc } = await setupUserAndAccounts();

    const smsDebit = await request(app)
      .post('/api/v1/imports/parse-sms')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: 'Rs. 2,499.00 debited from A/c XX1234 on 14-12-2026 at AMAZON.',
        accountId: bankAcc.id,
        save: true,
      });
    expect(smsDebit.status).toBe(201);
    expect(smsDebit.body.data.transaction.amountPaise).toBe(249900);
    expect(smsDebit.body.data.transaction.type).toBe('expense');
    expect(smsDebit.body.data.transaction.category).toBe('Shopping');

    // Duplicate SMS blocked
    const smsDup = await request(app)
      .post('/api/v1/imports/parse-sms')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: 'Rs. 2,499.00 debited from A/c XX1234 on 14-12-2026 at AMAZON.',
        accountId: bankAcc.id,
        save: true,
      });
    expect(smsDup.status).toBe(409);

    // SMS credit
    const smsCredit = await request(app)
      .post('/api/v1/imports/parse-sms')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: 'INR 45,000.00 credited to A/c XX1234 on 10-12-2026 for Salary.',
        accountId: bankAcc.id,
        save: true,
      });
    expect(smsCredit.status).toBe(201);
    expect(smsCredit.body.data.transaction.type).toBe('income');

    // Invalid SMS
    const badSms = await request(app)
      .post('/api/v1/imports/parse-sms')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: 'Hey call me back when free!',
      });
    expect(badSms.status).toBe(400);
  });

  test('previews and confirms CSV import with duplicate detection', async () => {
    const { token, bankAcc } = await setupUserAndAccounts();
    const csvText = [
      'Date,Description,Amount,Type',
      '2026-12-01,Uber Ride Office,450.00,Debit',
      '2026-12-02,House Rent,18000.00,Debit',
    ].join('\n');

    const preview = await request(app)
      .post('/api/v1/imports/csv/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({ csvText, accountId: bankAcc.id });
    expect(preview.status).toBe(200);
    expect(preview.body.data.validCount).toBe(2);

    const recordsToConfirm = preview.body.data.rows.map((r) => r.parsed);
    const confirm1 = await request(app)
      .post('/api/v1/imports/csv/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ accountId: bankAcc.id, records: recordsToConfirm });
    expect(confirm1.status).toBe(201);
    expect(confirm1.body.data.importedCount).toBe(2);

    // Second preview should detect both as duplicates
    const preview2 = await request(app)
      .post('/api/v1/imports/csv/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({ csvText, accountId: bankAcc.id });
    expect(preview2.body.data.duplicateCount).toBe(2);
  });

  test('connects read-only demo Gmail mailbox and syncs sample bank emails', async () => {
    const { token, bankAcc } = await setupUserAndAccounts();

    const connect = await request(app)
      .post('/api/v1/imports/gmail/demo-connect')
      .set('Authorization', `Bearer ${token}`)
      .send({ emailAddress: 'nithish@gmail.com', defaultAccountId: bankAcc.id });
    expect(connect.status).toBe(200);
    expect(connect.body.data.status).toBe('demo_connected');

    const sync = await request(app)
      .post('/api/v1/imports/gmail/sync')
      .set('Authorization', `Bearer ${token}`)
      .send({ autoImport: true, accountId: bankAcc.id });
    expect(sync.status).toBe(200);
    expect(sync.body.data.importedCount).toBe(5);
  });

  test('parses batch SMS messages and filters dashboard overview month-wise and day-wise', async () => {
    const { token, bankAcc } = await setupUserAndAccounts();
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);

    const batchRes = await request(app)
      .post('/api/v1/imports/parse-sms-batch')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: bankAcc.id,
        save: true,
        messages: [
          `Rs. 500.00 debited from A/c XX1234 on ${today} at UBER.`,
          `INR 2,000.00 credited to A/c XX1234 on ${today} for Freelance.`,
        ],
      });
    expect(batchRes.status).toBe(201);
    expect(batchRes.body.data.importedCount).toBe(2);

    const dayOv = await request(app)
      .get(`/api/v1/dashboard/overview?granularity=day&date=${today}`)
      .set('Authorization', `Bearer ${token}`);
    expect(dayOv.status).toBe(200);
    expect(dayOv.body.data.monthlyExpensePaise).toBe(50000);
    expect(dayOv.body.data.monthlyIncomePaise).toBe(200000);

    const dayFlow = await request(app)
      .get(`/api/v1/dashboard/cash-flow?granularity=day&month=${month}`)
      .set('Authorization', `Bearer ${token}`);
    expect(dayFlow.status).toBe(200);
    expect(dayFlow.body.data.cashFlow.length).toBeGreaterThanOrEqual(28);
  });
});
