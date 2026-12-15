const Holding = require('../models/Holding');
const InvestmentTransaction = require('../models/InvestmentTransaction');
const PriceHistory = require('../models/PriceHistory');
const { AppError } = require('../utils/errors');

function computeHoldingMetrics(h) {
  const doc = h.toObject ? h.toObject() : h;
  const quantity = Number(doc.quantity || 0);
  const avgCostPaise = Number(doc.avgCostPaise || 0);
  const totalCostPaise = Number(doc.totalCostPaise || 0);
  const ltpPaise = Number(doc.ltpPaise || 0);
  const marketValuePaise = Math.round(quantity * ltpPaise);
  const unrealizedPnlPaise = marketValuePaise - totalCostPaise;
  const unrealizedPnlPercent =
    totalCostPaise > 0 ? Number(((unrealizedPnlPaise / totalCostPaise) * 100).toFixed(2)) : 0;

  return {
    id: doc._id.toString(),
    assetType: doc.assetType,
    symbol: doc.symbol,
    name: doc.name,
    exchange: doc.exchange || 'NSE',
    quantity,
    avgCostPaise,
    totalCostPaise,
    ltpPaise,
    marketValuePaise,
    unrealizedPnlPaise,
    unrealizedPnlPercent,
    realizedPnlPaise: doc.realizedPnlPaise || 0,
    totalDividendsPaise: doc.totalDividendsPaise || 0,
    priceSource: doc.priceSource || 'manual',
    lastPriceUpdatedAt: doc.lastPriceUpdatedAt,
    createdAt: doc.createdAt,
  };
}

async function addHolding(userId, data) {
  const symbol = data.symbol.trim().toUpperCase();
  const existing = await Holding.findOne({ userId, symbol, assetType: data.assetType });
  if (existing) {
    throw new AppError(
      `Holding ${symbol} (${data.assetType}) already exists. Record a buy/sell trade instead.`,
      409,
      'HOLDING_EXISTS'
    );
  }

  const initialQty = Number(data.quantity || 0);
  const buyPricePaise = Number(data.buyPricePaise || 0);
  const ltpPaise = data.ltpPaise !== undefined && data.ltpPaise > 0 ? Number(data.ltpPaise) : buyPricePaise;
  const feesPaise = Number(data.feesPaise || 0);

  const totalCostPaise = Math.round(initialQty * buyPricePaise) + (initialQty > 0 ? feesPaise : 0);
  const avgCostPaise = initialQty > 0 ? Math.round(totalCostPaise / initialQty) : 0;

  const holding = await Holding.create({
    userId,
    assetType: data.assetType,
    symbol,
    name: data.name.trim(),
    exchange: data.exchange || 'NSE',
    quantity: initialQty,
    avgCostPaise,
    totalCostPaise,
    ltpPaise,
    priceSource: data.priceSource || 'manual',
    lastPriceUpdatedAt: new Date(),
  });

  if (initialQty > 0) {
    await InvestmentTransaction.create({
      userId,
      holdingId: holding._id,
      tradeType: 'buy',
      quantity: initialQty,
      pricePaise: buyPricePaise,
      feesPaise,
      totalAmountPaise: totalCostPaise,
      notes: data.notes || 'Initial holding entry',
      tradedAt: data.tradedAt ? new Date(data.tradedAt) : new Date(),
    });
  }

  if (ltpPaise > 0) {
    await PriceHistory.create({
      userId,
      holdingId: holding._id,
      pricePaise: ltpPaise,
      source: data.priceSource || 'manual',
    });
  }

  return computeHoldingMetrics(holding);
}

async function listHoldings(userId, { assetType } = {}) {
  const filter = { userId };
  if (assetType) filter.assetType = assetType;
  const holdings = await Holding.find(filter).sort({ symbol: 1 });
  return holdings.map(computeHoldingMetrics);
}

async function getHoldingById(userId, holdingId) {
  const holding = await Holding.findOne({ _id: holdingId, userId });
  if (!holding) {
    throw new AppError('Holding not found', 404, 'HOLDING_NOT_FOUND');
  }

  const [trades, priceHistory] = await Promise.all([
    InvestmentTransaction.find({ userId, holdingId: holding._id }).sort({ tradedAt: -1 }),
    PriceHistory.find({ userId, holdingId: holding._id }).sort({ recordedAt: -1 }).limit(30),
  ]);

  return {
    holding: computeHoldingMetrics(holding),
    trades: trades.map((t) => ({
      id: t._id.toString(),
      tradeType: t.tradeType,
      quantity: t.quantity,
      pricePaise: t.pricePaise,
      feesPaise: t.feesPaise,
      totalAmountPaise: t.totalAmountPaise,
      realizedPnlPaise: t.realizedPnlPaise,
      notes: t.notes,
      tradedAt: t.tradedAt,
    })),
    priceHistory: priceHistory.map((p) => ({
      id: p._id.toString(),
      pricePaise: p.pricePaise,
      source: p.source,
      recordedAt: p.recordedAt,
    })),
  };
}

async function recordTrade(userId, data) {
  const holding = await Holding.findOne({ _id: data.holdingId, userId });
  if (!holding) {
    throw new AppError('Holding not found', 404, 'HOLDING_NOT_FOUND');
  }

  const qty = Number(data.quantity || 0);
  const pricePaise = Number(data.pricePaise || 0);
  const feesPaise = Number(data.feesPaise || 0);
  const tradedAt = data.tradedAt ? new Date(data.tradedAt) : new Date();

  let realizedPnlPaise = 0;
  let totalAmountPaise = 0;

  if (data.tradeType === 'buy') {
    if (qty <= 0 || pricePaise <= 0) {
      throw new AppError('Buy quantity and price must be positive', 400, 'INVALID_TRADE');
    }
    const purchaseCostPaise = Math.round(qty * pricePaise) + feesPaise;
    totalAmountPaise = purchaseCostPaise;

    const newTotalQty = holding.quantity + qty;
    const newTotalCost = holding.totalCostPaise + purchaseCostPaise;
    holding.quantity = newTotalQty;
    holding.totalCostPaise = newTotalCost;
    holding.avgCostPaise = newTotalQty > 0 ? Math.round(newTotalCost / newTotalQty) : 0;

    if (data.ltpPaise && data.ltpPaise > 0) {
      holding.ltpPaise = data.ltpPaise;
      holding.lastPriceUpdatedAt = new Date();
    } else if (holding.ltpPaise === 0) {
      holding.ltpPaise = pricePaise;
      holding.lastPriceUpdatedAt = new Date();
    }
  } else if (data.tradeType === 'sell') {
    if (qty <= 0 || pricePaise <= 0) {
      throw new AppError('Sell quantity and price must be positive', 400, 'INVALID_TRADE');
    }
    if (qty > holding.quantity) {
      throw new AppError(
        `Insufficient quantity to sell: requested ${qty}, available ${holding.quantity}`,
        400,
        'INSUFFICIENT_QUANTITY'
      );
    }

    const saleProceedsPaise = Math.round(qty * pricePaise);
    const soldCostBasisPaise = Math.round(qty * holding.avgCostPaise);
    realizedPnlPaise = saleProceedsPaise - soldCostBasisPaise - feesPaise;
    totalAmountPaise = Math.max(0, saleProceedsPaise - feesPaise);

    holding.quantity = Number((holding.quantity - qty).toFixed(6));
    holding.totalCostPaise =
      holding.quantity > 0 ? Math.max(0, holding.totalCostPaise - soldCostBasisPaise) : 0;
    if (holding.quantity === 0) {
      holding.avgCostPaise = 0;
    }
    holding.realizedPnlPaise += realizedPnlPaise;
  } else if (data.tradeType === 'dividend') {
    const dividendPaise = Number(data.totalAmountPaise || pricePaise || 0);
    if (dividendPaise <= 0) {
      throw new AppError('Dividend amount must be positive', 400, 'INVALID_DIVIDEND');
    }
    totalAmountPaise = dividendPaise;
    holding.totalDividendsPaise += dividendPaise;
  } else {
    throw new AppError('Unsupported tradeType', 400, 'INVALID_TRADE_TYPE');
  }

  await holding.save();

  const trade = await InvestmentTransaction.create({
    userId,
    holdingId: holding._id,
    tradeType: data.tradeType,
    quantity: data.tradeType === 'dividend' ? 0 : qty,
    pricePaise: data.tradeType === 'dividend' ? totalAmountPaise : pricePaise,
    feesPaise,
    totalAmountPaise,
    realizedPnlPaise,
    accountId: data.accountId || null,
    notes: data.notes || '',
    tradedAt,
  });

  return {
    holding: computeHoldingMetrics(holding),
    trade: {
      id: trade._id.toString(),
      tradeType: trade.tradeType,
      quantity: trade.quantity,
      pricePaise: trade.pricePaise,
      feesPaise: trade.feesPaise,
      totalAmountPaise: trade.totalAmountPaise,
      realizedPnlPaise: trade.realizedPnlPaise,
      notes: trade.notes,
      tradedAt: trade.tradedAt,
    },
  };
}

async function listTrades(userId, { holdingId, tradeType } = {}) {
  const filter = { userId };
  if (holdingId) filter.holdingId = holdingId;
  if (tradeType) filter.tradeType = tradeType;

  const trades = await InvestmentTransaction.find(filter)
    .populate('holdingId', 'symbol name assetType')
    .sort({ tradedAt: -1 })
    .limit(100);

  return trades.map((t) => ({
    id: t._id.toString(),
    holdingId: t.holdingId?._id?.toString() || t.holdingId?.toString(),
    symbol: t.holdingId?.symbol || '',
    holdingName: t.holdingId?.name || '',
    assetType: t.holdingId?.assetType || '',
    tradeType: t.tradeType,
    quantity: t.quantity,
    pricePaise: t.pricePaise,
    feesPaise: t.feesPaise,
    totalAmountPaise: t.totalAmountPaise,
    realizedPnlPaise: t.realizedPnlPaise,
    notes: t.notes,
    tradedAt: t.tradedAt,
  }));
}

async function updatePrice(userId, { holdingId, ltpPaise, source = 'manual' }) {
  const holding = await Holding.findOne({ _id: holdingId, userId });
  if (!holding) {
    throw new AppError('Holding not found', 404, 'HOLDING_NOT_FOUND');
  }

  holding.ltpPaise = ltpPaise;
  holding.priceSource = source;
  holding.lastPriceUpdatedAt = new Date();
  await holding.save();

  await PriceHistory.create({
    userId,
    holdingId: holding._id,
    pricePaise: ltpPaise,
    source,
  });

  return computeHoldingMetrics(holding);
}

async function getPortfolioSummary(userId) {
  const holdings = await listHoldings(userId);

  let totalInvestedPaise = 0;
  let currentValuePaise = 0;
  let unrealizedPnlPaise = 0;
  let realizedPnlPaise = 0;
  let totalDividendsPaise = 0;

  const byAssetType = {
    stock: { assetType: 'stock', count: 0, investedPaise: 0, marketValuePaise: 0 },
    mutual_fund: { assetType: 'mutual_fund', count: 0, investedPaise: 0, marketValuePaise: 0 },
    etf: { assetType: 'etf', count: 0, investedPaise: 0, marketValuePaise: 0 },
  };

  for (const h of holdings) {
    totalInvestedPaise += h.totalCostPaise;
    currentValuePaise += h.marketValuePaise;
    unrealizedPnlPaise += h.unrealizedPnlPaise;
    realizedPnlPaise += h.realizedPnlPaise;
    totalDividendsPaise += h.totalDividendsPaise;

    if (byAssetType[h.assetType]) {
      byAssetType[h.assetType].count += 1;
      byAssetType[h.assetType].investedPaise += h.totalCostPaise;
      byAssetType[h.assetType].marketValuePaise += h.marketValuePaise;
    }
  }

  const totalReturnPercent =
    totalInvestedPaise > 0
      ? Number(((unrealizedPnlPaise / totalInvestedPaise) * 100).toFixed(2))
      : 0;

  return {
    holdingsCount: holdings.length,
    totalInvestedPaise,
    currentValuePaise,
    unrealizedPnlPaise,
    realizedPnlPaise,
    totalDividendsPaise,
    totalReturnPercent,
    allocation: Object.values(byAssetType),
    holdings,
  };
}

async function getPerformanceData(userId) {
  const [summary, trades] = await Promise.all([
    getPortfolioSummary(userId),
    listTrades(userId),
  ]);

  const byHolding = summary.holdings.map((h) => ({
    symbol: h.symbol,
    name: h.name,
    assetType: h.assetType,
    investedPaise: h.totalCostPaise,
    marketValuePaise: h.marketValuePaise,
    unrealizedPnlPaise: h.unrealizedPnlPaise,
    realizedPnlPaise: h.realizedPnlPaise,
    returnPercent: h.unrealizedPnlPercent,
  }));

  return {
    summary: {
      totalInvestedPaise: summary.totalInvestedPaise,
      currentValuePaise: summary.currentValuePaise,
      unrealizedPnlPaise: summary.unrealizedPnlPaise,
      realizedPnlPaise: summary.realizedPnlPaise,
      totalDividendsPaise: summary.totalDividendsPaise,
      totalReturnPercent: summary.totalReturnPercent,
    },
    byHolding,
    recentTrades: trades.slice(0, 10),
  };
}

module.exports = {
  addHolding,
  listHoldings,
  getHoldingById,
  recordTrade,
  listTrades,
  updatePrice,
  getPortfolioSummary,
  getPerformanceData,
  computeHoldingMetrics,
};
