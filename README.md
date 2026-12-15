# FinSight Server (Express + MongoDB)

REST API powering FinSight account ledgers, recurring bills, spending plans, Backblaze B2 receipt storage, Gmail/SMS/CSV parsing, investment LTP tracking, and analytics.

---

## Core Modules

- **Auth & Onboarding (`authRoutes`, `authService`)**: Registration with automatic Cash Wallet provisioning, JWT access + rotating `httpOnly` refresh tokens, regional/currency preferences, and `onboardingCompleted` state.
- **Accounts & Ledger (`accountRoutes`, `transactionRoutes`, `dueRoutes`, `budgetRoutes`)**: Integer-paise balance accounting across Cash, Bank, Cards, and Loans; day/month filtering; recurring dues with flexible intervals (`days`, `weeks`, `months`, `years`) and auto-logging; category budget utilization.
- **Spending Plans & Object Storage (`planRoutes`, `planService`, `b2StorageService`)**: Budget allocation rollups, Cash vs. Card/Bank splits, ledger linking, and zero-dependency AWS SigV4 Backblaze B2 S3 upload/stream/delete (`<= 10 MB` images/PDFs).
- **Investments (`investmentRoutes`, `investmentService`)**: Weighted average cost basis, partial-sale realized P/L, dividends, unrealized P/L, and LTP history.
- **Imports (`importRoutes`, `gmailService`, `parserService`)**: Read-only Gmail IMAP (`imapflow` + `mailparser`) and Google OAuth2 sync, SMS single/batch parser, CSV preview/confirm with SHA-256 deduplication.
- **Analytics & Exports (`dashboardRoutes`, `watchtowerRoutes`, `exportRoutes`, `seedDemo`)**: Net worth, `buildSavingsComparison` (`% saved from last month` & category movers), Safe Daily Spend ceiling, anomaly rules, CSV/JSON exports, workspace reset, and a 12-month sample seeder (`2026-03` to `2027-02`).

---

## Security Highlights

- **Password & Token Security**: `bcryptjs` password hashing; short-lived JWT access tokens + `httpOnly`, `sameSite: 'lax'` rotating refresh cookies stored as SHA-256 hashes (capped at 5 active sessions).
- **Secrets at Rest**: `AES-256-GCM` authenticated encryption (`src/utils/crypto.js`) for stored Gmail OAuth tokens and IMAP App Passwords.
- **Input & Transport Hardening**: Strict `zod` schema validation on every write route, `helmet` security headers, explicit CORS origin validation + `204` preflight handling, `15mb` JSON payload guard, and `express-rate-limit` on `/auth/*` (`30` req / 15m in dev/prod).
- **Tenant Isolation & Private Storage**: Every database query filters by `req.user.id`. Receipt files live in a private Backblaze B2 bucket signed per request with AWS SigV4 and streamed only through authenticated `/api/v1/plans/:id/bills/:billId/view`.

---

## API Optimizations & Efficiency

- **Compound & Partial MongoDB Indexes**: Fast user-scoped date queries (`{ userId: 1, occurredAt: -1 }`), plan lookups (`{ userId: 1, status: 1, startDate: -1 }`), unique budgets (`{ userId: 1, category: 1, month: 1 }`), and partial unique `dedupKey` preventing duplicate SMS/Email/CSV imports at the DB layer.
- **Concurrent Queries (`Promise.all`)**: Dashboard overview, Expenses summary, and Backup/Reset parallelize independent MongoDB reads/writes to minimize request latency.
- **Single-Pass In-Memory Rollups**: `buildSavingsComparison` and `buildPlanMetrics` aggregate totals, payment-mode splits, and category comparisons in a single scan.
- **Zero-Dependency S3 Client**: Uses native Node `crypto` + `fetch` for Backblaze B2 SigV4 operations without bloating `node_modules`.

---

## Testing & Verification Status

Integration suites in `tests/`:
- `tests/auth.test.js`
- `tests/transactions_imports.test.js`
- `tests/investments.test.js`
- `tests/watchtower.test.js`
- `tests/plans.test.js`

**Verified in offline workspace checks**:
- `node -e "require('./src/app')"` — Express app and all 11 route modules load cleanly.
- Verified `buildPlanMetrics`, `buildSavingsComparison`, `b2StorageService.buildSigV4Headers`, and Zod schemas (`createPlanSchema`, `uploadPlanBillSchema`, `financePreferencesSchema`) via Node assertion checks, plus Supertest `OPTIONS /api/v1/auth/login` (`204` CORS) and `POST /api/v1/auth/login` (`400` validation).
- *Note*: `tests/*.test.js` use `mongodb-memory-server` in `tests/setup.js`; run `npm test` with a cached MongoDB binary, internet access on first download, or a local `mongod` instance.

---

## Commands & Documentation

```powershell
# Start API dev server (port 5050)
npm run dev

# Run Jest integration tests
npm test

# Seed March 2026 – Feb 2027 demo data
npm run seed
```

See [docs/SECURITY_AND_EFFICIENCY.md](docs/SECURITY_AND_EFFICIENCY.md) and [docs/API_AND_TESTS.md](docs/API_AND_TESTS.md).
