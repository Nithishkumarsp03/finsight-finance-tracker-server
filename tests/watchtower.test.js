const request = require('supertest');
const app = require('../src/app');

describe('Watchtower Anomaly Detection & Dues', () => {
  async function setup() {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Watcher',
      email: `wt_${Date.now()}@example.com`,
      password: 'Password123',
    });
    const token = reg.body.data.accessToken;
    const accRes = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Main Bank', type: 'bank', balancePaise: 10000000 });
    return { token, accountId: accRes.body.data.account.id };
  }

  test('detects high_amount, possible_duplicate, unknown_merchant, and supports review decision', async () => {
    const { token, accountId } = await setup();

    // Seed 3 known merchant transactions so unknown_merchant activates
    for (let i = 0; i < 3; i += 1) {
      await request(app)
        .post('/api/v1/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          accountId,
          type: 'expense',
          category: 'Food & Dining',
          amountPaise: 25000,
          merchant: 'Known Cafe',
          occurredAt: new Date(Date.now() - (i + 3) * 86400000).toISOString(),
        });
    }

    // High amount + unknown merchant transaction
    await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId,
        type: 'expense',
        category: 'Shopping',
        amountPaise: 1500000, // Rs. 15,000 >= default 10,000 threshold
        merchant: 'Mystery Store',
      });

    // Potential duplicate within 24h
    await request(app)
      .post('/api/v1/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountId,
        type: 'expense',
        category: 'Shopping',
        amountPaise: 1500000,
        merchant: 'Mystery Store',
      });

    const alertsRes = await request(app)
      .get('/api/v1/watchtower/alerts')
      .set('Authorization', `Bearer ${token}`);
    expect(alertsRes.status).toBe(200);
    const rules = alertsRes.body.data.alerts.map((a) => a.rule);
    expect(rules).toContain('high_amount');
    expect(rules).toContain('unknown_merchant');
    expect(rules).toContain('possible_duplicate');

    const firstAlertId = alertsRes.body.data.alerts[0].id;
    const reviewRes = await request(app)
      .patch(`/api/v1/watchtower/alerts/${firstAlertId}/review`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'flagged', notes: 'Investigating duplicate charge' });
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.data.alert.reviewStatus).toBe('flagged');
    expect(reviewRes.body.data.alert.reviews.length).toBe(1);
  });

  test('creates and pays a loan EMI due, reducing loan balance and creating expense/transfer', async () => {
    const { token, accountId } = await setup();

    const loanRes = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Car Loan', type: 'loan', balancePaise: 5000000 });
    const loanId = loanRes.body.data.account.id;

    const dueRes = await request(app)
      .post('/api/v1/dues')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Car Loan EMI',
        dueType: 'loan_emi',
        category: 'Loan EMI / Due',
        amountPaise: 500000,
        dueDate: new Date().toISOString(),
        frequency: 'monthly',
        accountId,
        linkedLoanOrCardId: loanId,
      });
    expect(dueRes.status).toBe(201);

    const payRes = await request(app)
      .post(`/api/v1/dues/${dueRes.body.data.due.id}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ accountId });
    expect(payRes.status).toBe(200);

    const loanCheck = await request(app)
      .get(`/api/v1/accounts/${loanId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(loanCheck.body.data.account.balancePaise).toBe(4500000);
  });
});
