const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const Account = require('../models/Account');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signAccessToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), email: user.email },
    env.jwtAccessSecret,
    { expiresIn: env.jwtAccessExpiresIn }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), jti: crypto.randomUUID() },
    env.jwtRefreshSecret,
    { expiresIn: env.jwtRefreshExpiresIn }
  );
}

function sanitizeUser(user) {
  const fp = user.financePreferences?.toObject
    ? user.financePreferences.toObject()
    : user.financePreferences || {};
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    currency: fp.currency || user.currency || 'INR',
    financePreferences: {
      country: fp.country || 'IN',
      currency: fp.currency || user.currency || 'INR',
      numberFormat: fp.numberFormat || 'indian',
      paydayDay: fp.paydayDay || 1,
      fiscalYearStart: fp.fiscalYearStart || 'april',
      monthlySavingsGoalPaise: fp.monthlySavingsGoalPaise ?? 2000000,
      taxBracketPercent: fp.taxBracketPercent ?? 20,
      defaultPaymentMethod: fp.defaultPaymentMethod || 'upi',
    },
    watchtowerConfig: user.watchtowerConfig,
    onboardingCompleted: user.onboardingCompleted !== false,
    createdAt: user.createdAt,
  };
}

async function issueTokens(user) {
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  user.refreshTokens = (user.refreshTokens || [])
    .filter((rt) => rt.expiresAt && rt.expiresAt > new Date())
    .slice(-4);
  user.refreshTokens.push({ tokenHash: hashToken(refreshToken), expiresAt });
  await user.save();

  return { accessToken, refreshToken };
}

async function register({ name, email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
    onboardingCompleted: false,
  });

  // Provision a default Cash Wallet so users can track cash immediately out of the box
  await Account.create({
    userId: user._id,
    name: 'Cash Wallet',
    type: 'cash',
    institution: 'Cash in Hand',
    balancePaise: 0,
    notes: 'Default cash-in-hand wallet',
  });

  const tokens = await issueTokens(user);
  return { user: sanitizeUser(user), ...tokens };
}

async function login({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
  if (!user) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  const tokens = await issueTokens(user);
  return { user: sanitizeUser(user), ...tokens };
}

async function refresh(refreshToken) {
  if (!refreshToken) {
    throw new AppError('Refresh token is required', 401, 'NO_REFRESH_TOKEN');
  }

  let payload;
  try {
    payload = jwt.verify(refreshToken, env.jwtRefreshSecret);
  } catch {
    throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH_TOKEN');
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw new AppError('User not found', 401, 'USER_NOT_FOUND');
  }

  const tokenHash = hashToken(refreshToken);
  const idx = (user.refreshTokens || []).findIndex(
    (rt) => rt.tokenHash === tokenHash && rt.expiresAt > new Date()
  );
  if (idx === -1) {
    throw new AppError('Refresh token revoked or expired', 401, 'REVOKED_REFRESH_TOKEN');
  }

  // Rotate refresh token
  user.refreshTokens.splice(idx, 1);
  const tokens = await issueTokens(user);
  return { user: sanitizeUser(user), ...tokens };
}

async function logout(userId, refreshToken) {
  if (!userId) return;
  const user = await User.findById(userId);
  if (!user) return;
  if (refreshToken) {
    const tokenHash = hashToken(refreshToken);
    user.refreshTokens = (user.refreshTokens || []).filter((rt) => rt.tokenHash !== tokenHash);
  } else {
    user.refreshTokens = [];
  }
  await user.save();
}

async function getCurrentUser(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  return sanitizeUser(user);
}

async function updateWatchtowerConfig(userId, config) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  user.watchtowerConfig = {
    ...user.watchtowerConfig.toObject(),
    ...config,
  };
  await user.save();
  return sanitizeUser(user);
}

async function updateProfile(userId, { name }) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  user.name = name.trim();
  await user.save();
  return sanitizeUser(user);
}

async function changePassword(userId, { currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) {
    throw new AppError('Current password is incorrect', 401, 'INVALID_PASSWORD');
  }
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  await user.save();
  return { updated: true };
}

async function updateFinancePreferences(userId, prefs) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  const { onboardingCompleted, ...prefFields } = prefs;
  const current = user.financePreferences?.toObject
    ? user.financePreferences.toObject()
    : user.financePreferences || {};
  user.financePreferences = {
    ...current,
    ...prefFields,
  };
  if (prefFields.currency) {
    user.currency = prefFields.currency;
  }
  if (typeof onboardingCompleted === 'boolean') {
    user.onboardingCompleted = onboardingCompleted;
  }
  await user.save();
  return sanitizeUser(user);
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  getCurrentUser,
  updateWatchtowerConfig,
  updateFinancePreferences,
  updateProfile,
  changePassword,
};
