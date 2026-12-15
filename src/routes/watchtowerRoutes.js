const express = require('express');
const watchtowerService = require('../services/watchtowerService');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { reviewAlertSchema } = require('../validators/schemas');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const summary = await watchtowerService.getAlertSummary(req.user.id);
    res.json({ success: true, data: summary });
  })
);

router.get(
  '/alerts',
  asyncHandler(async (req, res) => {
    const alerts = await watchtowerService.listAlerts(req.user.id, req.query);
    res.json({ success: true, data: { alerts } });
  })
);

router.get(
  '/alerts/:id',
  asyncHandler(async (req, res) => {
    const alert = await watchtowerService.getAlertById(req.user.id, req.params.id);
    res.json({ success: true, data: { alert } });
  })
);

router.patch(
  '/alerts/:id/review',
  validate(reviewAlertSchema),
  asyncHandler(async (req, res) => {
    const result = await watchtowerService.reviewAlert(req.user.id, req.params.id, req.body);
    res.json({ success: true, data: result });
  })
);

module.exports = router;
