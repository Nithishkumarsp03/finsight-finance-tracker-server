const express = require('express');
const dashboardService = require('../services/dashboardService');
const investmentService = require('../services/investmentService');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const overview = await dashboardService.getOverview(req.user.id, req.query);
    res.json({ success: true, data: overview });
  })
);

router.get(
  '/cash-flow',
  asyncHandler(async (req, res) => {
    const cashFlow = await dashboardService.getCashFlow(req.user.id, req.query);
    res.json({ success: true, data: { cashFlow } });
  })
);

router.get(
  '/expense-breakdown',
  asyncHandler(async (req, res) => {
    const breakdown = await dashboardService.getExpenseBreakdown(req.user.id, req.query);
    res.json({ success: true, data: breakdown });
  })
);

router.get(
  '/investment-summary',
  asyncHandler(async (req, res) => {
    const portfolio = await investmentService.getPortfolioSummary(req.user.id);
    res.json({ success: true, data: portfolio });
  })
);

module.exports = router;
