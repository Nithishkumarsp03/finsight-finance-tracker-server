# FinSight Server (`server/`)

REST API and business-logic engine for **FinSight**, built with **Node.js**, **Express**, and **MongoDB / Mongoose**.

- **Backend Repository**: https://github.com/Nithishkumarsp03/finsight-finance-tracker-server
- **Companion Frontend Repository**: https://github.com/Nithishkumarsp03/finsight-finance-tracker-client

---

## Features & Functionality

- **Auth, Preferences & Onboarding (`authRoutes`, `authService`)**: User registration with automatic Cash Wallet provisioning, JWT access + rotating `httpOnly` refresh cookies, regional/currency/goal preferences (`financePreferences`), and post-signup `onboardingCompleted` state.
- **Accounts & Double-Safe Ledger (`accountRoutes`, `transactionRoutes`, `dueRoutes`, `budgetRoutes`)**: Integer-paise balance accounting across Cash, Bank, Credit/Debit Cards, and Loans; day/month filtering; recurring bills with custom intervals (`days`, `weeks`, `months`, `years`) and auto-logging; monthly category budgets.
- **Spending Plans & Backblaze B2 Storage (`planRoutes`, `planService`, `b2StorageService`)**: General-purpose plans with `Planned vs. Actual` line-item rollups, Cash vs. Card/Bank splits, untagged ledger linking, and a zero-dependency **AWS SigV4** Backblaze B2 client for uploading, streaming, and deleting receipt files (`<= 10 MB` images/PDFs).
- **Investments Engine (`investmentRoutes`, `investmentService`)**: Stocks, Mutual Funds, and ETFs with weighted-average cost calculation, partial-sale realized P/L, dividend tracking, and Last Traded Price (LTP) history.
- **Gmail, SMS & CSV Sync (`importRoutes`, `gmailService`, `parserService`)**: Read-only Gmail inbox sync via **IMAP (`imapflow` + `mailparser`)** or **Google OAuth2**, single/batch bank SMS parsing, and CSV statement import with partial-unique `dedupKey` protection.
- **Analytics, Watchtower Alerts & Seeder (`dashboardRoutes`, `watchtowerRoutes`, `exportRoutes`, `seedDemo`)**: Net worth, `buildSavingsComparison` (`x% saved from last month` & category movers), Safe Daily Spend ceiling, anomaly review workflow, CSV/JSON backup & reset, and a 12-month sample dataset (`2026-03` – `2027-02`).

---

## Technologies Used

- **Runtime & Web**: Node.js, Express `4.21.2`, Zod `3.24.1`, `cookie-parser` `1.4.7`
- **Database**: MongoDB + Mongoose `8.9.5`
- **Security**: `bcryptjs` `2.4.3`, `jsonwebtoken` `9.0.2`, `helmet` `8.0.0`, `cors` `2.8.5`, `express-rate-limit` `7.5.0`, Node `crypto` (`AES-256-GCM` & `AWS4-HMAC-SHA256`)
- **Integrations**: `imapflow` `2.12.4`, `mailparser` `3.15.5`, `csv-parse` `5.6.0`, Backblaze B2 S3 API
- **Testing**: Jest `29.7.0`, Supertest `7.0.0`, `mongodb-memory-server` `10.1.4`

---

## Application Architecture

```
Express App (src/app.js · Port 5050)
 ├── Security Layer: CORS Allowlist -> Helmet -> JSON (15MB) -> Rate Limiter -> Zod Validate -> JWT requireAuth
 ├── Routes (12 prefixes under /api/v1): auth, accounts, transactions, dues, budgets, plans, investments, imports, dashboard, watchtower, exports, demo/seed
 ├── Services: Business rules, integer-paise balance deltas, single-pass rollups, AWS SigV4 B2 storage
 └── Persistence & External APIs:
      ├── MongoDB (compound & partial unique indexes)
      ├── Backblaze B2 Private S3 Bucket (my-bucket-soft)
      └── Gmail IMAP / OAuth2 (read-only inbox scan)
```

---

## Security Measures & API Optimizations

- **Security**: `bcryptjs` hashing, `15m` access JWT + `httpOnly` `sameSite: 'lax'` rotating refresh tokens stored as SHA-256 hashes, `AES-256-GCM` encryption at rest for Gmail credentials, strict Zod payload validation, `userId`-scoped queries preventing cross-user access, integer-paise money storage, and private Backblaze B2 objects streamed exclusively through authenticated endpoints.
- **API Efficiency**: Compound indexes (`{ userId: 1, occurredAt: -1 }`, `{ userId: 1, status: 1, startDate: -1 }`, `{ userId: 1, category: 1, month: 1 }`), partial unique `{ userId, dedupKey }` import deduplication, `Promise.all` concurrent reads/writes, paginated ledger queries, and single-pass `buildSavingsComparison` / `buildPlanMetrics` rollups.

See [docs/SECURITY_AND_EFFICIENCY.md](docs/SECURITY_AND_EFFICIENCY.md) and [docs/API_AND_TESTS.md](docs/API_AND_TESTS.md) for deep technical details.

---

## Setup, Installation & Running

1. **Install dependencies**:
   ```powershell
   npm install
   ```
2. **Configure environment**:
   Copy `.env.example` to `.env` and fill in your secrets (`MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `TOKEN_ENCRYPTION_KEY`, optional `B2_*` for Backblaze B2 receipts, optional `GOOGLE_*` for OAuth):
   ```powershell
   copy .env.example .env
   ```
   - Local MongoDB: `MONGODB_URI=mongodb://127.0.0.1:27017/finsight` (in `development`, `src/config/db.js` falls back to `MongoMemoryServer` if local `mongod` is unavailable).
3. **Start server (default port `5050`)**:
   ```powershell
   npm run dev
   ```
   Health endpoint: `http://localhost:5050/api/v1/health`
4. **Seed 12-month sample dataset (`2026-03` – `2027-02`)**:
   ```powershell
   npm run seed
   ```

---

## Testing & Verification Status

5 Jest + Supertest integration suites live in `tests/`:
- `tests/auth.test.js` — registration, Cash Wallet provisioning, auth guards, cross-user `404` isolation
- `tests/transactions_imports.test.js` — cash transfers, SMS/CSV parsing, deduplication, day/month overview filtering
- `tests/investments.test.js` — weighted-average cost, partial-sale realized P/L, LTP updates, dividends
- `tests/watchtower.test.js` — anomaly rules, alert review decisions, loan EMI repayment
- `tests/plans.test.js` — spending plan allocations, cash/card splits, transaction attach/detach

```powershell
npm test
```

- **Verified offline in workspace**: `require('./src/app')` loads cleanly; Node assertion checks verified `buildPlanMetrics`, `buildSavingsComparison`, `b2StorageService.buildSigV4Headers`, Zod schemas (`createPlanSchema`, `uploadPlanBillSchema`, `financePreferencesSchema`), and Supertest `OPTIONS /api/v1/auth/login` (`204` CORS) + `POST /api/v1/auth/login` (`400` validation).
- **Note**: Full `npm test` execution uses `mongodb-memory-server` (`tests/setup.js`), which requires either a cached MongoDB binary or network access on first download.

---

## AI Development Experience (Code0)

Code0 was used across backend architecture, security hardening, third-party integrations, and test design:

1. **Zero-Dependency Backblaze B2 S3 Client**: Implemented AWS Signature Version 4 (`AWS4-HMAC-SHA256`) signing in `src/services/b2StorageService.js` using built-in Node `crypto` + `fetch`, backing private bill upload, streaming preview, and deletion.
2. **Spending Plans & Ledger Integrity**: Designed `SpendingPlan` and `Transaction.planId` linking in `planService.js` and `transactionService.js` so trips, occasions, or projects track `Planned vs. Actual` budgets and Cash vs. Card splits without double-counting account balances.
3. **Read-Only Gmail IMAP & OAuth Integration**: Wired `imapflow` + `mailparser` in `gmailService.js` with `AES-256-GCM` credential encryption (`crypto.js`) and deduplicated message parsing (`parserService.js`).
4. **Month-over-Month Savings Analytics & 12-Month Seeder**: Built `buildSavingsComparison` (`dashboardService.js`), Safe Daily Spend goal ceilings, and idempotent per-month seeding (`seedDemo.js`) from March 2026 through February 2027.
5. **CORS & Port Conflict Diagnostics**: Resolved local preflight failures and port `5000` collisions by adding explicit `OPTIONS` handling, `cross-origin` Helmet policy, and migrating the default server port cleanly to `5050`.
