# Server API Reference & Test Coverage

Base URL: `/api/v1` (Health check: `GET /api/v1/health`)

---

## 1. Endpoint Map

| Prefix | Responsibilities | Key Routes |
| --- | --- | --- |
| `/auth` | Auth, profile, preferences, onboarding | `POST /register`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`, `PATCH /preferences`, `PATCH /profile`, `PATCH /password`, `PATCH /watchtower-config` |
| `/accounts` | Cash, bank, credit/debit cards, loans | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id` |
| `/transactions` | Ledger entries, month summary, edits | `GET /summary`, `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id` |
| `/dues` | Recurring bills with custom intervals | `GET /`, `POST /`, `PATCH /:id`, `POST /:id/pay`, `DELETE /:id` |
| `/budgets` | Monthly category spending limits | `GET /`, `PUT /`, `DELETE /:id` |
| `/plans` | General spending plans & B2 bills | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id`, `POST /:id/attach`, `DELETE /:id/transactions/:txId`, `POST /:id/bills`, `GET /:id/bills/:billId/view`, `DELETE /:id/bills/:billId` |
| `/investments` | Holdings, trades, LTP price updates | `GET /portfolio`, `POST /holdings`, `GET /holdings/:id`, `POST /trades`, `GET /trades`, `POST /prices` |
| `/imports` | Gmail IMAP/OAuth, SMS batch, CSV | `GET /gmail/status`, `POST /gmail/imap-connect`, `GET /gmail/auth-url`, `POST /gmail/demo-connect`, `POST /gmail/sync`, `PATCH /gmail/preferences`, `POST /gmail/disconnect`, `POST /parse-sms`, `POST /parse-sms-batch`, `POST /parse-email`, `POST /csv/preview`, `POST /csv/confirm`, `GET /` |
| `/dashboard` | Overview, savings, cash flow, breakdown | `GET /overview`, `GET /cash-flow`, `GET /expense-breakdown` |
| `/watchtower` (`/alerts`) | Spend anomaly rules & review decisions | `GET /alerts`, `PATCH /alerts/:id/review` |
| `/exports` | CSV/JSON backup & workspace reset | `GET /transactions.csv`, `GET /portfolio.csv`, `GET /backup.json`, `POST /reset` |
| `/demo/seed` | 12-month sample workspace (`2026-03`–`2027-02`) | `POST /` |

---

## 2. Test Suites (`server/tests/`)

| Suite File | Covered Scenarios |
| --- | --- |
| `tests/auth.test.js` | User registration + default Cash Wallet creation, duplicate email `409`, wrong password `401`, unauthenticated `401`, cross-user account isolation `404` |
| `tests/transactions_imports.test.js` | Bank-to-Cash transfer & cash spend balances, SMS debit/credit parsing, invalid SMS `400`, duplicate SMS `409`, CSV preview/confirm deduplication, demo Gmail sync, batch SMS + `day` granularity overview |
| `tests/investments.test.js` | Holding creation, weighted-average buy cost calculation, partial-sale realized P/L after fees, LTP update unrealized P/L, oversell rejection `400`, dividend tracking |
| `tests/watchtower.test.js` | `high_amount`, `unknown_merchant`, and `possible_duplicate` alert generation, alert review status (`flagged`), loan EMI payment reducing loan principal |
| `tests/plans.test.js` | SpendingPlan creation & unallocated buffer, cash + card plan expenses, date-window transaction suggestion & attach, Cash vs. Card/Bank split, detaching transaction while preserving ledger entry |

### Running Tests
```powershell
# Runs Jest sequentially (--runInBand --forceExit) with tests/setup.js
npm test
```

> **Environment Note**: `tests/setup.js` uses `mongodb-memory-server`. In environments without internet access and without a cached MongoDB binary, `MongoMemoryServer.create()` cannot download `fastdl.mongodb.org`. All pure service logic (`buildPlanMetrics`, `buildSavingsComparison`, `b2StorageService.buildSigV4Headers`, Zod schemas, and Express module/route boot via Supertest) was verified directly via Node checks in the offline workspace.
