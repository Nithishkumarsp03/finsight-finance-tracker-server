const express = require('express');
const dueService = require('../services/dueService');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { createDueSchema } = require('../validators/schemas');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const dues = await dueService.listDues(req.user.id, req.query);
    res.json({ success: true, data: { dues } });
  })
);

router.post(
  '/',
  validate(createDueSchema),
  asyncHandler(async (req, res) => {
    const due = await dueService.createDue(req.user.id, req.body);
    res.status(201).json({ success: true, data: { due } });
  })
);

router.post(
  '/:id/pay',
  asyncHandler(async (req, res) => {
    const result = await dueService.payDue(req.user.id, req.params.id, req.body || {});
    res.json({ success: true, data: result });
  })
);

router.patch(
  '/:id',
  validate(createDueSchema.partial()),
  asyncHandler(async (req, res) => {
    const due = await dueService.updateDue(req.user.id, req.params.id, req.body);
    res.json({ success: true, data: { due } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await dueService.deleteDue(req.user.id, req.params.id);
    res.json({ success: true, data: result });
  })
);

module.exports = router;
