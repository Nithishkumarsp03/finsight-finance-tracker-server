const express = require('express');
const planService = require('../services/planService');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const {
  createPlanSchema,
  updatePlanSchema,
  attachPlanTransactionsSchema,
  uploadPlanBillSchema,
} = require('../validators/schemas');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const plans = await planService.listPlans(req.user.id, req.query);
    res.json({ success: true, data: { plans } });
  })
);

router.post(
  '/',
  validate(createPlanSchema),
  asyncHandler(async (req, res) => {
    const plan = await planService.createPlan(req.user.id, req.body);
    res.status(201).json({ success: true, data: { plan } });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const detail = await planService.getPlanDetail(req.user.id, req.params.id);
    res.json({ success: true, data: detail });
  })
);

router.patch(
  '/:id',
  validate(updatePlanSchema),
  asyncHandler(async (req, res) => {
    const plan = await planService.updatePlan(req.user.id, req.params.id, req.body);
    res.json({ success: true, data: { plan } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await planService.deletePlan(req.user.id, req.params.id);
    res.json({ success: true, data: result });
  })
);

router.post(
  '/:id/attach',
  validate(attachPlanTransactionsSchema),
  asyncHandler(async (req, res) => {
    const result = await planService.attachTransactions(
      req.user.id,
      req.params.id,
      req.body.transactionIds,
      req.body.planItemLabel
    );
    res.json({ success: true, data: result });
  })
);

router.delete(
  '/:id/transactions/:txId',
  asyncHandler(async (req, res) => {
    const result = await planService.detachTransaction(
      req.user.id,
      req.params.id,
      req.params.txId
    );
    res.json({ success: true, data: result });
  })
);

router.post(
  '/:id/bills',
  validate(uploadPlanBillSchema),
  asyncHandler(async (req, res) => {
    const bill = await planService.uploadPlanBill(req.user.id, req.params.id, req.body);
    res.status(201).json({ success: true, data: { bill } });
  })
);

router.get(
  '/:id/bills/:billId/view',
  asyncHandler(async (req, res) => {
    const file = await planService.viewPlanBill(
      req.user.id,
      req.params.id,
      req.params.billId
    );
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${file.fileName.replace(/"/g, '')}"`
    );
    res.send(file.buffer);
  })
);

router.delete(
  '/:id/bills/:billId',
  asyncHandler(async (req, res) => {
    const result = await planService.deletePlanBill(
      req.user.id,
      req.params.id,
      req.params.billId
    );
    res.json({ success: true, data: result });
  })
);

module.exports = router;
