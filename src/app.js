const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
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

const allowedOrigins = new Set(
  [env.clientUrl, 'http://localhost:3000', 'http://127.0.0.1:3000'].filter(Boolean)
);

const corsOptions = {
  origin(origin, callback) {
    if (
      !origin ||
      allowedOrigins.has(origin) ||
      /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(origin)
    ) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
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

app.get('/api/v1/health', (req, res) => {
  res.json({
    success: true,
    data: {
      service: 'FinSight API',
      status: 'ok',
      timestamp: new Date().toISOString(),
    },
  });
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
