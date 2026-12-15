const request = require('supertest');
const app = require('../src/app');

describe('Investment Portfolio Engine', () => {
  async function getAuthToken() {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Investor',
      email: `inv_${Date.now()}@example.com`,
      password: 'Password123',
    });
    return reg.body.data.accessToken;
  }

  test('calculates weighted-average cost, partial sale realized P/L, unrealized P/L, LTP, and dividends', async () => {
    const token = await getAuthToken();

    // Buy 10 shares at Rs. 100, current LTP Rs. 110
    const hRes = await request(app)
      .post('/api/v1/investments/holdings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        assetType: 'stock',
        symbol: 'INFY',
        name: 'Infosys Ltd',
        quantity: 10,
        buyPricePaise: 10000,
        ltpPaise: 11000,
      });
    expect(hRes.status).toBe(201);
    const holdingId = hRes.body.data.holding.id;

    // Buy 10 more shares at Rs. 200 -> weighted avg cost should be Rs. 150 (15000 paise)
    const buy2 = await request(app)
      .post('/api/v1/investments/trades')
      .set('Authorization', `Bearer ${token}`)
      .send({
        holdingId,
        tradeType: 'buy',
        quantity: 10,
        pricePaise: 20000,
      });
    expect(buy2.status).toBe(201);
    expect(buy2.body.data.holding.quantity).toBe(20);
    expect(buy2.body.data.holding.avgCostPaise).toBe(15000);

    // Partial sell 5 shares at Rs. 220 with Rs. 50 fee -> realized P/L = (5*220 - 5*150) - 50 = 300 Rs (30000 paise)
    const sell1 = await request(app)
      .post('/api/v1/investments/trades')
      .set('Authorization', `Bearer ${token}`)
      .send({
        holdingId,
        tradeType: 'sell',
        quantity: 5,
        pricePaise: 22000,
        feesPaise: 5000,
      });
    expect(sell1.status).toBe(201);
    expect(sell1.body.data.holding.quantity).toBe(15);
    expect(sell1.body.data.holding.realizedPnlPaise).toBe(30000);

    // Update LTP to Rs. 200 -> Market Value = 15 * 200 = 3000 Rs, Cost Basis = 15 * 150 = 2250 Rs -> Unrealized = +750 Rs (75000 paise)
    const ltpRes = await request(app)
      .post('/api/v1/investments/prices')
      .set('Authorization', `Bearer ${token}`)
      .send({ holdingId, ltpPaise: 20000 });
    expect(ltpRes.status).toBe(200);
    expect(ltpRes.body.data.holding.marketValuePaise).toBe(300000);
    expect(ltpRes.body.data.holding.unrealizedPnlPaise).toBe(75000);

    // Insufficient quantity check
    const badSell = await request(app)
      .post('/api/v1/investments/trades')
      .set('Authorization', `Bearer ${token}`)
      .send({
        holdingId,
        tradeType: 'sell',
        quantity: 100,
        pricePaise: 20000,
      });
    expect(badSell.status).toBe(400);

    // Dividend recording
    const divRes = await request(app)
      .post('/api/v1/investments/trades')
      .set('Authorization', `Bearer ${token}`)
      .send({
        holdingId,
        tradeType: 'dividend',
        totalAmountPaise: 45000,
      });
    expect(divRes.status).toBe(201);
    expect(divRes.body.data.holding.totalDividendsPaise).toBe(45000);
  });
});
