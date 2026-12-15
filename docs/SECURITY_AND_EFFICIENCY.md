# Backend Security & API Efficiency

## 1. Security Measures

### Authentication & Session Hygiene
- **Password Hashing**: Uses `bcryptjs` (salt rounds: `10`) with `passwordHash` excluded (`select: false`) from default Mongoose queries (`src/models/User.js`).
- **Dual-Token JWT Strategy**:
  - Short-lived Access JWT (`15m` default) validated by `requireAuth` (`src/middleware/auth.js`).
  - Refresh JWT (`7d` default) delivered via `httpOnly`, `sameSite: 'lax'` cookie scoped to `/api/v1/auth` (`secure` in production).
  - Refresh tokens are stored in MongoDB only as **SHA-256 hashes** (`hashToken`), rotated on use, and capped to the latest 5 valid tokens (`src/services/authService.js`).
- **Rate Limiting**: `express-rate-limit` guards `/api/v1/auth/register` and `/api/v1/auth/login` (`30` requests per 15 minutes outside `NODE_ENV=test`).

### Secrets & Private Object Storage
- **AES-256-GCM Encryption at Rest (`src/utils/crypto.js`)**: Gmail OAuth refresh/access tokens and IMAP App Passwords are encrypted with random 12-byte IVs and 16-byte GCM authentication tags before persisting in `EmailConnection`.
- **Private Backblaze B2 S3 Storage (`src/services/b2StorageService.js`)**:
  - Uploaded receipts (`<= 10 MB` images/PDFs) are stored in a private B2 bucket (`my-bucket-soft`).
  - Requests are signed per call using **AWS Signature Version 4** (`AWS4-HMAC-SHA256`) with `B2_APPLICATION_KEY_ID` and `B2_APPLICATION_KEY_SECRET`.
  - Files are never exposed via public bucket URLs; viewing streams bytes only through authenticated `GET /api/v1/plans/:id/bills/:billId/view` after verifying `userId` ownership.

### Request & Tenant Hardening
- **Strict Input Validation**: Every mutating endpoint runs `zod` validation (`src/middleware/validate.js`, `src/validators/schemas.js`), rejecting unknown/malformed payloads before service execution.
- **Cross-User Isolation**: Every Mongoose query scopes by `userId: req.user.id`. Cross-user resource reads return `404`.
- **HTTP Headers & CORS (`src/app.js`)**: `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })`, explicit origin allowlist (`CLIENT_URL`, localhost, and local LAN dev origins), `204` preflight handling (`app.options('*', ...)`), and `15mb` JSON payload limit.
- **Integer Money Arithmetic**: All monetary balances, budgets, trades, and limits store integer **paise** (`amountPaise`) to avoid IEEE-754 floating-point rounding bugs.

---

## 2. API Optimizations & Efficiency

### Database Indexing
- `Transaction`: `{ userId: 1, occurredAt: -1 }` for fast period slicing + partial unique index `{ userId: 1, dedupKey: 1 }` (`partialFilterExpression: { dedupKey: { $type: 'string' } }`) for O(1) duplicate prevention on SMS, Email, and CSV imports.
- `SpendingPlan`: `{ userId: 1, status: 1, startDate: -1 }` for filtered plan lists.
- `Budget`: unique compound index `{ userId: 1, category: 1, month: 1 }` for atomic upsert caps.

### Concurrency & Query Efficiency
- **Parallel I/O (`Promise.all`)**: `dashboardService.getOverview`, `exportRoutes` backup/reset, and `planService` batch independent Mongoose queries concurrently instead of sequentially.
- **Bounded Queries**: Transaction listing clamps pagination `limit <= 100`; plan untagged bill suggestions cap at `25` documents sorted by date.
- **Single-Pass Rollups**: `buildSavingsComparison` (month-over-month total & category diffs) and `buildPlanMetrics` (Cash vs. Card/Bank splits and Planned vs. Actual item allocations) compute all summary metrics in one pass over the fetched array.
- **Zero-Dependency S3 Client**: `b2StorageService.js` signs and streams S3 requests using built-in Node `crypto` and `fetch`, avoiding heavy SDK dependencies.
