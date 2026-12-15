const express = require('express');
const accountService = require('../services/accountService');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { createAccountSchema, updateAccountSchema } = require('../validators/schemas');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();
router.use(requireAuth);

router.post(
  '/',
  validate(createAccountSchema),
  asyncHandler(async (req, res) => {
    const account = await accountService.createAccount(req.user.id, req.body);
    res.status(201).json({ success: true, data: { account } });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const includeInactive = req.query.includeInactive === 'true';
    const result = await accountService.listAccounts(req.user.id, {
      includeInactive,
      type: req.query.type,
    });
    res.json({ success: true, data: result });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const account = await accountService.getAccountById(req.user.id, req.params.id);
    res.json({ success: true, data: { account } });
  })
);

router.patch(
  '/:id',
  validate(updateAccountSchema),
  asyncHandler(async (req, res) => {
    const account = await accountService.updateAccount(req.user.id, req.params.id, req.body);
    res.json({ success: true, data: { account } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const account = await accountService.deactivateAccount(req.user.id, req.params.id);
    res.json({ success: true, data: { account } });
  })
);

module.exports = router;
