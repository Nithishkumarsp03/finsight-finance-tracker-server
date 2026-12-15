const request = require('supertest');
const app = require('../src/app');

describe('Authentication & Data Isolation', () => {
  test('registers user, provisions default Cash Wallet, rejects duplicate email', async () => {
    const res1 = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'Password123',
    });

    expect(res1.status).toBe(201);
    expect(res1.body.success).toBe(true);
    expect(res1.body.data.accessToken).toBeTruthy();
    expect(res1.body.data.user.email).toBe('alice@example.com');

    // Default Cash Wallet should exist
    const accRes = await request(app)
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${res1.body.data.accessToken}`);
    expect(accRes.status).toBe(200);
    expect(accRes.body.data.accounts.some((a) => a.type === 'cash')).toBe(true);

    // Duplicate email rejected
    const res2 = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice 2',
      email: 'alice@example.com',
      password: 'Password123',
    });
    expect(res2.status).toBe(409);
  });

  test('rejects invalid password and unauthenticated requests', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Bob',
      email: 'bob@example.com',
      password: 'CorrectPassword',
    });

    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@example.com',
      password: 'WrongPassword',
    });
    expect(badLogin.status).toBe(401);

    const noAuth = await request(app).get('/api/v1/accounts');
    expect(noAuth.status).toBe(401);
  });

  test('prevents cross-user access to accounts and transactions', async () => {
    const u1 = await request(app).post('/api/v1/auth/register').send({
      name: 'User One',
      email: 'u1@example.com',
      password: 'Password123',
    });
    const u2 = await request(app).post('/api/v1/auth/register').send({
      name: 'User Two',
      email: 'u2@example.com',
      password: 'Password123',
    });

    const token1 = u1.body.data.accessToken;
    const token2 = u2.body.data.accessToken;

    const accRes = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${token1}`)
      .send({ name: 'U1 Secret Card', type: 'credit_card', creditLimitPaise: 5000000 });

    const u1AccountId = accRes.body.data.account.id;

    const crossRead = await request(app)
      .get(`/api/v1/accounts/${u1AccountId}`)
      .set('Authorization', `Bearer ${token2}`);
    expect(crossRead.status).toBe(404);
  });
});
