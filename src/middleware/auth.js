const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

function extractBearerToken(req) {
  const authHeader = req.headers.authorization || req.headers['x-finsight-auth'] || '';
  const match = String(authHeader).match(/^Bearer\s+(.+)$/i);
  if (match && match[1]) {
    const val = match[1].trim();
    if (val && val !== 'undefined' && val !== 'null') return val;
  }
  const fallback = req.headers['x-finsight-auth'];
  if (typeof fallback === 'string') {
    const clean = fallback.replace(/^Bearer\s+/i, '').trim();
    if (clean && clean !== 'undefined' && clean !== 'null') return clean;
  }
  return '';
}

function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
  }

  try {
    const payload = jwt.verify(token, env.jwtAccessSecret);
    req.user = { id: payload.sub, email: payload.email };
    return next();
  } catch {
    return next(new AppError('Access token expired or invalid', 401, 'TOKEN_EXPIRED'));
  }
}

module.exports = { requireAuth };
