const express = require('express');
const investmentService = require('../services/investmentService');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const {
  addHoldingSchema,
  recordTradeSchema,
  updatePriceSchema,
} = require('../validators/schemas');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

router.post(
  '/holdings',
  validate(addHoldingSchema),
  asyncHandler(async (req, res) => {
    const holding = await investmentService.addHolding(req.user.id, req.body);
    res.status(201).json({ success: true, data: { holding } });
  })
);

router.get(
  '/holdings',
  asyncHandler(async (req, res) => {
    const holdings = await investmentService.listHoldings(req.user.id, req.query);
    res.json({ success: true, data: { holdings } });
  })
);

router.get(
  '/holdings/:id',
  asyncHandler(async (req, res) => {
    const details = await investmentService.getHoldingById(req.user.id, req.params.id);
    res.json({ success: true, data: details });
  })
);

router.post(
  '/trades',
  validate(recordTradeSchema),
  asyncHandler(async (req, res) => {
    const result = await investmentService.recordTrade(req.user.id, req.body);
    res.status(201).json({ success: true, data: result });
  })
);

router.get(
  '/trades',
  asyncHandler(async (req, res) => {
    const trades = await investmentService.listTrades(req.user.id, req.query);
    res.json({ success: true, data: { trades } });
  })
);

router.get(
  '/portfolio',
  asyncHandler(async (req, res) => {
    const portfolio = await investmentService.getPortfolioSummary(req.user.id);
    res.json({ success: true, data: portfolio });
  })
);

router.get(
  '/performance',
  asyncHandler(async (req, res) => {
    const performance = await investmentService.getPerformanceData(req.user.id);
    res.json({ success: true, data: performance });
  })
);

router.post(
  '/prices',
  validate(updatePriceSchema),
  asyncHandler(async (req, res) => {
    const holding = await investmentService.updatePrice(req.user.id, req.body);
    res.json({ success: true, data: { holding } });
  })
);

module.exports = router;
