const express = require('express');
const budgetService = require('../services/budgetService');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { upsertBudgetSchema } = require('../validators/schemas');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const budgets = await budgetService.listBudgetsWithProgress(req.user.id, req.query.month);
    res.json({ success: true, data: { budgets } });
  })
);

router.put(
  '/',
  validate(upsertBudgetSchema),
  asyncHandler(async (req, res) => {
    const budget = await budgetService.upsertBudget(req.user.id, req.body);
    res.json({ success: true, data: { budget } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await budgetService.deleteBudget(req.user.id, req.params.id);
    res.json({ success: true, data: result });
  })
);

module.exports = router;
