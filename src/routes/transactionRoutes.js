const express = require('express');
const transactionService = require('../services/transactionService');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { createTransactionSchema, updateTransactionSchema } = require('../validators/schemas');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const summary = await transactionService.getTransactionSummary(req.user.id, req.query);
    res.json({ success: true, data: summary });
  })
);

router.post(
  '/',
  validate(createTransactionSchema),
  asyncHandler(async (req, res) => {
    const result = await transactionService.createTransaction(req.user.id, req.body);
    res.status(201).json({ success: true, data: result });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await transactionService.listTransactions(req.user.id, req.query);
    res.json({ success: true, data: result });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const transaction = await transactionService.getTransactionById(req.user.id, req.params.id);
    res.json({ success: true, data: { transaction } });
  })
);

router.patch(
  '/:id',
  validate(updateTransactionSchema),
  asyncHandler(async (req, res) => {
    const transaction = await transactionService.updateTransaction(
      req.user.id,
      req.params.id,
      req.body
    );
    res.json({ success: true, data: { transaction } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await transactionService.deleteTransaction(req.user.id, req.params.id);
    res.json({ success: true, data: result });
  })
);

module.exports = router;
