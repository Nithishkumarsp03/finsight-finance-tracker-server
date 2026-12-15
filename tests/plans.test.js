const request = require('supertest');
const app = require('../src/app');

describe('Spending Plans (/api/v1/plans)', () => {
  test('creates a plan with allocations, logs cash & card expenses, attaches & detaches', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Plan Tester',
        email: `plan_${Date.now()}@example.com`,
        password: 'Password123',
      });
    expect(reg.status).toBe(201);
    const token = reg.body.data.accessToken;

    const accList = await request(app)
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`);
    const cashAcc = accList.body.data.accounts.find((a) => a.type === 'cash');

    const cardRes = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Travel Card',
        type: 'credit_card',
        last4: '4422',
        balancePaise: 0,
        creditLimitPaise: 10000000,
      });
    const cardAcc = cardRes.body.data.account;

    // 1. Create a general spending plan
    const planRes = await request(app)
      .post('/api/v1/plans')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Home Repair Plan',
        purpose: 'home',
        status: 'active',
        startDate: '2026-12-10',
        endDate: '2026-12-20',
        totalBudgetPaise: 1000000, // 10,000
        cashReservePaise: 200000,
        allocations: [
          { label: 'Materials', category: 'Shopping', plannedPaise: 600000 },
          { label: 'Labor', category: 'Utilities', plannedPaise: 300000 },
        ],
      });
    expect(planRes.status).toBe(201);
    const planId = planRes.body.data.plan.id;
    expect(planRes.body.data.plan.unallocatedBufferPaise).toBe(100000);

    // 2. Log a cash spend & a card bill directly into the plan
    await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: cashAcc.id,
        type: 'expense',
        category: 'Utilities',
        amountPaise: 150000,
        merchant: 'Plumber',
        paymentMethod: 'cash',
        planId,
        planItemLabel: 'Labor',
        occurredAt: '2026-12-14',
      });

    await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: cardAcc.id,
        type: 'expense',
        category: 'Shopping',
        amountPaise: 400000,
        merchant: 'Hardware Store',
        paymentMethod: 'credit_card',
        planId,
        planItemLabel: 'Materials',
        occurredAt: '2026-12-14',
      });

    // 3. Create an untagged transaction inside the date window and attach it
    const untagged = await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId: cardAcc.id,
        type: 'expense',
        category: 'Food & Dining',
        amountPaise: 50000,
        merchant: 'Lunch',
        occurredAt: '2026-12-14',
      });
    const untaggedId = untagged.body.data.transaction.id;

    const detailBefore = await request(app)
      .get(`/api/v1/plans/${planId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detailBefore.status).toBe(200);
    expect(detailBefore.body.data.suggestedTransactions.some((t) => t.id === untaggedId)).toBe(true);

    const attachRes = await request(app)
      .post(`/api/v1/plans/${planId}/attach`)
      .set('Authorization', `Bearer ${token}`)
      .send({ transactionIds: [untaggedId] });
    expect(attachRes.status).toBe(200);
    expect(attachRes.body.data.attachedCount).toBe(1);

    const detailAfter = await request(app)
      .get(`/api/v1/plans/${planId}`)
      .set('Authorization', `Bearer ${token}`);
    const p = detailAfter.body.data.plan;
    expect(p.spentPaise).toBe(600000);
    expect(p.cashSpentPaise).toBe(150000);
    expect(p.cardBankSpentPaise).toBe(450000);
    expect(p.unplannedSpentPaise).toBe(50000);
    expect(p.remainingBudgetPaise).toBe(400000);

    // 4. Detach the transaction and verify it stays in main ledger
    const detachRes = await request(app)
      .delete(`/api/v1/plans/${planId}/transactions/${untaggedId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detachRes.status).toBe(200);

    const txCheck = await request(app)
      .get(`/api/v1/transactions/${untaggedId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(txCheck.status).toBe(200);
    expect(txCheck.body.data.transaction.planId).toBeNull();
  });
});
