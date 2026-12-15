const express = require('express');
const rateLimit = require('express-rate-limit');
const authService = require('../services/authService');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const {
  registerSchema,
  loginSchema,
  watchtowerConfigSchema,
  financePreferencesSchema,
  updateProfileSchema,
  changePasswordSchema,
} = require('../validators/schemas');
const { asyncHandler } = require('../utils/asyncHandler');
const env = require('../config/env');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.nodeEnv === 'test' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many auth attempts, please try again later.' },
  },
});

function getRefreshCookieOptions(req) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isHttps = req.secure || forwardedProto === 'https';
  return {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/api/v1/auth',
  };
}

function setRefreshCookie(req, res, token) {
  res.cookie('refreshToken', token, {
    ...getRefreshCookieOptions(req),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

router.post(
  '/register',
  authLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { user, accessToken, refreshToken } = await authService.register(req.body);
    setRefreshCookie(req, res, refreshToken);
    res.status(201).json({ success: true, data: { user, accessToken } });
  })
);

router.post(
  '/login',
  authLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { user, accessToken, refreshToken } = await authService.login(req.body);
    setRefreshCookie(req, res, refreshToken);
    res.json({ success: true, data: { user, accessToken } });
  })
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.refreshToken || req.body?.refreshToken;
    const { user, accessToken, refreshToken } = await authService.refresh(token);
    setRefreshCookie(req, res, refreshToken);
    res.json({ success: true, data: { user, accessToken } });
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.refreshToken || req.body?.refreshToken;
    // Try extracting user if bearer header present
    const authHeader = req.headers.authorization || req.headers['x-finsight-auth'] || '';
    if (/^Bearer\s+/i.test(authHeader)) {
      try {
        const jwt = require('jsonwebtoken');
        const payload = jwt.verify(authHeader.replace(/^Bearer\s+/i, '').trim(), env.jwtAccessSecret);
        await authService.logout(payload.sub, token);
      } catch {
        // Ignore expired token on logout
      }
    }
    res.clearCookie('refreshToken', getRefreshCookieOptions(req));
    res.json({ success: true, data: { loggedOut: true } });
  })
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await authService.getCurrentUser(req.user.id);
    res.json({ success: true, data: { user } });
  })
);

router.patch(
  '/watchtower-config',
  requireAuth,
  validate(watchtowerConfigSchema),
  asyncHandler(async (req, res) => {
    const user = await authService.updateWatchtowerConfig(req.user.id, req.body);
    res.json({ success: true, data: { user } });
  })
);

router.patch(
  '/preferences',
  requireAuth,
  validate(financePreferencesSchema),
  asyncHandler(async (req, res) => {
    const user = await authService.updateFinancePreferences(req.user.id, req.body);
    res.json({ success: true, data: { user } });
  })
);

router.patch(
  '/profile',
  requireAuth,
  validate(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const user = await authService.updateProfile(req.user.id, req.body);
    res.json({ success: true, data: { user } });
  })
);

router.patch(
  '/password',
  requireAuth,
  validate(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.changePassword(req.user.id, req.body);
    res.json({ success: true, data: result });
  })
);

module.exports = router;
