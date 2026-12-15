const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const env = require('./config/env');
const { connectDB } = require('./config/db');
const { requireAuth } = require('./middleware/auth');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { asyncHandler } = require('./utils/asyncHandler');
const { seedDemoForUser } = require('./utils/seedDemo');

const authRoutes = require('./routes/authRoutes');
const accountRoutes = require('./routes/accountRoutes'); 
const transactionRoutes = require('./routes/transactionRoutes');
const importRoutes = require('./routes/importRoutes');
const investmentRoutes = require('./routes/investmentRoutes');
const watchtowerRoutes = require('./routes/watchtowerRoutes');
const dueRoutes = require('./routes/dueRoutes');
const budgetRoutes = require('./routes/budgetRoutes');
const planRoutes = require('./routes/planRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const exportRoutes = require('./routes/exportRoutes');

const app = express();
app.set('trust proxy', 1);

const configuredOrigins = String(env.clientUrl || '')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const allowedOrigins = new Set([
  ...configuredOrigins,
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

const corsOptions = {
  origin(origin, callback) {
    const cleanOrigin = origin ? origin.replace(/\/+$/, '') : '';
    if (
      !cleanOrigin ||
      allowedOrigins.has(cleanOrigin) ||
      /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(
        cleanOrigin
      )
    ) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-FinSight-Auth'],
  optionsSuccessStatus: 204,
};

app.options('*', cors(corsOptions));
app.use(cors(corsOptions));
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.get('/api/v1/health', async (req, res) => {
  if (env.nodeEnv !== 'test' && mongoose.connection.readyState !== 1) {
    try {
      await connectDB();
    } catch {
      // report readyState cleanly below
    }
  }
  const states = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  res.json({
    success: true,
    data: {
      service: 'FinSight API',
      status: 'ok',
      dbState: states[mongoose.connection.readyState] || 'unknown',
      timestamp: new Date().toISOString(),
    },
  });
});

// Ensure MongoDB connection is active before handling DB routes (supports serverless & cold starts)
app.use('/api/v1', async (req, res, next) => {
  if (env.nodeEnv === 'test' || mongoose.connection.readyState === 1) {
    return next();
  }
  try {
    await connectDB();
    return next();
  } catch (err) {
    return next(err);
  }
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/accounts', accountRoutes);
app.use('/api/v1/transactions', transactionRoutes);
app.use('/api/v1/imports', importRoutes);
app.use('/api/v1/investments', investmentRoutes);
app.use('/api/v1/watchtower', watchtowerRoutes);
app.use('/api/v1/alerts', watchtowerRoutes);
app.use('/api/v1/dues', dueRoutes);
app.use('/api/v1/budgets', budgetRoutes);
app.use('/api/v1/plans', planRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/exports', exportRoutes);

app.post(
  '/api/v1/demo/seed',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await seedDemoForUser(req.user.id);
    res.json({ success: true, data: result });
  })
);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
