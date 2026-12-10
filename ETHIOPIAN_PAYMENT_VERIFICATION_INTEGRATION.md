# Ethiopian Payment Verification — Repository Analysis and Integration Guide

> **Source analysed:** `https://github.com/Vixen878/verifier-api`, local clone at commit `a8e93c6` ("chore(release): prepare API version 3.0.5"), `package.json` version `3.0.5`.
> **License of the source:** MIT, `Copyright (c) 2025 Leul Zenebe` (see `LICENSE`). Note that `package.json` declares `"license": "ISC"`; the `LICENSE` file is MIT. Any code you copy must keep the MIT copyright and permission notice (see §13.3).
> **Scope:** This document is produced from reading the source files themselves, not only the README. Everything under the heading **"Verified in source"** or quoted with a file path was located in the repository. Everything under **"Recommendation"**, **"Proposed"** or **"Example (not from the repository)"** is new design work and does not exist in the original code.
> **No live tests were run.** No request was sent to any bank, Ethio Telecom, Safaricom or Mistral endpoint while writing this document. Every statement about upstream behaviour is inferred from the code that calls it.

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Original Repository Architecture](#2-original-repository-architecture)
3. [Complete Source Code Analysis](#3-complete-source-code-analysis)
4. [Supported Payment Providers](#4-supported-payment-providers)
5. [Provider-Specific Verification Mechanisms](#5-provider-specific-verification-mechanisms)
6. [Receipt Image Verification](#6-receipt-image-verification)
7. [Reusable Source Files and Functions](#7-reusable-source-files-and-functions)
8. [Dependencies and Environment Configuration](#8-dependencies-and-environment-configuration)
9. [Proposed Integration Architecture](#9-proposed-integration-architecture)
10. [Database Design](#10-database-design)
11. [Payment Verification Lifecycle](#11-payment-verification-lifecycle)
12. [API Endpoint Documentation](#12-api-endpoint-documentation)
13. [Step-by-Step Integration Guide](#13-step-by-step-integration-guide)
14. [Security and Production Considerations](#14-security-and-production-considerations)
15. [Testing Strategy](#15-testing-strategy)
16. [Known Limitations and Risks](#16-known-limitations-and-risks)
17. [Source File Reference Index](#17-source-file-reference-index)
18. [Final Integration Checklist](#18-final-integration-checklist)

---

## 1. Executive Summary

### 1.1 What the repository is

`verifier-api` is a TypeScript / Express 5 service ("Payment Verification API", branded "Veritas" in code) that checks whether an Ethiopian bank or mobile-money transaction exists by **fetching the public receipt that the provider itself publishes for that transaction**, then parsing it. It has no agreement with, and uses no partner API of, any provider. The README states:

> "This is **not an official API**. I am **not affiliated with Ethio Telecom, Telebirr, or Commercial Bank of Ethiopia (CBE)**."

Around that core it has grown a SaaS layer: API keys, workspaces, monthly credit quotas, payment links, products, orders, webhooks (BullMQ + Redis), e-mail/Telegram notifications and status probes. **None of that SaaS layer is needed to verify a payment.** The verification logic lives in seven files under `src/services/` plus two small helpers in `src/utils/`.

### 1.2 How each provider is verified (verified in source)

| Provider | Input the customer must give | What the code fetches | Format parsed | Library |
|---|---|---|---|---|
| CBE, legacy receipts | `FT` reference (12 chars) + 8-digit account suffix, or a legacy receipt URL | `https://apps.cbe.com.et:100/?id={FTREF}{SUFFIX}` | PDF | `axios`, `pdf-parse`; `puppeteer` as fallback |
| CBE, new receipts | Receipt token or `https://mbreciept.cbe.com.et/{token}` URL | `https://mb.cbe.com.et/api/v1/transactions/public/transaction-detail/{token}` | JSON | `axios` |
| Telebirr | 10-character receipt number | `https://transactioninfo.ethiotelecom.et/receipt/{ref}`, then optional relay URLs | HTML (or relay JSON) | `axios`, `cheerio` |
| Dashen Bank | 16-character reference | `https://receipt.dashensuperapp.com/receipt/{ref}` | PDF | `axios`, `pdf-parse` |
| Bank of Abyssinia | `FT` reference + 5-digit suffix | `https://cs.bankofabyssinia.com/api/onlineSlip/getDetails/?id={ref}{suffix}` | JSON | `axios` |
| CBE Birr | 10-character receipt number + phone `251XXXXXXXXX` | `https://cbepay1.cbe.com.et/aureceipt?TID={receipt}&PH={phone}` | PDF | `axios`, `pdf-parse` |
| M-Pesa (Safaricom Ethiopia) | Transaction ID | `https://m-pesabusiness.safaricom.et/api/receipt/getReceipt?trxNo={id}`, then a **hard-coded third-party relay** | JSON with a base64 PDF | `axios`, `pdf-parse` |
| Receipt image | JPEG/PNG screenshot | Mistral chat completion (`ministral-14b-2512`) | JSON from the model | `@mistralai/mistralai`, `multer` |

### 1.3 Bottom line for an integrator

1. **Extraction is feasible and the code is small.** Each provider is one self-contained async function with no database access. You can copy them almost unchanged (§7, §13).
2. **Every endpoint is unofficial.** Each depends on a public receipt page, a public PDF, or a JSON endpoint used by a provider's own receipt front-end. Any of them can change format, add bot protection or disappear without notice. The repository contains **no evidence that any of these integrations is authorised** by the provider.
3. **"Verified" in the original code means "a receipt was found and parsed".** The services do **not** check that the money went to *your* account, that the amount equals the order total, that the status is "Completed", or that the receipt has not already been used. The repository's payment-link flow (`src/routes/paymentLinks.ts`) does some of this; you must do all of it (§9–§11).
4. **Geography matters.** The README states that Telebirr and M-Pesa endpoints often block or time out from non-Ethiopian IP addresses. You need to run the verifier inside Ethiopia, or run your own relay inside Ethiopia (`verify.php`, `mpesa.php` are provided for that). **Do not** use the default relay URLs that point to the original developer (`leul.et`), since you want no dependency on them.
5. **Several defects matter to a payments integration** (full list in §16). The most important:
   - The image endpoint returns `verified: true` even when the follow-up Telebirr/CBE verification found nothing (`src/services/verifyImage.ts`).
   - New-format CBE responses are mapped to `success: true` whenever the HTTP call returns 200, without checking that any field is present.
   - M-Pesa parsing returns `success: true` even if no field could be extracted; M-Pesa is not reachable through the smart router; and `extractPaymentDetails` has no M-Pesa case.
   - `extractPaymentDetails` parses Telebirr amounts with `parseFloat("1,500.00 Birr")`, which returns `1`.
   - CBE (legacy and new) and Dashen use `rejectUnauthorized: false`, which turns off TLS certificate checks.
6. **Receipt images can only produce a candidate reference.** The OCR/AI step reads a screenshot; it proves nothing about the money. A payment may move to `PAID` only after a reference has been verified against the provider *and* matched to the order's amount and receiver account (§11).

---

## 2. Original Repository Architecture

### 2.1 Repository layout (all tracked files except lock files)

```text
verifier-api/
├── AGENTS.md, README.md, CHANGELOG.md, LICENSE (MIT)
├── Dockerfile                       # nixpacks Ubuntu base + Chromium libs
├── render.yaml                      # Render.com service definition
├── package.json, pnpm-lock.yaml, .npmrc (pnpm@8.6.12), tsconfig.json
├── eng.traineddata                  # Tesseract English model (5.2 MB) — NOT referenced by any code
├── payment-verification-api.postman_collection.json
├── verify.php                       # Telebirr relay script (host inside Ethiopia)
├── telebirrReceiptOutcome.php       # helper used by verify.php to classify failures
├── mpesa.php                        # M-Pesa relay script
├── tests/telebirrReceiptOutcome.test.php
├── prisma/
│   ├── schema.prisma                # MySQL; SaaS models (workspaces, keys, orders, webhooks…)
│   └── migrations/…                 # 4 migrations (do NOT cover the full current schema)
└── src/
    ├── index.ts                     # Express app, middleware order, route mounting, startup
    ├── config/{billingConfig.ts, plans.ts}
    ├── middleware/
    │   ├── apiKeyAuth.ts            # x-api-key / dashboard / admin-proxy / public auth
    │   ├── rateLimiter.ts           # in-memory per-minute limiter
    │   ├── tierGate.ts              # monthly credits, image credits, permissions, Telebirr refunds
    │   ├── requestLogger.ts         # UsageLog writes + stats cache
    │   ├── verifyWebhookHook.ts     # emits verification.success / verification.failed events
    │   └── statusMonitorSignature.ts
    ├── routes/
    │   ├── verifyCBERoute.ts  verifyTelebirrRoute.ts  verifyDashenRoute.ts
    │   ├── verifyAbyssiniaRoute.ts  verifyCBEBirrRoute.ts  verifyMpesaRoute.ts
    │   ├── verifyUniversalRoute.ts  verifyBatch.ts
    │   ├── paymentLinks.ts          # contains the order-creating "confirm" flow
    │   ├── adminRoute.ts            # includes POST /admin/verify-payment
    │   ├── internalStatus.ts, orders.ts, products.ts, payouts.ts, webhooks.ts, notifications.ts
    ├── services/
    │   ├── verifyCBE.ts  verifyTelebirr.ts  verifyDashen.ts  verifyAbyssinia.ts
    │   ├── verifyCBEBirr.ts  verifyMpesa.ts
    │   ├── verifyUniversal.ts       # runSmartVerify(): provider detection by reference shape
    │   ├── verifyImage.ts           # Mistral receipt-image handler (Express handler array)
    │   └── statusProbeService.ts
    ├── utils/
    │   ├── cbeReference.ts          # CBE reference/token/URL detection
    │   ├── smartVerifyReference.ts  # 10-char Telebirr detection
    │   ├── paymentMatch.ts          # amount + receiver extraction and matching
    │   ├── logger.ts                # winston + request-scoped redaction
    │   ├── prisma.ts, errorHandler.ts, safeEqual.ts, requestIp.ts, …
    ├── queues/{webhookQueue.ts, notificationQueue.ts}   # BullMQ
    ├── types/{pdf-parse.d.ts, statusProbe.ts}
    └── tests/*.test.ts              # node:test suites
```

### 2.2 Layering

```text
HTTP request
  └─ src/index.ts middleware chain (auth, rate limit, quota, webhook hook)
       └─ src/routes/verify*Route.ts      (input validation, HTTP status mapping)
            └─ src/services/verify*.ts    (outbound HTTP/Puppeteer, parsing)  ◄── the reusable core
                 └─ provider receipt endpoint (unofficial)
```

The services do not import Express, Prisma or any route code (exception: `verifyImage.ts`, which is an Express handler and uses Prisma for credits). They import only `axios`, `pdf-parse`, `cheerio`, `puppeteer`, `https` and `../utils/logger`. This is what makes them easy to reuse.

### 2.3 Request pipeline in `src/index.ts` (verified, in mount order)

1. `cors()` — open CORS for every origin.
2. `requestLogger` — per-request id, timing, `UsageLog` row on finish.
3. `express.json()`.
4. `/admin` router (own `x-admin-key` check), mounted **before** API-key auth.
5. `/internal/status` router (HMAC signature check).
6. `apiKeyAuth` — global; skips `/`, `/health`, `/ready`, `/admin*`, `/payment-links/:id/confirm`, `/payment-links/:id/public`.
7. `verifyWebhookHook` — wraps `res.json` on single-verify paths to emit events.
8. `rateLimiter` on `/verify-batch`, `/verify`, `/verify-cbe`, `/verify-telebirr`, `/verify-dashen`, `/verify-abyssinia`, `/verify-cbebirr`, `/verify-mpesa`, `/verify-image`.
9. `permissionGate('verify-batch')` then `verifyQuotaGate` on `/verify-batch`; `verifyQuotaGate` on every other `/verify*` path except `/verify-image`.
10. JSON syntax error handler → `400 {"success":false,"error":"Invalid JSON in request body"}`.
11. Routers: `/verify-cbe`, `/verify-telebirr`, `/verify-dashen`, `/verify-abyssinia`, `/verify-cbebirr`, `/verify-mpesa`, `POST /verify-image` (`verifyImageGate`, `verifyImageHandler`), `/verify-batch`, `/verify`, then SaaS routers behind `permissionGate('webhooks')`.
12. `/health`, `/ready`, `/`.
13. Global error handler → `500 {"success":false,"error":"Internal server error"}`.

Startup (`bootstrap()`): connects Prisma, runs `SELECT 1`, loads stats cache, starts the webhook and notification BullMQ workers, then listens on `PORT` (default `3001`). If the database or queues fail, the process exits, so **the original server cannot run without MySQL** (and Redis for `/ready` to report ready). Your integration will not inherit this, because you will copy only the services.

---

## 3. Complete Source Code Analysis

### 3.1 `package.json`

Scripts:

| Script | Command | Note |
|---|---|---|
| `dev` | `nodemon --watch src --exec ts-node src/index.ts` | |
| `build` | `prisma generate && tsc` | |
| `test` | `pnpm build && node --test dist/tests/statusMonitorSignature.test.js dist/tests/statusProbeService.test.js dist/tests/telebirrVerification.test.js dist/tests/safeEqual.test.js dist/tests/authentication.test.js dist/tests/requestLogging.test.js` | |
| `start` | `node dist/index.js` | |
| `migrate-api-keys`, `migrate-keys`, `migrate-user-model`, `migrate-webhook-ownership`, `migrate-remove-wildcard` | `ts-node src/utils/…` | **The referenced files do not exist in the repository.** These scripts fail. |

Runtime dependencies and where they are actually used (checked by searching `import` statements under `src/`):

| Package | Version range | Used by | Needed for your integration? |
|---|---|---|---|
| `axios` | ^1.9.0 | every provider service, webhook queue | **Yes** (reference verification) |
| `pdf-parse` | ^1.1.1 | `verifyCBE.ts`, `verifyDashen.ts`, `verifyCBEBirr.ts`, `verifyMpesa.ts` | **Yes** |
| `cheerio` | ^1.0.0 | `verifyTelebirr.ts` | **Yes** |
| `puppeteer` | ^24.8.2 | `verifyCBE.ts` (legacy fallback only) | Optional |
| `@mistralai/mistralai` | ^1.6.0 | `verifyImage.ts` | Only for receipt images |
| `multer` | 1.4.5-lts.2 | `verifyImage.ts` | Only for receipt images (or use your framework's upload handling) |
| `@types/multer` | ^1.4.12 | type only (listed as a runtime dep) | dev only |
| `winston`, `winston-daily-rotate-file` | ^3.17 / ^5.0 | `utils/logger.ts` | No — replace with your logger |
| `express` | ^5.1.0 | routes | No (only if you keep Express) |
| `cors`, `dotenv` | | `index.ts` | No |
| `@prisma/client`, `prisma` | ^6.8.2 | SaaS layer | No (use your own ORM) |
| `bullmq` | ^5.78.0 | webhook/notification queues | Optional, if you want a job queue for async verification |
| `tesseract.js` | ^6.0.1 | **not imported anywhere** | No |
| `body-parser`, `uuid` | | **not imported anywhere** | No |

Dev dependencies: `typescript ^5.8.3`, `ts-node`, `nodemon`, `@types/*`.

### 3.2 `tsconfig.json`

`target: es2020`, `module: commonjs`, `moduleResolution: node`, `strict: true`, `esModuleInterop: true`, `rootDir: ./src`, `outDir: ./dist`, `typeRoots` includes `./src/types` (for the hand-written `pdf-parse` declaration in `src/types/pdf-parse.d.ts`). If your project is ESM, see §13.4.

### 3.3 Authentication and API keys (`src/middleware/apiKeyAuth.ts`)

Verified behaviour:

- New keys: `sk_live_` + 24 random bytes hex. Stored as SHA-256 hash (`keyHash`) plus a display prefix. Legacy plaintext keys (`key` column) are still accepted.
- Accepted credentials, in order:
  1. `x-dashboard-key` equal to `DASHBOARD_SECRET` plus `x-workspace-id` → dashboard context.
  2. `x-public-verify-key` equal to `DASHBOARD_SECRET`, only on `/verify` → anonymous public verify (rate-limited to 6/hour/IP).
  3. `x-admin-key` equal to `ADMIN_SECRET` plus `x-api-key-id` → act as that key.
  4. `x-api-key` header **or `?apiKey=` query string** → standard.
- Secrets are compared with `safeEqual` (`src/utils/safeEqual.ts`: SHA-256 both sides, then `crypto.timingSafeEqual`).
- Missing key → `401 {"success":false,"error":"API key is required"}`; unknown → `403 {"success":false,"error":"Invalid API key"}`.

**For your integration:** none of this is needed. Your verification code runs inside your backend and is called by your own authenticated endpoints.

### 3.4 Rate limiting and quotas

- `src/middleware/rateLimiter.ts`: an in-memory `Map`, fixed 60-second window, keyed by API-key id (or `dashboard:{workspaceId}:{ip}`). Limits come from `PlanPricingConfig` (`freeRateLimit` 10, `proRateLimit` 60, `businessRateLimit` 300 by default; grandfathered free 30). Anonymous public verify: 6 per hour per IP. **Per process only** — not shared between instances. Over limit → `429 {"success":false,"error":"Rate limit exceeded.","retryAfter":N,"creditOutcome":"not_used"}`.
- `src/middleware/tierGate.ts`:
  - `verifyQuotaGate` atomically decrements `Workspace.verificationCredits` before the verification runs (`updateMany … where verificationCredits >= units`). For Telebirr requests (direct, smart-routed, or batch items) it registers a refund callback; the Telebirr route refunds the credit when the failure is a transport/server failure (`refundTelebirrVerificationCredit`). Responses carry `creditOutcome: "used" | "not_used" | "refunded"`.
  - `verifyImageGate` checks image credits and the `verify-image` key permission.
- **No rate limit or concurrency limit exists towards the upstream providers.** Batch requests run all items with `Promise.allSettled` at once (up to `businessBatchMaxReferences`, default 100).

### 3.5 Logging (`src/utils/logger.ts`, `src/middleware/requestLogger.ts`)

- winston with console + daily rotating files `logs/error-%DATE%.log`, `logs/combined-%DATE%.log` (5 MB, 14 days).
- **Redaction model (v3.0.5):** while a request is in progress (`AsyncLocalStorage` request context), any log line that is not an explicit "Request started/finished" event is **dropped** if it is `info`/`debug`, and replaced by `"Request diagnostic details omitted."` if `warn`/`error`. Status-probe activity is fully redacted.
- **Consequence when you copy the services:** the services themselves log full receipt URLs, references, account suffixes, phone numbers, entire PDF text (`verifyCBEBirr.ts` logs `pdfText` at `info`) and parsed personal data. The original server hides those only because of the request-context filter. **If you copy the services with a plain logger, you will write customer PII into your logs.** Replace or strip these log calls (§14.3).
- `UsageLog` rows record API key id, endpoint, method, status, response time and IP.

### 3.6 Error handling

- Provider services mostly **return** `{ success: false, error }` instead of throwing. Exceptions:
  - `verifyTelebirr` returns `null` for "not found" and **throws** `TelebirrVerificationError` (with `kind: 'transport' | 'domain' | 'cancelled' | 'upstream_rejected'`) for relay failures.
  - `verifyCBEBirr` returns the receipt object **without** a `success` field on success, and `{ success: false, error }` on failure.
- `src/utils/errorHandler.ts` maps Prisma errors (`P2002` → 409, `P2025` → 404, `P2003` → 400) for the SaaS routes.
- There is **no common error taxonomy** across providers. §9.3 proposes one.

### 3.7 Database (`prisma/schema.prisma`)

MySQL via Prisma. Models: `Account`, `Session`, `User`, `VerificationToken` (NextAuth), `Workspace`, `Membership`, `Invitation`, `ApiKey`, `UsageLog`, `Webhook`, `WebhookDelivery`, `NotificationChannel`, `NotificationDelivery`, `PaymentLink`, `PayoutAccount`, `Product`, `Order`, `PlanPricingConfig`, `BillingPayment`, `Announcement`, `BetaAccessRequest`.

Relevant to payments:

```prisma
// prisma/schema.prisma (excerpt)
model Order {
    id            String      @id @default(cuid())
    paymentLinkId String
    productId     String?
    workspaceId   String
    buyerName     String?
    buyerPhone    String?
    buyerEmail    String?
    reference     String      @unique     // ← global one-reference-one-order guard
    provider      String
    amountPaid    Float
    payoutAccount String
    status        OrderStatus @default(PAID)
    createdAt     DateTime    @default(now())
}
enum OrderStatus { PAID  REFUNDED }

model PayoutAccount {
    id                String            @id @default(cuid())
    workspaceId       String
    label             String
    accountHolderName String?
    type              PayoutAccountType  // PHONE | BANK
    account           String
    providersAllowed  Json              @default("[]")
    isDefault         Boolean           @default(false)
    active            Boolean           @default(true)
}

model BillingPayment {
    reference  String @unique   // same pattern for the SaaS's own subscription payments
    provider   String
    amountETB  Float
    …
}
```

Observations:

- The original code records **only successful** payments (`Order` is created directly with `status: PAID`). There is no pending/failed/attempt history — you need more (§10).
- `amountPaid` is `Float`. For money use an integer of santim or a `Decimal` (§10).
- Migrations in `prisma/migrations/` stop far short of the current schema (the first migration still has `ApiKey.owner`); the CHANGELOG tells contributors to run `prisma db push`. Do not rely on these migrations.

### 3.8 Tests

| File | What it covers | Provider calls |
|---|---|---|
| `src/tests/telebirrVerification.test.ts` | Telebirr relay pool decisions (owned-relay rejection marker, later receipt wins, transport failures), credit reservation/refund for `/verify-telebirr`, `/verify`, `/verify-batch` | **Mocked** (`t.mock.method(axios, 'get', …)`) with synthetic hosts `*.example.test` |
| `src/tests/statusProbeService.test.ts` | Relay hedging, circuit breaker threshold, half-open recovery, probe classification | Mocked |
| `src/tests/authentication.test.ts` | Admin/dashboard/public/API-key scopes | Mocked Prisma |
| `src/tests/requestLogging.test.ts` | Log redaction | — |
| `src/tests/safeEqual.test.ts`, `statusMonitorSignature.test.ts` | Helpers | — |
| `tests/telebirrReceiptOutcome.test.php` | 15 assertions on PHP failure classification | — |

**Gaps:** there are **no tests for any parser** (CBE PDF, CBE JSON mapping, Telebirr HTML scraping, Dashen, Abyssinia, CBE Birr, M-Pesa), no tests for `runSmartVerify` routing, `paymentMatch.ts`, `verifyImage.ts` or the payment-link confirm flow. No recorded receipt fixtures are included. You will have to build fixtures yourself (§15).

### 3.9 Docker and deployment

- `Dockerfile`: multi-stage, base `ghcr.io/railwayapp/nixpacks:ubuntu-1745885067`, installs Chromium and its libraries (`libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libgbm1 libasound2t64 libpangocairo-1.0-0 libxss1 libgtk-3-0 libxshmfence1 libglu1 chromium curl wget`), `pnpm install --frozen-lockfile`, `prisma generate && pnpm build`, prunes dev deps, runs `node dist/index.js`. It does not set `PUPPETEER_EXECUTABLE_PATH`; set it to the system Chromium (e.g. `/usr/bin/chromium`) or let Puppeteer use its downloaded browser.
- `render.yaml`: Render web service; lists Telebirr relay tuning variables and status-probe variables (values for secrets marked `sync: false`).
- Neither deploys a database migration step (commented out in the Dockerfile).

### 3.10 PHP relay scripts (verified)

| File | Purpose | Auth | Notes |
|---|---|---|---|
| `verify.php` | Fetches `https://transactioninfo.ethiotelecom.et/receipt/{reference}` with cURL (TLS verification **on**, 15 s timeout, browser User-Agent, `Accept-Language: am-ET…`), scrapes it with the same regexes as the Node code plus a DOM/XPath fallback, and returns `{"success":true,"data":{…Telebirr fields…}}` or `{"success":false,"error","details","receipt_outcome"}` | `?key=` must equal the hard-coded `$TELEBIRR_PROXY_KEY` (placeholder `YOUR_SECRET_PROXY_KEY_HERE`) | Requires `telebirrReceiptOutcome.php` |
| `telebirrReceiptOutcome.php` | Classifies failures: cURL 28 → `upstream_timeout`; 6/7 → `upstream_connection_error`; TLS codes → `upstream_tls_error`; non-2xx → `upstream_http_error`; a body whose visible text is exactly `This request is not correct` → `upstream_rejected` (i.e. Ethio Telecom says the reference is invalid); other → `unexpected_response` | — | Tested by `tests/telebirrReceiptOutcome.test.php` |
| `mpesa.php` | Forwards `trxNo` to `https://m-pesabusiness.safaricom.et/api/receipt/getReceipt` and echoes Safaricom's JSON unchanged | `?key=` vs hard-coded `$VALID_PROXY_KEY` | `CURLOPT_SSL_VERIFYPEER false`; `Access-Control-Allow-Origin: *`; `?debug=true` prints verbose cURL trace |

Their purpose is to run on cheap hosting **inside Ethiopia** so that a server abroad can reach the geo-restricted endpoints. If you self-host, you will deploy your own copy with your own secret.

### 3.11 Status probes (`src/services/statusProbeService.ts`, `src/routes/internalStatus.ts`)

HMAC-signed (`x-veritas-status-timestamp`, `x-veritas-status-signature`, secret `STATUS_MONITOR_SECRET`, 60 s skew) `POST /internal/status/probe/:provider` runs a real verification against a **known-good reference stored in env** (`STATUS_PROBE_*`) and classifies the result (`PROBE_OK`, `UPSTREAM_SLOW`, `UPSTREAM_TIMEOUT`, `UPSTREAM_UNAVAILABLE`, `UNEXPECTED_RESPONSE`, `ALL_ROUTES_UNAVAILABLE`, `FALLBACK_ACTIVE`, `PROBE_NOT_CONFIGURED`). M-Pesa has no probe. This is a useful pattern for your own provider health checks (§14.7).

---

## 4. Supported Payment Providers

| Provider | Dedicated route | Service function | Smart router (`POST /verify`) | `extractPaymentDetails` support | Status probe | Maturity (assessment) |
|---|---|---|---|---|---|---|
| CBE legacy (FT + suffix) | `GET/POST /verify-cbe` | `verifyCBE`, `verifyCBELegacy` | Yes (12 chars `FT…` + 8-digit suffix, or legacy URL) | Yes (`cbe`) | `cbe` | Usable; PDF regexes fragile; Puppeteer fallback heavy |
| CBE new (token / receipt URL) | same | `verifyCBENew` | Yes | Yes (`cbe`) | `cbe-new` | Usable; **no validation of response body** |
| Telebirr | `POST /verify-telebirr` | `verifyTelebirr` | Yes (10 alphanumeric chars, no suffix/phone) | Yes, **with comma bug** | `telebirr` | Most mature; geo-restricted |
| Dashen | `GET/POST /verify-dashen` | `verifyDashen` | Yes (16 chars, first 3 digits) | Amount only, **no receiver account** | `dashen` | Usable; slow retries; route returns 200 on failure |
| Bank of Abyssinia | `GET/POST /verify-abyssinia` | `verifyAbyssinia` | Yes (12 chars `FT…` + 5-digit suffix) | Yes | `abyssinia` | Usable; JSON field names guessed with fallbacks |
| CBE Birr | `GET/POST /verify-cbebirr` | `verifyCBEBirr` | Yes (10 chars + `phoneNumber`) | Yes | `cbe-birr` | Fragile PDF parsing; partial results counted as success |
| M-Pesa | `GET/POST /verify-mpesa` | `verifyMpesa` | **No** (a 10-char M-Pesa id is routed to Telebirr) | **No** | none | Experimental |
| Image (Telebirr / CBE only) | `POST /verify-image` | `verifyImageHandler` | n/a | n/a | capability flag only | Extraction aid only; `verified` flag misleading |

No other providers (Awash, Coopbank, Amole, HelloCash, Chapa, etc.) are implemented. The `PaymentLink` provider whitelist is `['telebirr', 'cbe', 'dashen', 'abyssinia', 'cbebirr', 'mpesa']` (`src/routes/paymentLinks.ts`).

---

## 5. Provider-Specific Verification Mechanisms

Each subsection follows the same 15-point template. "Route" means the original repository's HTTP route; "Service" means the reusable function.

### 5.1 Commercial Bank of Ethiopia (CBE)

CBE has **two separate mechanisms**, chosen by the shape of the input. Dispatcher (verified, `src/services/verifyCBE.ts`):

```ts
// src/services/verifyCBE.ts
export async function verifyCBE(reference: string, accountSuffix?: string): Promise<VerifyResult> {
    const legacyLink = extractLegacyCbeUrlData(reference);
    if (legacyLink) {
        const resolvedSuffix = accountSuffix?.trim() || legacyLink.suffix;
        return verifyCBELegacy(legacyLink.reference, resolvedSuffix);
    }

    const token = extractNewCbeToken(reference);
    if (token) return verifyCBENew(token);
    if (!accountSuffix?.trim()) {
        return {
            success: false,
            error: 'Missing accountSuffix for legacy CBE verification.',
            statusCode: 400
        };
    }
    return verifyCBELegacy(reference.trim(), accountSuffix.trim());
}
```

Input classification (verified, `src/utils/cbeReference.ts`):

```ts
// src/utils/cbeReference.ts
const NEW_CBE_URL_REGEX = /^https?:\/\/mbreciept\.cbe\.com\.et\/([A-Za-z0-9-]+)\/?$/i;
const NEW_CBE_TOKEN_REGEX = /^[A-Za-z0-9-]{15,40}$/;
const LEGACY_CBE_REFERENCE_REGEX = /^FT[A-Z0-9]{10}$/i;
const LEGACY_CBE_COMBINED_ID_REGEX = /^(FT[A-Z0-9]{10})(\d{8})$/i;

export function extractNewCbeToken(input: string): string | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(NEW_CBE_URL_REGEX);
  if (urlMatch) return urlMatch[1] ?? null;
  if (!trimmed.toUpperCase().startsWith("FT") && NEW_CBE_TOKEN_REGEX.test(trimmed)) {
    return trimmed;
  }
  return null;
}
// extractLegacyCbeUrlData(): accepts only http(s)://apps.cbe.com.et[:100]/?id=FT##########DDDDDDDD
// and returns { reference: "FT…" (upper-cased), suffix: "DDDDDDDD" }.
```

Note: the domain is spelled `mbreciept` (sic) in the code. A 16-character Dashen reference also matches `NEW_CBE_TOKEN_REGEX`; the smart router avoids the clash by testing Dashen first, but `/verify-cbe` would treat a Dashen reference as a new CBE token.

#### 5.1.A CBE legacy (FT reference + account suffix → PDF)

1. **Route:** `POST /verify-cbe` (body) and `GET /verify-cbe` (query). Also reachable via `POST /verify`.
2. **Required parameters:** `reference` — either `FT` + 10 alphanumerics (`/^FT[A-Z0-9]{10}$/i`) or a legacy URL `https://apps.cbe.com.et:100/?id=FT…########`. For a bare `FT` reference, `accountSuffix` is required.
3. **Optional parameters:** `accountSuffix` when the reference is a legacy URL (the suffix embedded in the URL is used otherwise; an explicit suffix **overrides** it). The dedicated route does **not** check the suffix length; the smart router requires exactly 8 characters (`/verify` field name is `suffix`, not `accountSuffix`).
4. **Required headers:** original API: `x-api-key` and `Content-Type: application/json`. Outbound: `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)`, `Accept: application/pdf`.
5. **External URL:** `https://apps.cbe.com.et:100/?id={reference}{accountSuffix}` (port 100). The PDF URL detected by Puppeteer may differ and is fetched as reported.
6. **Mechanism:** direct HTTPS GET with `responseType: 'arraybuffer'`, `timeout: 30000`, `httpsAgent: new https.Agent({ rejectUnauthorized: false })`. On **any** error, falls back to Puppeteer.
7. **Flow:**
   ```text
   GET apps.cbe.com.et:100/?id=FT…SUFFIX  ──200 PDF──► pdf-parse ► regex ► VerifyResult
          │ error/timeout
          ▼
   puppeteer.launch(headless, --no-sandbox, --ignore-certificate-errors, …)
   page.on('response') records last response whose content-type contains "pdf"
   page.goto(url, {waitUntil:'domcontentloaded', timeout:20000}); wait 6000 ms; browser.close()
   axios.get(detectedPdfUrl, arraybuffer, rejectUnauthorized:false)   ← no timeout set
   ► parseCBEReceipt
   ```
8. **Parsing** (`parseCBEReceipt`, verified). PDF text has whitespace collapsed to single spaces, then:
   ```ts
   // src/services/verifyCBE.ts
   let payerName = rawText.match(/Payer\s*:?\s*(.*?)\s+Account/i)?.[1]?.trim();
   let receiverName = rawText.match(/Receiver\s*:?\s*(.*?)\s+Account/i)?.[1]?.trim();
   const accountMatches = [...rawText.matchAll(/Account\s*:?\s*([A-Z0-9]?\*{4}\d{4})/gi)];
   const payerAccount = accountMatches?.[0]?.[1];
   const receiverAccount = accountMatches?.[1]?.[1];
   const reason = rawText.match(/Reason\s*\/\s*Type of service\s*:?\s*(.*?)\s+Transferred Amount/i)?.[1]?.trim();
   const amountText = rawText.match(/Transferred Amount\s*:?\s*([\d,]+\.\d{2})\s*ETB/i)?.[1];
   const referenceMatch = rawText.match(/Reference No\.?\s*\(VAT Invoice No\)\s*:?\s*([A-Z0-9]+)/i)?.[1]?.trim();
   const dateRaw = rawText.match(/Payment Date & Time\s*:?\s*([\d\/,: ]+[APM]{2})/i)?.[1]?.trim();
   ```
   Names are title-cased. Success **only if all of** payer name, payer account, receiver name, receiver account, amount, date and reference were found; otherwise `{ success: false, error: 'Could not extract all required fields from PDF.' }`.
9. **Puppeteer:** yes, fallback only. Uses `PUPPETEER_EXECUTABLE_PATH` if set. Launches a **new browser per request**, waits a fixed 6 s, and disables the sandbox and certificate checks.
10. **Additional information:** account suffix, 8 digits. In the repository's merchant flow (`src/routes/paymentLinks.ts`, `deriveSellerCbeSuffix`) and the README image section ("last 8 digits of your account"), the suffix is treated as the **receiving (merchant) account's last 8 digits**. The repository does not otherwise document which party's account is meant; **confirm with real receipts** before relying on it. If it is the receiver's account, you can supply it from configuration rather than asking the customer.
11. **Returned fields** (`VerifyResult`): `success`, `payer`, `payerAccount` (masked, e.g. `1****1234`), `receiver`, `receiverAccount` (masked), `amount` (number, ETB), `date` (`Date`, parsed with `new Date()` in the **server's local time zone**), `reference`, `reason`.
12. **Errors:** `{success:false, error:'Could not extract all required fields from PDF.'}`, `'Error parsing PDF data'`, `'No PDF detected via Puppeteer.'`, `'Both direct and Puppeteer failed: …'`, `'Missing accountSuffix for legacy CBE verification.'` (`statusCode: 400`). Route maps `!success` to `result.statusCode ?? 422`; route-level validation errors are `400` (`'Missing or invalid reference.'`, `'Invalid CBE reference format.'`, `'Legacy CBE verification requires accountSuffix.'`); thrown errors → `500 'Server error verifying payment.'`.
13. **Limits found in code:** 30 s direct timeout; 20 s navigation + 6 s wait for Puppeteer; no limit on concurrent browsers; no retry.
14. **Dependencies:** `axios`, `pdf-parse`, `https` (Node), `puppeteer` (+ Chromium system libraries, see Dockerfile).
15. **Files:** `src/services/verifyCBE.ts` (`verifyCBE`, `verifyCBELegacy`, `parseCBEReceipt`), `src/utils/cbeReference.ts`, `src/routes/verifyCBERoute.ts`, `src/types/pdf-parse.d.ts`.

#### 5.1.B CBE new receipts (token / `mbreciept` URL → JSON)

1. **Route:** same as above.
2. **Required:** `reference` = token (15–40 chars of `[A-Za-z0-9-]`, not starting with `FT`) or `https://mbreciept.cbe.com.et/{token}`.
3. **Optional:** none. The smart router rejects `suffix`/`phoneNumber` for this form.
4. **Outbound headers (verified):** `Accept: application/json, text/plain, */*`, `Origin: https://mbreciept.cbe.com.et`, `Referer: https://mbreciept.cbe.com.et/`, `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)`, `x-app-id: process.env.CBE_APP_ID || <hard-coded default>`, `x-app-version: process.env.CBE_APP_VERSION || <hard-coded default>`. The hard-coded defaults are client identifiers used by CBE's public receipt web page; they are in the source file and are not reproduced here. Treat them as configuration that CBE can change at any time.
5. **External URL:** `https://mb.cbe.com.et/api/v1/transactions/public/transaction-detail/{token}`.
6. **Mechanism:** JSON GET, `timeout: 15000`, `rejectUnauthorized: false`, up to **4 attempts**, 1.8 s apart.
7. **Flow / retry rule (verified):** retry when there is no HTTP status (network error) or status is 429, 502, 503, 504. Status 404 → `{success:false, error:'Invalid or expired CBE receipt token.', statusCode:404}` immediately. Any other status, or the last attempt → `{success:false, error:'CBE receipt service is temporarily unavailable. Please try again.', statusCode:502}`.
8. **Parsing:**
   ```ts
   // src/services/verifyCBE.ts
   function mapNewCBEReceipt(data: CBETransactionResponse): VerifyResult {
       return {
           success: true,
           payer: data.debitAccountHolder,
           payerAccount: data.debitAccountNo,
           receiver: data.creditAccountHolder,
           receiverAccount: data.creditAccountNo,
           amount: parseAmount(data.amountCredited),
           date: data.dateTimes?.[0] ? new Date(data.dateTimes[0]) : undefined,
           reference: data.id,
           reason: data.paymentDetails?.join(' ') || null
       };
   }
   ```
   **Defect:** `success: true` is returned for any 200 response, even if every field is `undefined`. Your adapter must require at least `reference`, `amount` and `receiverAccount`.
9. **Puppeteer:** no.
10. **Additional information:** none.
11. **Returned fields:** same `VerifyResult` shape. Whether `creditAccountNo` is masked in the JSON is not visible in the code; `cbeAccountMatches` (§7.3) handles both masked and unmasked forms.
12. **Errors:** listed in point 7.
13. **Limits:** 4 × 15 s + 3 × 1.8 s ≈ 65 s worst case.
14. **Dependencies:** `axios`.
15. **Files:** `src/services/verifyCBE.ts` (`verifyCBENew`, `mapNewCBEReceipt`, `parseAmount`), `src/utils/cbeReference.ts`.

### 5.2 Telebirr (Ethio Telecom)

1. **Route:** `POST /verify-telebirr` (no GET). Also `POST /verify` (10-char reference without suffix/phone) and `/verify-batch`.
2. **Required:** `reference` (non-empty string). The dedicated route does not check the format; the smart router requires `/^[A-Za-z0-9]{10}$/`.
3. **Optional:** none. Internal option `{ acceptOwnedRejection?: boolean }` (see point 7).
4. **Headers:** original API `x-api-key`. Outbound to Ethio Telecom: **none set** (axios defaults). Outbound to relays: `Accept: application/json`, `User-Agent: VerifierAPI/1.0`.
5. **External URLs:**
   - Primary: `https://transactioninfo.ethiotelecom.et/receipt/{reference}` (reference concatenated, **not URL-encoded**).
   - Relays: each entry of `FALLBACK_PROXIES` (comma-separated URL **prefixes**), requested as `{prefix}{reference}&key={TELEBIRR_PROXY_KEY}`. The expected relay is `verify.php` (`https://your-host/verify.php?reference=`). `getTelebirrProxyDescriptors` labels a relay on `leul.et` as `leul.et` — that is the original developer's relay; **do not configure it**.
6. **Mechanism:** HTML scraping of the public receipt page; fallback to a hedged pool of relays that return JSON.
7. **Flow (verified, `verifyTelebirr`):**
   ```text
   if SKIP_PRIMARY_VERIFICATION !== "true":
       GET primary (timeout 30 s) → scrapeTelebirrReceipt(html)
       if isValidReceipt → return receipt
       (any error → logged, returns null, continue)
   if no relays and primary skipped → return null
   if relays configured → verifyWithTelebirrProxyPool(...)
       - order relays: currently "active" relay first, then preferred (index 0), then most
         recent success, then lowest EWMA latency
       - skip relays whose circuit is open (opened after TELEBIRR_PROXY_FAILURE_THRESHOLD
         consecutive transport failures, for TELEBIRR_PROXY_COOLDOWN_MS); if all are open,
         try the one whose cooldown ends first (half-open)
       - start one request; every TELEBIRR_HEDGE_DELAY_MS start another, up to
         TELEBIRR_MAX_PARALLEL_PROXIES (capped at 4)
       - first valid receipt wins; the others are aborted
       - whole pool bounded by TELEBIRR_TOTAL_TIMEOUT_MS
   return receipt | null | throw TelebirrVerificationError
   ```
   Relay response handling (`fetchFromProxySource`):
   - JSON `{success:false, error, details}` → throws `TelebirrVerificationError(kind:'domain')`.
   - JSON `{success:true, data}` → mapped field by field.
   - Not JSON → scraped as HTML.
   - Axios cancel → `kind:'cancelled'`; no response / ≥500 / `ETIMEDOUT` / `ECONNABORTED` / `ECONNREFUSED` → `kind:'transport'`; other 4xx → `null`.
   - **Owned-relay rejection:** if the caller passes `acceptOwnedRejection: true`, the relay URL equals `TELEBIRR_OWNED_REJECTION_RELAY_URL`, the request was direct HTTPS with no redirect, and the JSON has `receipt_outcome: "upstream_rejected"`, the result is treated as a definite "reference does not exist" (`null` rather than a transport error). The routes pass `acceptOwnedRejection: true`.
   - Pool outcome: valid receipt → return it; only transport failures → throw the last one; any domain failure or upstream rejection → `null`.
8. **Parsing (`scrapeTelebirrReceipt`):** each field is extracted by regex on the raw HTML first, cheerio second. Labels are bilingual (Amharic/English):

   | Field | Label searched |
   |---|---|
   | `payerName` | `የከፋይ ስም/Payer Name` |
   | `payerTelebirrNo` | `የከፋይ ቴሌብር ቁ./Payer telebirr no.` |
   | `creditedPartyName` | `የገንዘብ ተቀባይ ስም/Credited Party name` |
   | `creditedPartyAccountNo` | `የገንዘብ ተቀባይ ቴሌብር ቁ./Credited party account no` |
   | bank account (if paid to a bank) | `የባንክ አካውንት ቁጥር/Bank account number` → split into account number + name; the original credited party name becomes `bankName` |
   | `transactionStatus` | `የክፍያው ሁኔታ/transaction status` |
   | `receiptNo` | first `<td class="…receipttableTd…receipttableTd2…">[A-Z0-9]+</td>` |
   | `paymentDate` | first `DD-MM-YYYY HH:MM:SS` in the page |
   | `settledAmount` | `የተከፈለው መጠን/Settled Amount` (4 patterns), value like `1,500.00 Birr` |
   | `serviceFee` | `የአገልግሎት ክፍያ/Service fee` (not VAT) |
   | `serviceFeeVAT` | `የአገልግሎት ክፍያ ተ.እ.ታ/Service fee VAT` |
   | `totalPaidAmount` | `ጠቅላላ የተከፈለ/Total Paid Amount` |
   | `customerNote` | `የደንበኛ መልዕክት/Customer Note` |

   Validity rule (verified):
   ```ts
   // src/services/verifyTelebirr.ts
   function isValidReceipt(receipt: TelebirrReceipt): boolean {
       return Boolean(receipt.receiptNo && receipt.payerName && receipt.transactionStatus);
   }
   ```
   **The value of `transactionStatus` is never checked.** A failed or reversed transaction with a receipt page would be returned as a valid receipt. The repository's test fixture uses `'Completed'`; confirm the real wording against live receipts and require it in your matcher.
9. **Puppeteer:** no.
10. **Additional information:** none. Masking of `creditedPartyAccountNo` is expected by `accountMatches` (pattern `^(251\d)\*+(\d{4})$`), i.e. the code assumes phone numbers like `2519****1234`.
11. **Returned fields (`TelebirrReceipt`, all strings):** `payerName`, `payerTelebirrNo`, `creditedPartyName`, `creditedPartyAccountNo`, `transactionStatus`, `receiptNo`, `paymentDate` (string `DD-MM-YYYY HH:MM:SS`, not converted), `settledAmount` (e.g. `"1,500.00 Birr"`), `serviceFee`, `serviceFeeVAT`, `totalPaidAmount`, `bankName`, `customerNote`.
12. **Errors:** service returns `null` (not found / unparsable) or throws `TelebirrVerificationError`. Route: `400 {success:false,error:'Missing reference.'}`; `404 {success:false,error:'Receipt not found or could not be processed.'}`; `502 {success:false,error:<message>,details}` for `TelebirrVerificationError`; `500 {success:false,error:'Server error verifying Telebirr receipt.',message}`. All carry `creditOutcome` when metered.
13. **Limits:** primary 30 s; relay per-request `TELEBIRR_PROXY_TIMEOUT_MS` (default 18 000); pool `TELEBIRR_TOTAL_TIMEOUT_MS` (default 20 000); hedge `TELEBIRR_HEDGE_DELAY_MS` (1 000); circuit `TELEBIRR_PROXY_FAILURE_THRESHOLD` (2) / `TELEBIRR_PROXY_COOLDOWN_MS` (60 000); parallel `TELEBIRR_MAX_PARALLEL_PROXIES` (2, max 4). Circuit state is **in-memory module state** (`telebirrProxyRuntime`, `activeTelebirrProxyUrl`), so it is per process. Worst case with primary enabled ≈ 30 s + 20 s. Geo-blocking outside Ethiopia per README.
14. **Dependencies:** `axios`, `cheerio`. Relay: PHP ≥ 7 with cURL and DOM extensions.
15. **Files:** `src/services/verifyTelebirr.ts` (all functions), `src/routes/verifyTelebirrRoute.ts`, `src/types/statusProbe.ts` (types imported by the service), `verify.php`, `telebirrReceiptOutcome.php`, `src/tests/telebirrVerification.test.ts`, `src/tests/statusProbeService.test.ts`.

### 5.3 Dashen Bank

1. **Route:** `POST /verify-dashen`, `GET /verify-dashen?reference=`. Smart router: 16 chars beginning with 3 digits.
2. **Required:** `reference`.
3. **Optional:** none (smart router rejects `suffix`/`phoneNumber`).
4. **Outbound headers:** `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)`, `Accept: application/pdf`.
5. **External URL:** `https://receipt.dashensuperapp.com/receipt/{reference}`.
6. **Mechanism:** PDF download (`arraybuffer`, `timeout: 60000`, `rejectUnauthorized: false`) and text parsing.
7. **Flow:** up to **5 attempts**, 2 s apart, retrying on **every** error including 404. A non-existent reference therefore takes up to 5 × 60 s + 8 s before failing. After the PDF is fetched, a parsing failure is returned immediately (no retry).
8. **Parsing (`parseDashenReceipt`):** whitespace-collapsed text, regexes such as `Sender\s*Name\s*:?\s*(.*?)\s+(?:Sender\s*Account|Account)`, `Transaction\s*Reference\s*:?\s*([A-Z0-9\-]+)`, `Transaction\s*Amount\s*(?:ETB|Birr)?\s*([\d,]+\.?\d*)`, `Total\s*(?:ETB|Birr)?\s*([\d,]+\.?\d*)`, and similar for every fee. Success requires only `transactionReference` **and** `transactionAmount`.
9. **Puppeteer:** no.
10. **Additional information:** none.
11. **Returned fields (`DashenVerifyResult`):** `success`, `senderName`, `senderAccountNumber`, `transactionChannel`, `serviceType`, `narrative`, `receiverName`, `phoneNo`, `institutionName`, `transactionReference`, `transferReference`, `transactionDate` (`Date`), `transactionAmount`, `serviceCharge`, `exciseTax`, `vat`, `penaltyFee`, `incomeTaxFee`, `interestFee`, `stampDuty`, `discountAmount`, `total`, `error`. **No receiver account number** — `extractPaymentDetails` returns `account: null`, and `accountMatches(null, …)` returns `true`, so the original code performs **no receiver check for Dashen**.
12. **Errors:** `'Failed to fetch receipt after 5 attempts: …'`, `'Could not extract required fields (Transaction Reference and Amount) from PDF.'`, `'Error parsing PDF data'`. **The dedicated route always responds HTTP 200** with the result body, even on failure (only thrown exceptions give 500). The smart router maps failures to 422.
13. **Limits:** see 7.
14. **Dependencies:** `axios`, `pdf-parse`.
15. **Files:** `src/services/verifyDashen.ts`, `src/routes/verifyDashenRoute.ts`.

### 5.4 Bank of Abyssinia (BOA)

1. **Route:** `POST /verify-abyssinia` (`{reference, suffix}`), `GET /verify-abyssinia?reference=&suffix=`. Smart router: 12 chars beginning `FT` + 5-character suffix.
2. **Required:** `reference` (e.g. `FT23062669JJ` per code comment) and `suffix` — the route requires `/^\d{5}$/`.
3. **Optional:** none.
4. **Outbound headers:** Chrome 91 `User-Agent`, `Accept: application/json, text/plain, */*`, `Accept-Language: en-US,en;q=0.9`, `Cache-Control: no-cache`, `Pragma: no-cache`.
5. **External URL:** `https://cs.bankofabyssinia.com/api/onlineSlip/getDetails/?id={reference}{suffix}`.
6. **Mechanism:** JSON GET, `timeout: 30000`, TLS verification **on** (default agent). No retry.
7. **Flow:** expects `{ header: { status: 'success' }, body: [ { … } ] }`. Wrong shape, non-`success` status or empty body → failure. Takes `body[0]`.
8. **Parsing (verified field mapping with fallbacks):**
   ```ts
   // src/services/verifyAbyssinia.ts
   const transferredAmountStr = transactionData['Transferred Amount'] || transactionData['Total Amount including VAT'] || '';
   const amount = transferredAmountStr ? parseFloat(transferredAmountStr.replace(/[^\d.]/g, '')) : undefined;
   const transactionDateStr = transactionData['Transaction Date'] || '';
   const date = transactionDateStr ? new Date(transactionDateStr) : undefined;
   const result: VerifyResult = {
       success: true,
       payer: transactionData["Payer's Name"] || transactionData['Source Account Name'] || undefined,
       payerAccount: transactionData['Source Account'] || transactionData["Payer's Account"] || undefined,
       receiver: transactionData["Receiver's Name"] || transactionData['Beneficiary Name'] || undefined,
       receiverAccount: transactionData["Receiver's Account"] || transactionData['Beneficiary Account'] || undefined,
       amount, date,
       reference: transactionData['Transaction Reference'] || transactionData['Payment Reference'] || undefined,
       reason: transactionData['Narrative'] || transactionData['Transaction Type'] || null
   };
   ```
   The `AbyssiniaReceipt` interface in the same file lists keys such as `sourceAccountName`, `transferredAmount` — those camelCase names are **not** used by the mapping; the mapping uses display-style keys. Which key set the live API returns cannot be confirmed from the code; the fallbacks suggest the author saw more than one. If `receiverAccount` comes back `undefined`, `extractPaymentDetails` gives `account: null` and **the receiver check is silently skipped**. Your adapter must treat a missing receiver as "cannot verify receiver".
   Success requires `reference` and `amount`.
9. **Puppeteer:** no.
10. **Additional information:** 5-digit suffix. Code comment: "Last 5 digits of user's account"; in the payment-link flow the suffix is taken from the buyer's request body. Which party's account it refers to is **not confirmed** by the repository.
11. **Returned fields:** `VerifyResult`. Route wraps it: `{ success: true, data: VerifyResult }`.
12. **Errors:** `'Invalid response structure from Abyssinia API'`, `'API returned error status: …'`, `'No transaction data found in response body'`, `'Missing essential fields in transaction data'`, `'Failed to verify Abyssinia transaction'` (any exception). Route: 400 for missing/invalid params or suffix, 404 for any failure, 500 for exceptions.
13. **Limits:** 30 s.
14. **Dependencies:** `axios`.
15. **Files:** `src/services/verifyAbyssinia.ts`, `src/routes/verifyAbyssiniaRoute.ts`.

### 5.5 CBE Birr

1. **Route:** `POST /verify-cbebirr` (`{receiptNumber, phoneNumber}`), `GET /verify-cbebirr?receiptNumber=&phoneNumber=`. Smart router: 10 alphanumeric chars + `phoneNumber` (field names `reference`, `phoneNumber`).
2. **Required:** `receiptNumber`, `phoneNumber`. Dedicated route requires `/^251\d{9}$/`; smart router only checks "starts with 251, length 10–12".
3. **Optional:** none.
4. **Outbound headers:** `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36`.
5. **External URL:** `https://cbepay1.cbe.com.et/aureceipt?TID={receiptNumber}&PH={phoneNumber}` (not URL-encoded).
6. **Mechanism:** PDF GET (`arraybuffer`, 30 s, default TLS verification), parse text.
7. **Flow:** single attempt. Non-200 → failure.
8. **Parsing (`parseCBEBirrReceipt`)** works on the raw text with newlines (not collapsed). Highlights (verified):
   ```ts
   // src/services/verifyCBEBirr.ts
   const customerName = extractValue(pdfText, /Sub city:[\s\n]+([A-Z\s]+?)[\s\n]+Wereda\/kebele:/i);
   const creditAccount = extractValue(pdfText, /Credit Account\s*([\s\S]*?)(?=\s*Receiver Name)/i);
   const receiverName = extractValue(pdfText, /Receiver Name\s*([\s\S]*?)(?=\s*Order ID)/i);
   const transactionStatus = extractValue(pdfText, /Transaction Status\s*([a-zA-Z]+)/i);
   const receiptDataMatch = pdfText.match(/([A-Z0-9]{10})(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})([\d.]+)/);
   const financialMatch = pdfText.match(/([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+Paid amount/i);
   // → paidAmount, serviceCharge, vat, totalPaidAmount
   const paymentMatch = pdfText.match(/Payment Channel[\s\n]+([^\n]+)[\s\n]+([^\n]+)[\s\n]+([^\n]+)/i);
   ```
   The regexes depend on the exact text order that `pdf-parse` produces from the current CBE Birr layout (values and labels are interleaved, as the comments say). The result is rejected **only when** `customerName`, `receiptNumber` and `amount` are **all** empty; partial results are returned as success. Amounts matched with `[\d.]+` do **not** accept thousands separators.
9. **Puppeteer:** no.
10. **Additional information:** the phone number in `251XXXXXXXXX` form. Which party's phone (payer or receiver) is not documented in the code; the payment-link flow uses the **buyer's** phone.
11. **Returned fields (`CBEBirrReceipt`, all strings, no `success` key):** `customerName`, `debitAccount`, `creditAccount`, `receiverName`, `orderId`, `transactionStatus`, `reference`, `receiptNumber`, `transactionDate` (`YYYY-MM-DD HH:MM`), `amount`, `paidAmount`, `serviceCharge`, `vat`, `totalPaidAmount`, `paymentReason`, `paymentChannel`.
12. **Errors:** `{success:false, error:'Failed to fetch receipt: HTTP …'}`, `'Failed to parse receipt data from PDF'`, or the exception message. Dedicated route always returns HTTP 200 with the body; 400 for validation; 500 for exceptions.
13. **Limits:** 30 s, single attempt.
14. **Dependencies:** `axios`, `pdf-parse`.
15. **Files:** `src/services/verifyCBEBirr.ts`, `src/routes/verifyCBEBirrRoute.ts`.

### 5.6 M-Pesa (Safaricom Ethiopia)

1. **Route:** `POST /verify-mpesa` (`{reference}`), `GET /verify-mpesa?reference=`. **The README documents the body field as `receiptNumber`; the code reads `reference`.** Not in the smart router.
2. **Required:** `reference` (transaction id, e.g. Postman example `UBD7H45TBL`).
3. **Optional:** none.
4. **Outbound headers:** `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)`, `Accept: application/json, text/plain, */*`, `Referer: https://m-pesabusiness.safaricom.et/`.
5. **External URLs:**
   - Primary: `https://m-pesabusiness.safaricom.et/api/receipt/getReceipt?trxNo={transactionId}`.
   - Fallback: **hard-coded** `https://leul.et/mpesa.php?reference={transactionId}&key={MPESA_PROXY_KEY}` — the original developer's server. You must change this to your own relay or remove it.
6. **Mechanism:** JSON `{ responseCode: "0", responseDescription, base64Data }`; `base64Data` is a PDF which is decoded and parsed.
7. **Flow:** primary (unless `SKIP_PRIMARY_VERIFICATION=true`), 60 s timeout. If the primary failed **or** returned `responseCode !== "0"` or no `base64Data`, the fallback is called (60 s). Note this means a genuine "not found" from Safaricom also triggers the fallback call.
8. **Parsing (`parseMpesaReceipt`):** whitespace-collapsed text; regexes for `PAYER NAME`, `PAYER PHONE NUMBER`, `TRANSACTION ID`, `RECEIPT NO`, `TOTAL\s+([\d,]+\.\d{2})`, service fee, VAT, first `YYYY-MM-DD HH:MM:SS`, `RECEIVER NAME`, `RECEIVER NUMBER` (fallback: a 9–12 digit number after `TOTAL`). **Always returns `success: true`** if `pdf-parse` does not throw, even when every field is `undefined`.
9. **Puppeteer:** no.
10. **Additional information:** none.
11. **Returned fields (`MpesaVerifyResult`):** `success`, `payerName`, `payerAccount` (phone), `receiverName`, `receiverAccount` (phone), `transactionId`, `receiptNo`, `paymentDate` (`Date`), `amount` (TOTAL), `serviceFee`, `vat`, `error`.
12. **Errors:** `'Failed to fetch M-Pesa receipt from both primary and fallback sources.'`, `'API Error: {responseDescription}'`, `'Failed to process PDF data: …'`, `'Failed to parse PDF content: …'`, `'Request failed: …'`. Route returns HTTP 200 for both outcomes.
13. **Limits:** up to 120 s. Geo-restricted per README ("strictly blocks connections from foreign data centers").
14. **Dependencies:** `axios`, `pdf-parse`. Relay: PHP + cURL (`mpesa.php`).
15. **Files:** `src/services/verifyMpesa.ts`, `src/routes/verifyMpesaRoute.ts`, `mpesa.php`.

### 5.7 Smart router — provider detection (`runSmartVerify`)

Verified decision order in `src/services/verifyUniversal.ts`:

| # | Condition on trimmed `reference` | Extra fields | Provider |
|---|---|---|---|
| 0 | not new-CBE, not legacy-CBE-URL, and length ∉ {10, 12, 16} | — | `400 'Invalid reference length for automatic sorting.'` |
| 1 | length 16 and `/^\d{3}/` | must have no `suffix`/`phoneNumber` | Dashen |
| 2 | legacy CBE URL | no `phoneNumber`; `suffix` optional but must be 8 chars | CBE legacy |
| 3 | length 12 and starts with `FT` | `suffix` required: 8 chars → CBE, 5 chars → Abyssinia, else 400 | CBE / BOA |
| 4 | new CBE token/URL | no `suffix`/`phoneNumber` | CBE new |
| 5 | `/^[A-Za-z0-9]{10}$/` and no `suffix` and no `phoneNumber` | — | **Telebirr** |
| 6 | length 10 with `phoneNumber` | phone starts `251`, length 10–12 | CBE Birr |
| 7 | anything else | — | `400 'The provided reference does not match any recognised provider format.'` |

Consequences: an M-Pesa id of 10 characters goes to Telebirr (row 5); a 12-character Telebirr-looking reference (the README's own Telebirr example `CE2513001XYT` is 12 characters) is rejected; providers are inferred only from shape. **In your integration, the customer (or checkout) should select the provider explicitly**, as `POST /admin/verify-payment` does ("Smart router infers the provider from reference shape — for products the buyer explicitly picked one, so trust that choice and call the service directly").

Response shaping in `src/routes/verifyUniversalRoute.ts`: if `data.success` exists (CBE, Dashen, BOA results), the object is returned flat (`{success:true, payer, …}`); otherwise (Telebirr, CBE Birr) it is wrapped (`{success:true, data:{…}}`).

### 5.8 Amount and receiver matching helpers (`src/utils/paymentMatch.ts`)

These are the only "is this *my* payment?" checks in the repository. Verified code:

```ts
// src/utils/paymentMatch.ts
export function normalisePhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  if (d.startsWith('251')) return d;
  if (d.startsWith('09') || d.startsWith('07')) return '251' + d.slice(1);
  return d;
}

export function maskCbeAccount(account: string): string | null {
  const normalized = account.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (normalized.length < 5) return null;
  return `${normalized[0]}***${normalized.slice(-4)}`;
}

export function cbeAccountMatches(verifiedAccount: string | null, merchantAccount: string): boolean {
  if (verifiedAccount === null) return false;
  const normalizedVerified = normaliseCbeMaskToken(verifiedAccount);
  const canonicalVerified = normalizedVerified.includes('*')
    ? `${normalizedVerified[0]}***${normalizedVerified.slice(-4)}`
    : maskCbeAccount(normalizedVerified);
  const canonicalMerchant = maskCbeAccount(merchantAccount);
  if (!canonicalVerified || !canonicalMerchant) return false;
  return canonicalVerified === canonicalMerchant;
}

export function extractPaymentDetails(data: unknown, provider: string): PaymentDetails {
  const d = data as Record<string, unknown>;
  switch (provider.toLowerCase()) {
    case 'telebirr':
      return {
        amount: d.settledAmount != null ? parseFloat(String(d.settledAmount)) : null, // ⚠ "1,500.00 Birr" → 1
        account: typeof d.creditedPartyAccountNo === 'string' ? d.creditedPartyAccountNo : null,
      };
    case 'cbe':       return { amount: number(d.amount), account: d.receiverAccount };
    case 'dashen':    return { amount: number(d.transactionAmount), account: null };
    case 'abyssinia': return { amount: number(d.amount), account: d.receiverAccount };
    case 'cbebirr':   return { amount: parseFloat(d.paidAmount ?? d.amount), account: d.creditAccount };
    default:          return { amount: null, account: null };   // ⚠ includes 'mpesa'
  }
}

export function accountMatches(verifiedAccount: string | null, merchantAccount: string): boolean {
  if (verifiedAccount === null) return true;                     // ⚠ skips the check
  // phone-like on both sides → masked "2519****1234" prefix/suffix match or normalised equality
  // otherwise → exact string equality
}
```
(`cbe`/`dashen`/`abyssinia`/`cbebirr` cases abbreviated above; see the file for exact typeof checks.)

Important properties:

- A CBE masked account keeps only the **first character and last 4 digits**. Two different accounts with the same first digit and last 4 digits are indistinguishable. Combine with the receiver **name** check (§11.4).
- `accountMatches(null, …) === true` — fail-open. Use fail-closed in your code.
- In `POST /admin/verify-payment`, CBE uses `accountMatches` (exact equality), not `cbeAccountMatches`, so a masked CBE receiver never matches a full merchant account number there. `paymentLinks.ts` uses `cbeAccountMatches` correctly.

### 5.9 Reference implementation of order confirmation (`POST /payment-links/:id/confirm`)

This is the closest thing in the repository to "verify a payment for an order". Verified sequence in `src/routes/paymentLinks.ts`:

1. Validate `reference`, `provider`, `buyerName`, `buyerEmail` (required), `buyerPhone` (required for `cbebirr`).
2. Load the payment link with payout accounts; reject if not `ACTIVE` (or expired).
3. Reject if `provider` is not in `acceptedProviders`.
4. `pickPayoutAccountForProvider` — exactly one payout account must allow the provider, else 422.
5. **Duplicate check:** `SELECT … FROM Order WHERE UPPER(reference) = UPPER(?)`; if found → `409 {code:'REFERENCE_ALREADY_USED', alreadyOwnedByCurrentBuyer, existingOrder}`.
6. Sold-out check (`maxBuyers`).
7. Build verification input (BOA: buyer `suffix`; CBE legacy URL: suffix derived from the **merchant** payout account's last 8 digits; other CBE FT refs: buyer `suffix`; CBE Birr: buyer phone).
8. `runSmartVerify(...)` — provider detected from shape; **the detected provider is not compared with the claimed `provider`**.
9. `extractPaymentDetails(data, claimedProvider)`; amount must be non-null and `>= fixedAmount` (overpayment accepted, no upper bound).
10. Receiver check: `cbeAccountMatches` for CBE, `accountMatches` otherwise.
11. `prisma.order.create({ reference: normalizedReference (UPPER), status: 'PAID', amountPaid: verifiedAmount, … })`. A concurrent duplicate hits the `@unique` constraint → Prisma `P2002` → 409.
12. Emit `payment_link.paid` webhook, send buyer e-mail.

What it does **not** do: check transaction status, check the transaction date against the order date (an old receipt not yet recorded in this database is accepted), compare payer identity, or record failed attempts.

---

## 6. Receipt Image Verification

### 6.1 Extraction is not verification

| | Extracting from a receipt image | Verifying a real transaction |
|---|---|---|
| Input | A screenshot the customer controls | A reference queried at the provider's own receipt service |
| What it proves | That the image *shows* certain text | That the provider currently publishes a receipt with these details |
| Can be forged? | Yes — trivially edited, or a real receipt of someone else's payment | Only by compromising the provider endpoint or your connection to it |
| Allowed effect in your system | Pre-fill a reference for the customer; route to the right verifier | Move a payment to `VERIFIED` (if amount/receiver/status/date also match) |

In the repository, image verification = **Mistral reads the image → outputs `{type, transaction_id | transaction_number}`** → optionally calls `verifyTelebirr` or `verifyCBE` with that reference. Only the second step touches a provider.

### 6.2 Implementation (verified, `src/services/verifyImage.ts`)

`verifyImageHandler` is an **array of two Express handlers**: `upload.single("file")` and the async handler. Mounted as `app.post('/verify-image', verifyImageGate, verifyImageHandler)`.

1. **Upload handling:** `multer({ dest: "uploads/" })` — files are written to a local `uploads/` directory with random names. **No `limits` (size), no `fileFilter` (type).** Any file type and size is accepted. The field name must be `file`. The temp file is deleted in `finally`.
2. **Accepted formats:** not checked. The image is always sent to Mistral as `data:image/jpeg;base64,…` regardless of its real type. In practice JPEG/PNG/WebP screenshots work if Mistral accepts them; PDFs or HEIC are not handled.
3. **Pre-processing:** none (no resize, rotate, re-encode, EXIF strip).
4. **Credits:** before calling Mistral, `Workspace.imageCredits` is decremented atomically (`updateMany … imageCredits > 0`); out of credits → 402. Refunded when Mistral throws (503) or returns empty content (500). **Not refunded** when the model returns malformed JSON (`JSON.parse` throws → generic 500) or an unknown type (422).
5. **AI provider:** Mistral, model **`ministral-14b-2512`**, `responseFormat: { type: "json_object" }`, client created at module load with `process.env.MISTRAL_API_KEY!`. No timeout is set on the Mistral call. `tesseract.js` / `eng.traineddata` are **not used**.
6. **Prompt (verbatim, abridged only in whitespace):**
   ```text
   You are a payment receipt analyzer. Based on the uploaded image, determine:
   - If the receipt was issued by Telebirr or the Commercial Bank of Ethiopia (CBE).
   - If it's a CBE receipt, extract the transaction ID (usually starts with 'FT').
   - If it's a Telebirr receipt, extract the transaction number (usually 10 uppercase alphanumeric characters; CBE Birr receipts also use this format).
   Rules:
   - CBE receipts usually include a purple header with the title "Commercial Bank of Ethiopia" and a structured table.
   - Telebirr receipts are typically green with a large minus sign before the amount.
   - CBE receipts may mention Telebirr (as the receiver) but are still CBE receipts.
   Return this JSON format exactly, with no extra prose:
   { "type": "telebirr" | "cbe", "transaction_id"?: "FTxxxx" (if CBE), "transaction_number"?: "string" (if Telebirr / CBE Birr) }
   ```
7. **Bank identification:** entirely by the model, from visual cues in the prompt. Only two classes exist: `telebirr` and `cbe`. Dashen, BOA, M-Pesa, CBE Birr and new-format CBE (token) receipts are not supported; a CBE Birr receipt is likely to be labelled `telebirr` and then fail Telebirr verification.
8. **Reference extraction:** the model's `transaction_id` (CBE) or `transaction_number` (Telebirr). No format validation is applied to the returned value.
9. **Response without `autoVerify`** (`?autoVerify` absent or not exactly `"true"`):
   ```json
   { "type": "telebirr", "reference": "<transaction_number>", "forward_to": "/verify-telebirr" }
   { "type": "cbe", "reference": "<transaction_id>", "forward_to": "/verify-cbe", "accountSuffix": "required_from_user" }
   ```
10. **`autoVerify=true`:**
    - Telebirr: `data = await verifyTelebirr(ref)` → **always** responds `{ verified: true, type: "telebirr", reference, details: data }` — **even when `data` is `null`** (receipt not found). Only a thrown error changes the response (502 for `TelebirrVerificationError`, 500 otherwise).
    - CBE: requires form field `suffix` (else `400 "Account suffix is required for CBE verification in autoVerify mode"`); `data = await verifyCBE(ref, suffix)` → **always** `{ verified: true, type: "cbe", reference, details: data }`, even when `data.success === false`.
    - Therefore `verified: true` means "a verification call was made", not "the payment exists". Callers must inspect `details` (Telebirr: non-null; CBE: `details.success === true`).
11. **Extraction succeeds, verification fails:** as above, a 200 response with `verified: true` and a null/failed `details` — a defect you must not copy.
12. **Extraction fails:** model returns a type other than `telebirr`/`cbe` or omits the reference → `422 {"error":"Unknown or unrecognized receipt type"}`; model returns non-JSON → `500 {"error":"Something went wrong processing the image."}`; Mistral unreachable → `503`, credit refunded.
13. **Response format note:** image responses use `{ error }` without `success`, unlike other endpoints.

### 6.3 What to do in your integration (recommendation)

- Treat OCR output as **`ExtractedCandidate { provider?, reference?, amount?, confidence }`**, store it on the verification record with `source = 'RECEIPT_IMAGE'`, then run the normal reference verification and matching. If verification fails, the payment goes to `FAILED` or `REQUIRES_MANUAL_REVIEW` — never `PAID`.
- Validate the extracted reference with the same provider regexes before calling a verifier (prevents prompt-injected strings reaching outbound URLs).
- Enforce upload limits (e.g. 5 MB, `image/jpeg|png|webp` by magic bytes), keep images out of web roots, and set a retention period.
- Optionally ask the model for amount and receiver too, but only use them to **flag discrepancies**, never to approve.

---

## 7. Reusable Source Files and Functions

### 7.1 Function inventory

| File | Export | Signature (verified) | Internal deps | External deps | Must adapt? |
|---|---|---|---|---|---|
| `src/services/verifyCBE.ts` | `interface VerifyResult` | `{ success: boolean; payer?; payerAccount?; receiver?; receiverAccount?; amount?: number; date?: Date; reference?; reason?: string \| null; error?; statusCode?: number }` | — | — | No |
| | `verifyCBE` | `(reference: string, accountSuffix?: string) => Promise<VerifyResult>` | `cbeReference.ts`, logger | — | Logger |
| | `verifyCBELegacy` | `(reference: string, accountSuffix: string) => Promise<VerifyResult>` | `parseCBEReceipt` (private) | `axios`, `pdf-parse`, `puppeteer`, `https` | TLS agent, Puppeteer optional, add timeout to PDF re-download, URL-encode |
| | `verifyCBENew` | `(token: string) => Promise<VerifyResult>` | `mapNewCBEReceipt` (private) | `axios`, `https` | Validate body; TLS agent; env for app headers |
| `src/utils/cbeReference.ts` | `extractNewCbeToken`, `isNewCbeReference`, `extractLegacyCbeUrlData`, `isLegacyCbeUrlReference`, `isLegacyCbeReference` | `(input: string) => string \| null / boolean / {reference, suffix} \| null` | — | — | No |
| `src/services/verifyTelebirr.ts` | `interface TelebirrReceipt` | 13 string fields (§5.2) | — | — | No |
| | `verifyTelebirr` | `(reference: string, opts?: { acceptOwnedRejection?: boolean }) => Promise<TelebirrReceipt \| null>`; throws `TelebirrVerificationError` | private scraper/pool functions | `axios`, `cheerio` | Logger; validate & encode reference; reads `process.env` directly |
| | `class TelebirrVerificationError` | `extends Error { details?: string; kind: 'transport' \| 'domain' \| 'cancelled' \| 'upstream_rejected' }` | | | No |
| | `getTelebirrProxyDescriptors` | `(env?: NodeJS.ProcessEnv) => TelebirrProxyDescriptor[]` | | | Remove `leul.et` label logic (cosmetic) |
| | `probeTelebirrProxyPool` | `(reference: string, env?) => Promise<TelebirrProbeDetails>` | `types/statusProbe.ts` | | Optional |
| `src/services/verifyDashen.ts` | `verifyDashen` | `(transactionReference: string) => Promise<DashenVerifyResult>` | logger | `axios`, `pdf-parse`, `https` | Retry policy (don't retry 404), TLS agent, timeout |
| `src/services/verifyAbyssinia.ts` | `verifyAbyssinia` | `(reference: string, suffix: string) => Promise<VerifyResult>` | `VerifyResult` type from `verifyCBE.ts` | `axios` | Logger (logs full response at debug) |
| `src/services/verifyCBEBirr.ts` | `verifyCBEBirr` | `(receiptNumber: string, phoneNumber: string) => Promise<CBEBirrReceipt \| { success: false; error: string }>` | logger | `axios`, `pdf-parse` | Remove PDF-text logging; stricter validity; encode params |
| `src/services/verifyMpesa.ts` | `verifyMpesa` | `(transactionId: string) => Promise<MpesaVerifyResult>` | logger | `axios`, `pdf-parse` | **Replace hard-coded fallback URL**; add validity check |
| `src/services/verifyUniversal.ts` | `runSmartVerify` | `(input: SmartVerifyInput, opts?: { acceptOwnedRejection?: boolean }) => Promise<SmartVerifyResult>` | all services, `cbeReference.ts`, `smartVerifyReference.ts` | — | Optional; prefer explicit provider |
| | `isTelebirrServerFailure` | `(r: SmartVerifyResult) => boolean` | | | |
| `src/utils/smartVerifyReference.ts` | `isTenCharacterReference`, `selectsSmartTelebirr` | `(s: string) => boolean`, `(input: unknown) => boolean` | | | No |
| `src/utils/paymentMatch.ts` | `normalisePhone`, `maskCbeAccount`, `cbeAccountMatches`, `isValidMerchantAccount`, `extractPaymentDetails`, `accountMatches` | see §5.8 | | | Fix Telebirr amount, add M-Pesa, fail-closed on null |
| `src/services/verifyImage.ts` | `verifyImageHandler` | `RequestHandler[]` | `verifyTelebirr`, `verifyCBE`, prisma | `@mistralai/mistralai`, `multer`, `fs` | **Rewrite** as framework-neutral `extractReceipt(buffer)`; drop credits |
| `src/utils/safeEqual.ts` | `safeEqual` | `(supplied: unknown, expected: string) => boolean` | | `crypto` | No (useful for webhook/relay secrets) |
| `src/types/pdf-parse.d.ts` | module declaration | | | | Copy, or install `@types/pdf-parse` |
| `verify.php`, `telebirrReceiptOutcome.php`, `mpesa.php` | relay scripts | `GET ?reference=&key=` | | PHP cURL, DOM | Move key to env; keep TLS on |

### 7.2 Minimal file set to copy

```text
Reference verification (required):
  src/services/verifyCBE.ts
  src/services/verifyTelebirr.ts
  src/services/verifyDashen.ts
  src/services/verifyAbyssinia.ts
  src/services/verifyCBEBirr.ts
  src/services/verifyMpesa.ts            (only if you accept M-Pesa)
  src/utils/cbeReference.ts
  src/utils/paymentMatch.ts              (as a starting point; fix per §16)
  src/types/statusProbe.ts               (type-only import from verifyTelebirr.ts)
  src/types/pdf-parse.d.ts
  + a logger shim exporting default { info, warn, error, debug }

Optional:
  src/services/verifyUniversal.ts, src/utils/smartVerifyReference.ts  (shape-based detection)
  src/services/statusProbeService.ts                                (health probes)
  verify.php, telebirrReceiptOutcome.php, mpesa.php                 (relays in Ethiopia)
  src/tests/telebirrVerification.test.ts                            (pattern for relay tests)

Do not copy (SaaS-specific):
  src/middleware/*, src/routes/*, src/queues/*, src/config/*, prisma/*, src/utils/{prisma,workspace*,resolveOwner,purchaseEmail,…}
```

### 7.3 Every import inside the copied services points to `../utils/logger`

All services do `import logger from '../utils/logger'`. Provide a shim with the same default export, e.g. (example, not from the repository):

```ts
// src/modules/payments/verifiers/vendor/logger.ts  — example shim
import { yourAppLogger } from '../../../../common/logger';
const noop = () => undefined;
// Redact by default: the vendored services log references, phone numbers and full PDF text.
export default {
  info: noop,
  debug: noop,
  warn: (msg: string) => yourAppLogger.warn({ component: 'payment-verifier' }, String(msg).slice(0, 200)),
  error: (msg: string) => yourAppLogger.error({ component: 'payment-verifier' }, String(msg).slice(0, 200)),
};
```

Then change the import path in each vendored file, or keep the same relative layout (`vendor/services/*.ts`, `vendor/utils/logger.ts`).

### 7.4 Code changes recommended when vendoring (minimal patch list)

| File | Change | Why |
|---|---|---|
| all services | `encodeURIComponent(reference)` / validated input before building URLs | Prevent path/query injection (`?`, `&`, `/`, `..`) |
| `verifyCBE.ts`, `verifyDashen.ts` | Remove `rejectUnauthorized: false` or make it an explicit, logged opt-in per provider | TLS MITM risk (§14.5) |
| `verifyCBE.ts` (`verifyCBENew`) | After the 200, return failure unless `id`, `amountCredited`, `creditAccountNo` are present | Defect |
| `verifyCBE.ts` (Puppeteer) | Add `timeout` to the PDF re-download; check `detectedPdfUrl` host is `*.cbe.com.et`; reuse one browser or gate concurrency | SSRF, resource use |
| `verifyDashen.ts` | Stop retrying on 4xx; lower per-attempt timeout (e.g. 15 s) | Latency, load on provider |
| `verifyMpesa.ts` | Replace `https://leul.et/mpesa.php` with `process.env.MPESA_RELAY_URL` (or remove); fail if `transactionId` or `amount` missing | Independence, defect |
| `verifyCBEBirr.ts` | Remove `logger.info(pdfText)`; require `receiptNumber`, amount and `transactionStatus` | PII, defect |
| `paymentMatch.ts` | Strip commas and units before `parseFloat`; add `mpesa`; `accountMatches(null)` → `false` | Defects |
| `verifyTelebirr.ts` | Optionally move proxy runtime state to Redis for multi-instance consistency | Per-process circuit state |

---

## 8. Dependencies and Environment Configuration

### 8.1 npm packages

**A. Reference verification (required):**

```bash
npm install axios@^1.9.0 pdf-parse@^1.1.1 cheerio@^1.0.0
# or: pnpm add axios pdf-parse cheerio
```

**B. CBE legacy Puppeteer fallback (optional):**

```bash
npm install puppeteer@^24.8.2
# Puppeteer downloads its own Chrome by default. To use a system Chromium instead:
#   PUPPETEER_SKIP_DOWNLOAD=true npm install puppeteer   and set PUPPETEER_EXECUTABLE_PATH
```

**C. Receipt image extraction (optional):**

```bash
npm install @mistralai/mistralai@^1.6.0
npm install multer@1.4.5-lts.2 && npm install -D @types/multer   # Express only; NestJS has FileInterceptor (uses multer)
```

**D. Optional infrastructure:** `bullmq` (async verification jobs, requires Redis), your ORM (Prisma/TypeORM/…), `zod` or `class-validator` for DTOs.

**E. Dev:** `typescript`, `@types/node`. `pdf-parse` has no bundled types; copy `src/types/pdf-parse.d.ts` or `npm i -D @types/pdf-parse`.

**Not needed:** `tesseract.js`, `body-parser`, `uuid`, `winston`, `cors`, `dotenv`, `express` (unless you use it), `prisma` (unless you use it).

> `pdf-parse@1.1.1` note (general knowledge about that package, not from this repository): its `index.js` runs a self-test that reads `./test/data/05-versions-space.pdf` when `module.parent` is undefined, which can fail in some bundlers/ESM setups. If you hit `ENOENT … 05-versions-space.pdf`, import `pdf-parse/lib/pdf-parse.js` directly.

### 8.2 Browser / system dependencies (only if Puppeteer is enabled)

From the repository's `Dockerfile` (Ubuntu): `libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libgbm1 libasound2t64 libpangocairo-1.0-0 libxss1 libgtk-3-0 libxshmfence1 libglu1 chromium`. Allow `/dev/shm` or keep `--disable-dev-shm-usage`. Budget ~150–300 MB RAM per concurrent browser.

### 8.3 External services contacted

| Service | Used for | Required? |
|---|---|---|
| `apps.cbe.com.et:100` | CBE legacy PDF | If CBE legacy accepted |
| `mb.cbe.com.et` | CBE new JSON | If CBE new accepted |
| `transactioninfo.ethiotelecom.et` | Telebirr receipt HTML | If Telebirr accepted |
| Your Telebirr relay (`verify.php`) in Ethiopia | Fallback for geo-blocking | If your server is outside Ethiopia |
| `receipt.dashensuperapp.com` | Dashen PDF | If Dashen accepted |
| `cs.bankofabyssinia.com` | BOA JSON | If BOA accepted |
| `cbepay1.cbe.com.et` | CBE Birr PDF | If CBE Birr accepted |
| `m-pesabusiness.safaricom.et` | M-Pesa JSON+PDF | If M-Pesa accepted |
| Your M-Pesa relay (`mpesa.php`) | Fallback | Optional |
| `api.mistral.ai` (via SDK) | Receipt image extraction | Only for images |
| ~~`leul.et`~~, ~~`verifyapi.leulzenebe.pro`~~ | Original developer's relay / hosted API | **Do not use** |

Outbound firewall allow-listing these hosts (and nothing else) for the verifier process is recommended.

### 8.4 Environment variables

**Read by the reusable services (verified):**

| Variable | File | Default | Meaning |
|---|---|---|---|
| `CBE_APP_ID` | `verifyCBE.ts` | hard-coded value in source | `x-app-id` for CBE new JSON API |
| `CBE_APP_VERSION` | `verifyCBE.ts` | hard-coded value in source | `x-app-version` for CBE new JSON API |
| `PUPPETEER_EXECUTABLE_PATH` | `verifyCBE.ts` | Puppeteer's bundled browser | Chromium path |
| `SKIP_PRIMARY_VERIFICATION` | `verifyTelebirr.ts`, `verifyMpesa.ts` | `false` | `"true"` skips the direct Ethio Telecom / Safaricom call |
| `FALLBACK_PROXIES` | `verifyTelebirr.ts` | empty | Comma-separated Telebirr relay URL prefixes ending in `reference=` |
| `TELEBIRR_PROXY_KEY` | `verifyTelebirr.ts` | empty | Appended as `&key=` to relay URLs |
| `TELEBIRR_PROXY_LABELS` | `verifyTelebirr.ts` | auto | Display labels (status only) |
| `TELEBIRR_PROXY_TIMEOUT_MS` | `verifyTelebirr.ts` | 18000 | Per relay request |
| `TELEBIRR_HEDGE_DELAY_MS` | `verifyTelebirr.ts` | 1000 | Delay before starting next relay in parallel |
| `TELEBIRR_PROXY_COOLDOWN_MS` | `verifyTelebirr.ts` | 60000 | Circuit open duration |
| `TELEBIRR_PROXY_FAILURE_THRESHOLD` | `verifyTelebirr.ts` | 2 | Transport failures before opening circuit |
| `TELEBIRR_MAX_PARALLEL_PROXIES` | `verifyTelebirr.ts` | 2 (max 4) | Concurrent relay requests |
| `TELEBIRR_TOTAL_TIMEOUT_MS` | `verifyTelebirr.ts` | 20000 | Whole relay pool deadline |
| `TELEBIRR_OWNED_REJECTION_RELAY_URL` | `verifyTelebirr.ts` | unset | Relay URL (exactly as in `FALLBACK_PROXIES`) whose `upstream_rejected` marker is trusted as "not found" |
| `MPESA_PROXY_KEY` | `verifyMpesa.ts` | empty | Key for the (hard-coded) M-Pesa relay |
| `MISTRAL_API_KEY` | `verifyImage.ts` | — | Mistral API key |
| `STATUS_PROBE_*`, `STATUS_PROBE_TIMEOUT_MS`, `STATUS_PROBE_SLOW_MS`, `STATUS_MONITOR_SECRET` | `statusProbeService.ts` etc. | — | Health probes (optional) |

**SaaS-only (do not need):** `PORT`, `NODE_ENV`, `LOG_LEVEL`, `DATABASE_URL`, `ADMIN_SECRET`, `DASHBOARD_SECRET`, `REDIS_URL`, `WEBHOOK_QUEUE_CONCURRENCY`, `NOTIFICATION_QUEUE_CONCURRENCY`, `RESEND_API_KEY`, `TELEGRAM_BOT_TOKEN`, `VERITAS_*`, `SOURCE_COMMIT`.

**Proposed for your integration (new):**

```env
# Provider enablement and merchant receiving accounts (your own accounts)
PAYMENTS_ENABLED_PROVIDERS=TELEBIRR,CBE,ABYSSINIA,DASHEN,CBE_BIRR
PAYMENTS_TELEBIRR_RECEIVER=2519XXXXXXXX
PAYMENTS_TELEBIRR_RECEIVER_NAME="YOUR BUSINESS NAME"
PAYMENTS_CBE_RECEIVER_ACCOUNT=1000XXXXXXXXX
PAYMENTS_CBE_RECEIVER_NAME="YOUR BUSINESS NAME"
PAYMENTS_ABYSSINIA_RECEIVER_ACCOUNT=XXXXXXXX
PAYMENTS_DASHEN_RECEIVER_NAME="YOUR BUSINESS NAME"
PAYMENTS_CBEBIRR_RECEIVER=2519XXXXXXXX
PAYMENTS_MPESA_RECEIVER=2517XXXXXXXX
# Matching policy
PAYMENTS_AMOUNT_TOLERANCE_SANTIM=0
PAYMENTS_ALLOW_OVERPAYMENT=false
PAYMENTS_MAX_RECEIPT_AGE_HOURS=72
PAYMENTS_TZ=Africa/Addis_Ababa
# Relays you host in Ethiopia
FALLBACK_PROXIES=https://relay.your-domain.et/verify.php?reference=
TELEBIRR_PROXY_KEY=<random 32+ bytes>
TELEBIRR_OWNED_REJECTION_RELAY_URL=https://relay.your-domain.et/verify.php?reference=
MPESA_RELAY_URL=https://relay.your-domain.et/mpesa.php?reference=
MPESA_PROXY_KEY=<random 32+ bytes>
# Feature flags
PAYMENTS_CBE_PUPPETEER_FALLBACK=false
PAYMENTS_RECEIPT_OCR_ENABLED=false
MISTRAL_API_KEY=<secret>
```

### 8.5 Database requirements

The services need no database. Your integration needs a transactional relational database with unique constraints (PostgreSQL or MySQL) for the tables in §10. Redis is optional (job queue, distributed locks, shared circuit state).

### 8.6 Deployment requirements

- Network egress to the hosts in §8.3 — ideally **from an Ethiopian IP** for Telebirr and M-Pesa (README: "Telebirr's receipt pages … often block or timeout requests made from foreign IP addresses"; "Safaricom's M-Pesa API … strictly blocks connections from foreign data centers").
- If your backend runs abroad: deploy `verify.php` (+ `telebirrReceiptOutcome.php`) and `mpesa.php` on hosting in Ethiopia, over HTTPS, with your own secret key; or run a small Node "verifier worker" in Ethiopia that exposes only an authenticated internal API to your backend.
- Node.js ≥ 18 (the code uses global `performance`, `AbortController`; the repo's types target Node 22).
- Chromium only if Puppeteer fallback is enabled.

---

## 9. Proposed Integration Architecture

> Everything in §9–§13 is **proposed design**, not repository code, unless a file path is cited.

### 9.1 Principles

1. **Vendored verifiers stay dumb.** They fetch and parse; they never decide whether an order is paid.
2. **One normalised result type** for all providers, produced by thin adapters around the vendored functions.
3. **A matcher decides** (amount, receiver, status, date, currency) using *your* configuration.
4. **A claim table enforces "one transaction → one payment"** with a database unique constraint, inside the same DB transaction that marks the payment paid.
5. **Every attempt is recorded** (audit, retries, support).
6. **Framework-neutral core**; Express or NestJS only in the controller layer.

### 9.2 Folder structure

```text
src/
  modules/
    payments/
      controllers/
        payment-verification.controller.ts   # HTTP: verify, verify-receipt, status, providers
      services/
        payment-verification.service.ts      # orchestration: lock → verify → match → claim → mark
        payment-matching.service.ts          # amount/receiver/status/date rules
        receipt-extraction.service.ts        # Mistral (optional) → ExtractedCandidate
        payment-lifecycle.service.ts         # state machine, order hand-off
        provider-registry.ts                 # ProviderCode → PaymentVerifier
      verifiers/
        telebirr.verifier.ts                 # adapter around vendor verifyTelebirr
        cbe.verifier.ts                      # adapter around vendor verifyCBE
        dashen.verifier.ts
        abyssinia.verifier.ts
        cbebirr.verifier.ts
        mpesa.verifier.ts
        vendor/                              # copied repository files, MIT notice kept
          LICENSE.verifier-api
          services/verifyCBE.ts …            # minimally patched (§7.4)
          utils/cbeReference.ts, paymentMatch.ts, logger.ts (shim)
          types/pdf-parse.d.ts, statusProbe.ts
      interfaces/
        payment-verifier.interface.ts        # PaymentVerifier, VerifierOutcome, NormalizedTransaction
        provider-config.interface.ts
      dto/
        verify-reference.dto.ts
        verify-receipt.dto.ts
        verification-status.dto.ts
      entities/                              # ORM models (§10)
        payment.entity.ts  payment-verification.entity.ts  verification-attempt.entity.ts
        transaction-claim.entity.ts  payment-provider.entity.ts
      jobs/
        verify-payment.job.ts                # async worker (BullMQ or your queue)
      utils/
        money.ts                             # parseEtbToSantim("1,500.00 Birr") → 150000
        reference-format.ts                  # per-provider regex + normalisation
        dates.ts                             # provider date strings → UTC Date
      payments.module.ts                     # NestJS module (or index.ts for Express wiring)
```

### 9.3 Component responsibilities

| Component | Responsibility | Must not |
|---|---|---|
| Vendor services | Talk to provider endpoints, parse receipts | Touch your DB, decide on orders |
| `*.verifier.ts` adapters | Validate provider-specific input, call vendor fn with timeout/abort, map to `VerifierOutcome` | Compare with order |
| `ProviderRegistry` | Look up enabled verifiers and their config | — |
| `PaymentMatchingService` | Pure function: `(NormalizedTransaction, PaymentExpectation, ProviderConfig) → MatchResult` | Do I/O |
| `PaymentVerificationService` | Idempotency, locking, recording attempts, calling verifier + matcher, claiming reference, state transition | Parse provider data |
| `PaymentLifecycleService` | Enforce state machine, notify Order module (`markOrderPaid`) | — |
| `ReceiptExtractionService` | Image → `ExtractedCandidate` | Change payment status beyond `VERIFYING` |
| Controller | AuthN/AuthZ (customer owns the payment), DTO validation, map results to HTTP | Business rules |
| Job worker | Run verification asynchronously with retry/backoff | — |

### 9.4 Core interfaces (example)

```ts
// interfaces/payment-verifier.interface.ts — example, not from the repository
export type ProviderCode = 'TELEBIRR' | 'CBE' | 'DASHEN' | 'ABYSSINIA' | 'CBE_BIRR' | 'MPESA';

export interface VerificationInput {
  provider: ProviderCode;
  reference: string;          // as entered by the customer (trimmed)
  accountSuffix?: string;     // CBE legacy (8 digits) / Abyssinia (5 digits)
  phoneNumber?: string;       // CBE Birr, 2519XXXXXXXX
}

export interface NormalizedTransaction {
  provider: ProviderCode;
  providerReference: string;       // reference as reported by the provider
  normalizedReference: string;     // your canonical form for the uniqueness constraint
  amountSantim: number | null;     // integer, 1 ETB = 100 santim
  currency: 'ETB';
  status: string | null;           // e.g. Telebirr transactionStatus, CBE Birr transactionStatus
  payerName: string | null;
  payerAccount: string | null;
  receiverName: string | null;
  receiverAccount: string | null;  // may be masked
  receiverAccountMasked: boolean;
  occurredAt: Date | null;         // converted from provider-local time (Africa/Addis_Ababa)
  raw: unknown;                    // vendor result, stored encrypted or minimised
}

export type VerifierOutcome =
  | { kind: 'FOUND'; tx: NormalizedTransaction }
  | { kind: 'NOT_FOUND'; message: string }                       // provider says no such receipt
  | { kind: 'INVALID_INPUT'; message: string }                   // fails format checks; do not call provider
  | { kind: 'PARSE_ERROR'; message: string }                     // receipt fetched but unusable → manual review
  | { kind: 'PROVIDER_UNAVAILABLE'; message: string; retryable: true };

export interface PaymentVerifier {
  readonly provider: ProviderCode;
  validate(input: VerificationInput): string | null;             // null = OK
  normalizeReference(input: VerificationInput): string;
  verify(input: VerificationInput, ctx: { timeoutMs: number }): Promise<VerifierOutcome>;
}

export interface PaymentExpectation {
  paymentId: string;
  amountSantim: number;
  createdAt: Date;
  expiresAt: Date | null;
}

export interface ProviderConfig {
  provider: ProviderCode;
  enabled: boolean;
  receiverAccount: string;          // full account or phone
  receiverNames: string[];          // accepted holder names (upper-cased)
  allowMissingReceiverAccount: boolean; // e.g. Dashen: true only if name matching is acceptable to you
  requiredStatus?: RegExp;          // e.g. /^completed$/i for Telebirr — confirm with real receipts
}

export type MismatchReason =
  | 'AMOUNT_UNKNOWN' | 'AMOUNT_TOO_LOW' | 'AMOUNT_TOO_HIGH'
  | 'RECEIVER_UNKNOWN' | 'RECEIVER_MISMATCH' | 'RECEIVER_NAME_MISMATCH'
  | 'STATUS_NOT_COMPLETED' | 'TOO_OLD' | 'BEFORE_PAYMENT_CREATED' | 'CURRENCY';

export type MatchResult =
  | { ok: true }
  | { ok: false; reasons: MismatchReason[]; manualReview: boolean };
```

### 9.5 Provider-specific error mapping (adapters)

| Vendor result | `VerifierOutcome` |
|---|---|
| Telebirr returns receipt | `FOUND` |
| Telebirr returns `null` | `NOT_FOUND` (if the primary endpoint or your owned relay answered); otherwise consider `PROVIDER_UNAVAILABLE` |
| `TelebirrVerificationError` `kind: 'transport' \| 'cancelled'` | `PROVIDER_UNAVAILABLE` |
| `TelebirrVerificationError` `kind: 'domain'` (relay returned `success:false`, e.g. TLS error upstream, bad key) | `PROVIDER_UNAVAILABLE` (alert if it repeats — it may be a misconfigured key) |
| CBE `success:false, statusCode:404` | `NOT_FOUND` |
| CBE `statusCode:502` / "Both direct and Puppeteer failed" | `PROVIDER_UNAVAILABLE` |
| CBE "Could not extract all required fields" / "Error parsing PDF" | `PARSE_ERROR` |
| CBE new `success:true` but missing id/amount/receiver | `PARSE_ERROR` |
| Dashen "Failed to fetch receipt after 5 attempts" | `PROVIDER_UNAVAILABLE` (cannot distinguish 404 — see §16) |
| Dashen "Could not extract required fields" | `PARSE_ERROR` |
| BOA "API returned error status" / "No transaction data" | `NOT_FOUND` |
| BOA "Failed to verify Abyssinia transaction" (exception) | `PROVIDER_UNAVAILABLE` |
| CBE Birr `HTTP …` / exception | `PROVIDER_UNAVAILABLE` |
| CBE Birr "Failed to parse receipt data" | `PARSE_ERROR` |
| M-Pesa `API Error: …` | `NOT_FOUND` |
| M-Pesa "both primary and fallback" / "Request failed" | `PROVIDER_UNAVAILABLE` |
| M-Pesa `success:true` with no `transactionId` or `amount` | `PARSE_ERROR` |

---

## 10. Database Design

### 10.1 Entities

```text
Order (existing) 1───* Payment 1───* PaymentVerification 1───* VerificationAttempt
                         │                     │
                         │ 0..1                 └─ optional ReceiptUpload
                         └──── TransactionClaim (unique provider + normalizedReference)
PaymentProvider (config, one row per ProviderCode)
```

| Entity | Purpose | Key fields | Constraints / indexes |
|---|---|---|---|
| **PaymentProvider** | Enable/disable providers, receiver accounts, policy | `code` PK (`ProviderCode`), `enabled`, `receiverAccount`, `receiverNames` (JSON), `requiresSuffix`, `requiresPhone`, `allowMissingReceiverAccount`, `requiredStatusPattern`, `updatedAt` | PK on `code` |
| **Payment** | One payment intent for an order | `id`, `orderId` FK, `providerCode` FK (nullable until chosen), `expectedAmountSantim` (int), `currency` (`ETB`), `status` (enum §11), `expiresAt`, `verifiedAmountSantim`, `verifiedAt`, `paidAt`, `failureReason`, `version` (int, optimistic lock), `createdAt`, `updatedAt` | index `(orderId)`; index `(status, expiresAt)`; **at most one non-terminal payment per order** (partial unique index on `orderId WHERE status IN ('PENDING','VERIFYING','VERIFIED')` in PostgreSQL; in MySQL enforce with a generated column `activeOrderId = IF(status IN (…), orderId, NULL)` + unique) |
| **PaymentVerification** | One customer submission (reference or receipt) | `id`, `paymentId` FK, `method` (`REFERENCE` \| `RECEIPT_IMAGE`), `providerCode`, `submittedReference`, `normalizedReference`, `accountSuffix` (encrypted), `phoneNumber` (encrypted), `extractedCandidate` (JSON, images), `outcome` (`PENDING`, `MATCHED`, `MISMATCH`, `NOT_FOUND`, `UNAVAILABLE`, `PARSE_ERROR`, `DUPLICATE`, `INVALID_INPUT`), `mismatchReasons` (JSON), `normalizedTx` (JSON, minimised), `idempotencyKey`, `requestedBy` (user id), `requestIp`, `createdAt`, `completedAt` | unique `(paymentId, idempotencyKey)`; index `(providerCode, normalizedReference)`; index `(paymentId, createdAt)` |
| **VerificationAttempt** | Each outbound try (retries) | `id`, `verificationId` FK, `attemptNo`, `startedAt`, `durationMs`, `outcomeKind` (`VerifierOutcome.kind`), `errorMessage` (truncated, no PII), `route` (`primary` \| `relay:<label>` \| `puppeteer`), `nextRetryAt` | unique `(verificationId, attemptNo)` |
| **TransactionClaim** ("TransactionReference") | Global guard: a provider transaction can pay exactly one payment | `id`, `providerCode`, `normalizedReference`, `paymentId` FK, `orderId`, `amountSantim`, `claimedAt`, `releasedAt` (null; set only by an admin refund/reversal workflow) | **unique `(providerCode, normalizedReference)`**; unique `(paymentId)` |
| **ReceiptUpload** (optional) | Stored receipt image metadata | `id`, `verificationId`, `storageKey`, `sha256`, `mime`, `sizeBytes`, `deleteAfter` | unique `(sha256, verificationId)`; index `sha256` (detect the same screenshot reused across orders) |

### 10.2 Reference normalisation for the unique key

| Provider | Normalised reference (recommendation) |
|---|---|
| TELEBIRR | `reference.trim().toUpperCase()` (10 chars). After verification, prefer the provider's `receiptNo`. |
| CBE legacy | upper-cased `FT…` reference (12 chars), **without** suffix. Legacy URL → extracted `FT` reference. Prefer the PDF's `Reference No. (VAT Invoice No)`. |
| CBE new | the JSON `id` returned by CBE (not the token), upper-cased. Until verified, use `TOKEN:<token>` for the verification row only. |
| DASHEN | `transactionReference` from the PDF, upper-cased. |
| ABYSSINIA | `reference` returned by the API (`Transaction Reference`), upper-cased. |
| CBE_BIRR | `receiptNumber` from the PDF, upper-cased. |
| MPESA | `transactionId` from the PDF, upper-cased. |

Claim on the **provider-reported** reference, not only the user's input, so that different spellings (URL vs token vs FT ref) of the same transaction collide.

> Cross-provider collisions: a CBE→Telebirr transfer may appear on both a CBE receipt and a Telebirr receipt with different references. If you accept both providers to the same receiving account, add a secondary heuristic check (same amount, same timestamp ±2 min, same payer) → `REQUIRES_MANUAL_REVIEW`.

### 10.3 Linking to an existing order

- Add `Payment.orderId` referencing your existing `orders.id`. Do **not** add verification columns to `orders`; the Order module only needs `status` and, optionally, `paidAt`/`paymentId`.
- `expectedAmountSantim` is copied from the order total at payment creation and never recomputed from the cart.
- The order becomes `PAID` only inside `PaymentLifecycleService.markPaid()` in the same DB transaction that inserts the `TransactionClaim` and sets `Payment.status = PAID`.

### 10.4 Example Prisma schema (adapt to your ORM)

```prisma
// Example (not from the repository) — PostgreSQL
enum PaymentStatus { PENDING VERIFYING VERIFIED PAID FAILED EXPIRED REQUIRES_MANUAL_REVIEW CANCELLED }
enum VerificationMethod { REFERENCE RECEIPT_IMAGE }
enum VerificationOutcome { PENDING MATCHED MISMATCH NOT_FOUND UNAVAILABLE PARSE_ERROR DUPLICATE INVALID_INPUT }

model PaymentProvider {
  code                        String   @id
  enabled                     Boolean  @default(false)
  receiverAccount             String
  receiverNames               Json     @default("[]")
  allowMissingReceiverAccount Boolean  @default(false)
  requiredStatusPattern       String?
  updatedAt                   DateTime @updatedAt
}

model Payment {
  id                   String        @id @default(cuid())
  orderId              String
  providerCode         String?
  expectedAmountSantim Int
  currency             String        @default("ETB")
  status               PaymentStatus @default(PENDING)
  expiresAt            DateTime?
  verifiedAmountSantim Int?
  verifiedAt           DateTime?
  paidAt               DateTime?
  failureReason        String?
  version              Int           @default(0)
  createdAt            DateTime      @default(now())
  updatedAt            DateTime      @updatedAt
  verifications        PaymentVerification[]
  claim                TransactionClaim?

  @@index([orderId])
  @@index([status, expiresAt])
  // + raw SQL migration: CREATE UNIQUE INDEX payment_one_active_per_order ON "Payment"("orderId")
  //   WHERE status IN ('PENDING','VERIFYING','VERIFIED','REQUIRES_MANUAL_REVIEW');
}

model PaymentVerification {
  id                  String              @id @default(cuid())
  paymentId           String
  payment             Payment             @relation(fields: [paymentId], references: [id])
  method              VerificationMethod
  providerCode        String
  submittedReference  String
  normalizedReference String?
  accountSuffixEnc    String?
  phoneNumberEnc      String?
  extractedCandidate  Json?
  outcome             VerificationOutcome @default(PENDING)
  mismatchReasons     Json?
  normalizedTx        Json?
  idempotencyKey      String
  requestedBy         String?
  requestIp           String?
  createdAt           DateTime            @default(now())
  completedAt         DateTime?
  attempts            VerificationAttempt[]

  @@unique([paymentId, idempotencyKey])
  @@index([providerCode, normalizedReference])
}

model VerificationAttempt {
  id             String              @id @default(cuid())
  verificationId String
  verification   PaymentVerification @relation(fields: [verificationId], references: [id])
  attemptNo      Int
  startedAt      DateTime            @default(now())
  durationMs     Int?
  outcomeKind    String?
  errorMessage   String?
  route          String?
  nextRetryAt    DateTime?

  @@unique([verificationId, attemptNo])
}

model TransactionClaim {
  id                  String    @id @default(cuid())
  providerCode        String
  normalizedReference String
  paymentId           String    @unique
  payment             Payment   @relation(fields: [paymentId], references: [id])
  orderId             String
  amountSantim        Int
  claimedAt           DateTime  @default(now())
  releasedAt          DateTime?

  @@unique([providerCode, normalizedReference])
}
```

`releasedAt` must never make a reference reusable automatically; keep the row (the unique constraint stays) and handle refunds as a separate business process.

---

## 11. Payment Verification Lifecycle

### 11.1 States

| State | Meaning | Terminal |
|---|---|---|
| `PENDING` | Payment created for an order; awaiting customer reference/receipt | no |
| `VERIFYING` | A verification is in progress (sync or queued job) | no |
| `VERIFIED` | Provider confirmed the transaction **and** all match rules passed; claim inserted | no (immediately followed by `PAID` in the same transaction in the simple design) |
| `PAID` | Order handed over as paid | yes |
| `FAILED` | Definitive negative (not found after retries, amount/receiver mismatch, duplicate) | yes for that payment; customer may start a new payment |
| `EXPIRED` | `expiresAt` passed without verification | yes |
| `REQUIRES_MANUAL_REVIEW` | Ambiguous: parse error, provider unavailable after retry budget, receiver unknown (masked/missing), name mismatch only, OCR-only evidence, suspected cross-provider duplicate | no (admin resolves to `PAID` or `FAILED`) |
| `CANCELLED` | Order cancelled before payment | yes |

### 11.2 Transitions

```text
PENDING ──submit──► VERIFYING ──FOUND+MATCH+claim ok──► VERIFIED ──► PAID
   ▲                    │
   │                    ├─ NOT_FOUND (retry budget left) ──► PENDING  (customer may resubmit; attempt recorded)
   │                    ├─ NOT_FOUND (budget exhausted) ───► FAILED
   │                    ├─ MISMATCH amount/receiver ───────► FAILED  (or REQUIRES_MANUAL_REVIEW if overpaid/underpaid policy says so)
   │                    ├─ claim unique violation ─────────► FAILED (outcome DUPLICATE)
   │                    ├─ PROVIDER_UNAVAILABLE ──► stay VERIFYING, schedule retry with backoff
   │                    │        └─ retry budget exhausted ► REQUIRES_MANUAL_REVIEW
   │                    └─ PARSE_ERROR / RECEIVER_UNKNOWN ► REQUIRES_MANUAL_REVIEW
   └─ (any non-terminal) ──expiresAt passed──► EXPIRED   (but a verification already in flight may finish; see 11.5)
REQUIRES_MANUAL_REVIEW ──admin approve (with claim)──► PAID
REQUIRES_MANUAL_REVIEW ──admin reject──► FAILED
```

### 11.3 Hard rules

1. **OCR/AI never moves a payment past `VERIFYING`.** An extracted reference is only an input to reference verification.
2. `VERIFIED`/`PAID` require **all**: verifier `FOUND`; amount match; receiver match (fail-closed); status matches `requiredStatus` where the provider exposes one (Telebirr, CBE Birr); `occurredAt` within the window; claim inserted successfully.
3. Every state change uses a conditional update (`WHERE id = ? AND status = ? AND version = ?`) so concurrent workers cannot both succeed.
4. The claim insert and `status = PAID` and the order update are one DB transaction.

### 11.4 Match rules (recommendation)

| Check | Rule |
|---|---|
| Amount | Parse to integer santim. Default: `verified == expected` (± configurable tolerance). The repository accepts any `>=`; if you allow overpayment, record the difference and flag for refund. Underpayment → `FAILED` (or manual review). Telebirr: use `settledAmount` (amount credited), **not** `totalPaidAmount` (includes fees). CBE Birr: the repository prefers `paidAmount` then `amount`; verify on real receipts which equals the merchant credit. |
| Receiver account | CBE: `cbeAccountMatches(verified, configured)` **and** receiver name match (mask keeps only 1st + last 4 digits). Telebirr: `accountMatches` with masked-phone logic; if paid to a bank via Telebirr, compare `creditedPartyAccountNo` to the bank account and `bankName`. BOA, CBE Birr, M-Pesa: normalised equality. Dashen: no account in receipt → `receiverName` must equal a configured name, else manual review. **Never treat a missing receiver as a match.** |
| Receiver name | Compare upper-cased, whitespace-collapsed names to `receiverNames`. Use as a second factor, not alone (names are not unique). |
| Status | Telebirr `transactionStatus`, CBE Birr `transactionStatus` must match the configured "success" value. Confirm actual strings from real receipts. |
| Date | `occurredAt >= payment.createdAt - skew` (e.g. 10 min) and `<= now + skew`, and not older than `PAYMENTS_MAX_RECEIPT_AGE_HOURS`. Telebirr `paymentDate` is `DD-MM-YYYY HH:MM:SS` local Ethiopian time; CBE Birr `YYYY-MM-DD HH:MM`; CBE legacy/Dashen/BOA/M-Pesa are `Date`s already parsed with the server's time zone — run your server with `TZ=Africa/Addis_Ababa` or re-parse from `raw`. |
| Currency | ETB only. |

### 11.5 Preventing one transaction being applied to multiple orders

1. **Database:** unique `(providerCode, normalizedReference)` on `TransactionClaim`, inserted in the same transaction as `PAID`. This is the real guarantee; the repository uses the same idea (`Order.reference @unique` + catching Prisma `P2002`).
2. **Normalise to the provider-reported id** so that URL/token/reference variants collide (§10.2).
3. **Pre-check** before calling the provider (cheap, gives a nicer error): if a claim exists → `DUPLICATE` immediately, without spending a provider call.
4. **Per-reference lock** while verifying (e.g. `SELECT … FOR UPDATE` on a `pending_reference_locks` row, Redis `SET NX` with TTL, or PostgreSQL `pg_advisory_xact_lock(hashtext(provider||ref))`) so two orders submitting the same reference concurrently do not both call the provider; the unique constraint still decides.
5. **Date window** blocks old receipts that predate the payment (the repository has no such check).
6. **Receipt image hash** (`ReceiptUpload.sha256`) flags the same screenshot submitted for several orders.
7. **Never delete claims.** Refunds/reversals mark `releasedAt` for audit, but a released reference must not be re-claimable without an admin action.

---

## 12. API Endpoint Documentation

### 12.1 Original repository endpoints (verified)

Common to all `/verify*` endpoints: authentication via `x-api-key: <key>` header or `?apiKey=<key>` query (§3.3); `Content-Type: application/json` for JSON bodies; responses may include `creditOutcome: "used" | "not_used" | "refunded"` on `/verify`, `/verify-telebirr`, `/verify-batch`. Generic middleware errors: `401` (no key), `403` (invalid key / missing permission), `402` (quota or plan), `429` (rate limit), `400 Invalid JSON in request body`. Example values below are illustrative; field **names and shapes** come from the code.

#### `POST /verify` — smart router
- **Body:** `{ "reference": string, "suffix"?: string, "phoneNumber"?: string }`
- **Flow:** `apiKeyAuth → verifyWebhookHook → rateLimiter → verifyQuotaGate → verifyUniversalRoute → runSmartVerify` (§5.7).
- **Success (CBE/Dashen/BOA — flat):** `{ "success": true, "payer": "…", "payerAccount": "1****1234", "receiver": "…", "receiverAccount": "1****5678", "amount": 500, "date": "…", "reference": "FT…", "reason": "…", "creditOutcome": "used" }`
- **Success (Telebirr/CBE Birr — wrapped):** `{ "success": true, "data": { …TelebirrReceipt or CBEBirrReceipt… }, "creditOutcome": "used" }`
- **Errors:** `400` (format/length/suffix/phone rules), `404` Telebirr not found, `422` provider failure, `502` Telebirr relay/transport or CBE service unavailable, `500` unexpected. Body `{ "success": false, "error": "…", "details"?: … }`.

#### `GET|POST /verify-cbe`
- **Body / query:** `reference` (FT ref, legacy URL, new token or new URL); `accountSuffix` (required for bare FT ref).
- **Success:** `200` + `VerifyResult` (flat, `success: true`).
- **Errors:** `400` `Missing or invalid reference.` / `Invalid CBE reference format.` / `Legacy CBE verification requires accountSuffix.`; `404` invalid/expired token; `502` CBE unavailable; `422` parse/other failures; `500` exception.

#### `POST /verify-telebirr`
- **Body:** `{ "reference": string }`
- **Success:** `{ "success": true, "data": TelebirrReceipt, "creditOutcome": "used" }`
- **Errors:** `400 Missing reference.`; `404 Receipt not found or could not be processed.`; `502 { error, details }` (relay/transport; credit refunded); `500 { error: 'Server error verifying Telebirr receipt.', message }`.

#### `GET|POST /verify-dashen`
- **Body / query:** `reference`.
- **Response:** always `200` with `DashenVerifyResult` (`success` may be `false`); `400` missing reference; `500` exception.

#### `GET|POST /verify-abyssinia`
- **Body / query:** `reference`, `suffix` (exactly 5 digits).
- **Success:** `{ "success": true, "data": VerifyResult }`. **Errors:** `400` (missing/invalid), `404 { success:false, error }` for any provider failure, `500`.

#### `GET|POST /verify-cbebirr`
- **Body / query:** `receiptNumber`, `phoneNumber` (`^251\d{9}$`).
- **Response:** `200` with `CBEBirrReceipt` (no `success` key) **or** `{ success:false, error }`; `400` validation; `500` exception.

#### `GET|POST /verify-mpesa`
- **Body / query:** `reference` (README says `receiptNumber`, code reads `reference`).
- **Response:** `200` with `MpesaVerifyResult` (`success` true/false); `400` missing; `500` exception.

#### `POST /verify-image[?autoVerify=true]`
- **Body:** `multipart/form-data`: `file` (required), `suffix` (CBE autoVerify).
- **Gate:** `verifyImageGate` (plan must include image credits; key needs `verify-image` permission; credits > 0). No `verifyQuotaGate`.
- **Responses:** see §6.2 (`200` with `type/reference/forward_to` or `verified/type/reference/details`; `400` no file / missing suffix; `402` credits; `422` unknown type; `502/500` verification errors; `503` Mistral unavailable).

#### `POST /verify-batch`
- **Body:** `{ "references": [ { "reference", "suffix"?, "phoneNumber"? }, … ] }` (max per plan: default Free 0, Pro 20, Business 100).
- **Response:** `200 { "success": true, "total", "succeeded", "failed", "results": [ { "index", "success", "reference", "provider", "httpStatus", "creditOutcome"?, "data" | "error" } ] }`; `402` not in plan; `400` empty/too many.
- **Flow:** `permissionGate('verify-batch') → verifyQuotaGate (debits N) → Promise.allSettled(runSmartVerify…)` (all concurrent) → Telebirr transport failures refunded → `UsageLog.createMany`.

#### `POST /payment-links/:id/confirm` (public, no API key)
- **Body:** `{ reference, provider, suffix?, phoneNumber?, buyerName, buyerEmail, buyerPhone? }`.
- **Success:** `201 { success: true, orderId, order: { id, buyerName, buyerEmail, buyerPhone, reference, provider, amountPaid, createdAt, redirectUrl, successMessage, deliveryUrl, productName }, deliveryUrl, successMessage, redirectUrl, buyerEmail, buyerEmailDelivery: "sent"|"failed" }`.
- **Errors:** `400` validation / inactive / provider not accepted; `404` link not found; `409 { code: 'REFERENCE_ALREADY_USED', alreadyOwnedByCurrentBuyer, existingOrder }`; `409 Sold out.`; `422` verification failed / amount mismatch / recipient mismatch / payout account ambiguity; `500`.
- **Flow:** §5.9.

#### `POST /admin/verify-payment` (`x-admin-key`)
- **Body:** `{ provider: 'telebirr'|'cbe'|'cbebirr'|'dashen'|'abyssinia'|'mpesa', reference, expectedAccount, expectedAmount (>0), accountSuffix?, phoneNumber?, merchantWorkspaceId? }`.
- **Flow:** direct provider dispatch (no smart routing) → `extractPaymentDetails` → `amount >= expectedAmount` → `accountMatches`.
- **Responses:** `200 { success: true, code: 'MATCH', amount, account }`; `400 BAD_REQUEST`; `422` with `code` `NOT_FOUND` | `AMOUNT_UNKNOWN` | `AMOUNT_MISMATCH` | `RECIPIENT_MISMATCH`; `403` bad admin key.
- The Postman collection lists `POST /admin/verify`, which **does not exist** in the code.

#### Others
- `GET /health` → `{ status: 'ok', uptimeSeconds, timestamp }` (no auth).
- `GET /ready` → `200|503 { ready, timestamp, checks: { startup, database, webhookQueue, notificationQueue } }`.
- `GET /` → `{ name: 'Payment Verification API', version: '3.0.5', endpoints: [...] }`.
- `POST /internal/status/probe/:provider` (HMAC) → `StatusProbeResult`; `GET /internal/status/capabilities`.
- SaaS endpoints (`/products`, `/orders`, `/payouts`, `/payment-links` CRUD, `/webhooks`, `/notifications`, `/admin/*`) are out of scope.

### 12.2 Proposed endpoints for your application

> Proposed; they do not exist in the original repository. All require your normal customer authentication; the payment must belong to the authenticated customer (or an admin).

#### `GET /payments/providers`
Returns enabled providers and what input each needs (drives the checkout UI).
```json
{
  "providers": [
    { "code": "TELEBIRR", "label": "telebirr", "fields": ["reference"], "referenceHint": "10 characters, e.g. from the SMS", "receiver": { "name": "YOUR BUSINESS", "account": "2519****1234" } },
    { "code": "CBE", "label": "Commercial Bank of Ethiopia", "fields": ["reference"], "referenceHint": "FT… reference or receipt link" },
    { "code": "ABYSSINIA", "label": "Bank of Abyssinia", "fields": ["reference", "accountSuffix"] },
    { "code": "CBE_BIRR", "label": "CBE Birr", "fields": ["reference", "phoneNumber"] }
  ],
  "receiptImageUpload": true
}
```
If you configure the CBE suffix from your own receiving account (§5.1 point 10), do not ask the customer for it.

#### `POST /payments/:paymentId/verify`
- **Headers:** `Authorization`, `Idempotency-Key: <uuid>` (required), `Content-Type: application/json`.
- **Body:** `{ "provider": "TELEBIRR", "reference": "ABC1234XYZ", "accountSuffix"?: "12345", "phoneNumber"?: "2519XXXXXXXX" }`
- **Responses:**
  - `200 { "paymentId", "status": "PAID", "verification": { "id", "outcome": "MATCHED", "provider", "reference", "amount": "500.00", "verifiedAt" } }`
  - `202 { "paymentId", "status": "VERIFYING", "verificationId", "pollUrl": "/payments/{id}/verification" }` (provider slow → async)
  - `409 { "code": "REFERENCE_ALREADY_USED" }`, `409 { "code": "PAYMENT_NOT_PENDING", "status": "PAID" }`
  - `422 { "code": "VERIFICATION_FAILED", "reasons": ["AMOUNT_TOO_LOW"] }` / `{ "code": "NOT_FOUND" }` / `{ "code": "INVALID_REFERENCE_FORMAT" }`
  - `429` rate limited per customer/payment
  - `503 { "code": "PROVIDER_UNAVAILABLE", "retryAfter": 30 }` (if you choose not to go async)
- Same `Idempotency-Key` → same response (from `PaymentVerification` row).

#### `POST /payments/:paymentId/verify-receipt`
- **Body:** `multipart/form-data` `file` (jpeg/png/webp ≤ 5 MB), optional `provider`, optional `reference` (customer correction).
- **Responses:** `202 { "verificationId", "status": "VERIFYING", "extracted": { "provider": "TELEBIRR", "reference": "ABC1234XYZ", "confidence": "model" } }` and verification proceeds as for `/verify`; `422 { "code": "EXTRACTION_FAILED" }` → ask the customer to type the reference. Never returns `PAID` based on extraction alone.

#### `GET /payments/:paymentId/verification`
- **Response:** `{ "paymentId", "status", "expectedAmount", "provider", "latest": { "verificationId", "method", "outcome", "reasons", "attempts", "updatedAt" }, "canRetry": true }`. Never return raw receipts or full account numbers to the customer.

#### Admin (recommended)
- `POST /admin/payments/:paymentId/approve` / `reject` — resolves `REQUIRES_MANUAL_REVIEW`; approval still inserts the `TransactionClaim`.
- `POST /admin/payments/:paymentId/reverify` — re-runs the verifier.

---

## 13. Step-by-Step Integration Guide

> All code in this section is **example code written for this guide**, not repository code. Vendored repository functions are referred to by their original names (`verifyTelebirr`, `verifyCBE`, …).

### 13.1 Step 1 — Prepare the existing project

1. Identify: ORM and DB (needs unique constraints + transactions), order module API (how to mark an order paid), auth (customer identity on requests), job queue (if any), logger, config/secrets mechanism, module system (CommonJS vs ESM), Node version (≥ 18).
2. Decide which providers to accept and **collect your own receiving accounts** (Telebirr merchant/phone, CBE account, BOA account, CBE Birr phone, M-Pesa number) and the exact account-holder names as they appear on receipts.
3. Decide where verification runs: in the main backend (if hosted in Ethiopia) or behind a relay (§8.6).
4. Create the folder structure from §9.2.

### 13.2 Step 2 — Install dependencies

```bash
npm install axios pdf-parse cheerio
npm install -D @types/node typescript
# optional
npm install puppeteer                 # CBE legacy fallback
npm install @mistralai/mistralai      # receipt images
npm install bullmq                    # async verification (needs Redis)
```

### 13.3 Step 3 — Extract (vendor) the provider modules

```bash
SRC=/path/to/verifier-api
DST=src/modules/payments/verifiers/vendor
mkdir -p $DST/services $DST/utils $DST/types
cp $SRC/src/services/{verifyCBE,verifyTelebirr,verifyDashen,verifyAbyssinia,verifyCBEBirr,verifyMpesa}.ts $DST/services/
cp $SRC/src/utils/{cbeReference,paymentMatch}.ts $DST/utils/
cp $SRC/src/types/{pdf-parse.d.ts,statusProbe.ts} $DST/types/
cp $SRC/LICENSE $DST/LICENSE.verifier-api
```

Then:
- Add the logger shim at `$DST/utils/logger.ts` (§7.3). Imports `../utils/logger` and `../types/statusProbe` keep working with this layout.
- Add to the top of every vendored file:
  ```ts
  // Derived from verifier-api (https://github.com/Vixen878/verifier-api), MIT License,
  // Copyright (c) 2025 Leul Zenebe. See LICENSE.verifier-api. Modified: <list of changes>.
  ```
- Apply the patch list in §7.4. At minimum: replace the M-Pesa `leul.et` URL, add response validation to `verifyCBENew` and `parseMpesaReceipt`, encode references in URLs, strip PII logging.
- Make sure `tsconfig` `typeRoots`/`include` picks up `types/pdf-parse.d.ts` (or install `@types/pdf-parse`).

### 13.4 Step 4 — Adapt Express-specific and module-system details

- Only `verifyImage.ts` is Express-specific; **do not copy it**. Re-implement it as `ReceiptExtractionService.extract(buffer, mime)` (§13.7.6).
- Routes (`src/routes/*`) are not needed; your controllers replace them.
- **ESM projects:** the vendored files use `import pdf from 'pdf-parse'` / `import puppeteer from 'puppeteer'` with `esModuleInterop`. In ESM, `pdf-parse` (CommonJS) works via default import in Node; if you hit the self-test issue, use `import pdf from 'pdf-parse/lib/pdf-parse.js'`. Add `.js` extensions to relative imports if your ESM config requires them.
- **Environment:** the vendored code reads `process.env` directly (`FALLBACK_PROXIES`, `TELEBIRR_*`, `CBE_APP_*`, `SKIP_PRIMARY_VERIFICATION`, `PUPPETEER_EXECUTABLE_PATH`, `MPESA_PROXY_KEY`). Either populate those variables from your config at startup, or refactor to pass a config object (`getTelebirrProxyDescriptors(env)` already accepts an env object).
- **Multi-instance:** Telebirr relay circuit state is per process. Acceptable; or move to Redis later.

### 13.5 Step 5 — Configure environment variables

Use §8.4. Store secrets (`TELEBIRR_PROXY_KEY`, `MPESA_PROXY_KEY`, `MISTRAL_API_KEY`, DB credentials, field-encryption key) in your secret manager. Validate config at boot:

```ts
// src/modules/payments/payments.config.ts — example
import { ProviderCode, ProviderConfig } from './interfaces/payment-verifier.interface';

const list = (v?: string) => (v ?? '').split(',').map(s => s.trim()).filter(Boolean);

export function loadProviderConfigs(env = process.env): ProviderConfig[] {
  const enabled = new Set(list(env.PAYMENTS_ENABLED_PROVIDERS) as ProviderCode[]);
  const cfg = (provider: ProviderCode, account?: string, name?: string, extra: Partial<ProviderConfig> = {}): ProviderConfig => {
    if (enabled.has(provider) && !account && !extra.allowMissingReceiverAccount) {
      throw new Error(`Receiver account for ${provider} is not configured`);
    }
    return {
      provider,
      enabled: enabled.has(provider),
      receiverAccount: account ?? '',
      receiverNames: name ? [name.toUpperCase().replace(/\s+/g, ' ').trim()] : [],
      allowMissingReceiverAccount: false,
      ...extra,
    };
  };
  return [
    cfg('TELEBIRR', env.PAYMENTS_TELEBIRR_RECEIVER, env.PAYMENTS_TELEBIRR_RECEIVER_NAME, { requiredStatus: /^completed$/i }),
    cfg('CBE', env.PAYMENTS_CBE_RECEIVER_ACCOUNT, env.PAYMENTS_CBE_RECEIVER_NAME),
    cfg('ABYSSINIA', env.PAYMENTS_ABYSSINIA_RECEIVER_ACCOUNT),
    cfg('DASHEN', undefined, env.PAYMENTS_DASHEN_RECEIVER_NAME, { allowMissingReceiverAccount: true }),
    cfg('CBE_BIRR', env.PAYMENTS_CBEBIRR_RECEIVER, undefined, { requiredStatus: /^(completed|success)/i }),
    cfg('MPESA', env.PAYMENTS_MPESA_RECEIVER),
  ];
}
```
(The `requiredStatus` patterns are placeholders; set them from real receipts.)

### 13.6 Step 6 — Set up database models

Create the tables from §10.4, including the raw-SQL partial unique index for one active payment per order, and the unique `(providerCode, normalizedReference)` on `TransactionClaim`. Seed `PaymentProvider` rows from config (or keep provider config in env only and skip that table).

### 13.7 Step 7 — Create the payment verification services

#### 13.7.1 Utilities

```ts
// utils/money.ts — example
/** "1,500.00 Birr" | "1500" | 1500.5 → 150000 / 150000 / 150050 santim; null if unparsable. */
export function toSantim(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : null;
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/(ETB|Birr|br)/gi, '').replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}
export const santimToEtb = (s: number) => (s / 100).toFixed(2);
```

```ts
// utils/reference-format.ts — example (regexes mirror the repository's validation)
import { extractLegacyCbeUrlData, extractNewCbeToken } from '../verifiers/vendor/utils/cbeReference';
import { ProviderCode, VerificationInput } from '../interfaces/payment-verifier.interface';

export function validateInput(i: VerificationInput): string | null {
  const ref = i.reference.trim();
  switch (i.provider) {
    case 'TELEBIRR':  return /^[A-Za-z0-9]{10}$/.test(ref) ? null : 'Telebirr reference must be 10 letters/digits';
    case 'CBE':
      if (extractLegacyCbeUrlData(ref) || extractNewCbeToken(ref)) return null;
      if (!/^FT[A-Z0-9]{10}$/i.test(ref)) return 'CBE reference must start with FT and have 12 characters, or be a CBE receipt link';
      return /^\d{8}$/.test(i.accountSuffix ?? '') ? null : 'CBE requires the 8-digit account suffix';
    case 'ABYSSINIA':
      if (!/^FT[A-Z0-9]{10}$/i.test(ref)) return 'Abyssinia reference must start with FT and have 12 characters';
      return /^\d{5}$/.test(i.accountSuffix ?? '') ? null : 'Abyssinia requires the 5-digit suffix';
    case 'DASHEN':    return /^\d{3}[A-Za-z0-9]{13}$/.test(ref) ? null : 'Dashen reference must be 16 characters starting with 3 digits';
    case 'CBE_BIRR':
      if (!/^[A-Za-z0-9]{10}$/.test(ref)) return 'CBE Birr receipt number must be 10 letters/digits';
      return /^251\d{9}$/.test(i.phoneNumber ?? '') ? null : 'Phone must be 251XXXXXXXXX';
    case 'MPESA':     return /^[A-Za-z0-9]{8,20}$/.test(ref) ? null : 'Invalid M-Pesa transaction id';  // length not established by the repository
  }
}

export const upper = (s: string) => s.trim().toUpperCase();
```

```ts
// utils/dates.ts — example; Ethiopia is UTC+3 with no DST
export function parseTelebirrDate(s: string): Date | null {     // "DD-MM-YYYY HH:MM:SS"
  const m = /^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [, dd, mm, yyyy, hh, mi, ss] = m.map(Number) as unknown as number[];
  return new Date(Date.UTC(yyyy, mm - 1, dd, hh - 3, mi, ss));
}
export function parseCbeBirrDate(s: string): Date | null {      // "YYYY-MM-DD HH:MM"
  const m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [, yyyy, mm, dd, hh, mi] = m.map(Number) as unknown as number[];
  return new Date(Date.UTC(yyyy, mm - 1, dd, hh - 3, mi));
}
export async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error('VERIFIER_TIMEOUT')), ms); })]);
  } finally { if (t) clearTimeout(t); }
}
```
Note: `withTimeout` stops waiting but does not abort the vendored axios call (the vendored functions accept no `AbortSignal`). Keep the vendored per-request timeouts low (§7.4).

#### 13.7.2 Verifier adapters

```ts
// verifiers/telebirr.verifier.ts — example
import { verifyTelebirr, TelebirrVerificationError } from './vendor/services/verifyTelebirr';
import { PaymentVerifier, VerificationInput, VerifierOutcome } from '../interfaces/payment-verifier.interface';
import { validateInput, upper } from '../utils/reference-format';
import { toSantim } from '../utils/money';
import { parseTelebirrDate, withTimeout } from '../utils/dates';

export class TelebirrVerifier implements PaymentVerifier {
  readonly provider = 'TELEBIRR' as const;
  validate = validateInput;
  normalizeReference = (i: VerificationInput) => upper(i.reference);

  async verify(i: VerificationInput, ctx: { timeoutMs: number }): Promise<VerifierOutcome> {
    try {
      const r = await withTimeout(verifyTelebirr(i.reference.trim(), { acceptOwnedRejection: true }), ctx.timeoutMs);
      if (!r) {
        // Ambiguity: with no relays configured, a primary network failure also yields null (see §16).
        return { kind: 'NOT_FOUND', message: 'Telebirr receipt not found' };
      }
      return {
        kind: 'FOUND',
        tx: {
          provider: 'TELEBIRR',
          providerReference: r.receiptNo,
          normalizedReference: upper(r.receiptNo || i.reference),
          amountSantim: toSantim(r.settledAmount),            // NOT totalPaidAmount (includes fees)
          currency: 'ETB',
          status: r.transactionStatus || null,
          payerName: r.payerName || null,
          payerAccount: r.payerTelebirrNo || null,
          receiverName: r.creditedPartyName || null,
          receiverAccount: r.creditedPartyAccountNo || null,
          receiverAccountMasked: /\*/.test(r.creditedPartyAccountNo),
          occurredAt: parseTelebirrDate(r.paymentDate),
          raw: { ...r, payerName: undefined, payerTelebirrNo: undefined },   // minimise PII
        },
      };
    } catch (e) {
      if (e instanceof TelebirrVerificationError || (e as Error)?.message === 'VERIFIER_TIMEOUT') {
        return { kind: 'PROVIDER_UNAVAILABLE', message: (e as Error).message, retryable: true };
      }
      throw e;
    }
  }
}
```

```ts
// verifiers/cbe.verifier.ts — example
import { verifyCBE, VerifyResult } from './vendor/services/verifyCBE';
import { PaymentVerifier, VerificationInput, VerifierOutcome } from '../interfaces/payment-verifier.interface';
import { validateInput, upper } from '../utils/reference-format';
import { toSantim } from '../utils/money';
import { withTimeout } from '../utils/dates';

export class CbeVerifier implements PaymentVerifier {
  readonly provider = 'CBE' as const;
  constructor(private readonly merchantSuffix?: string) {}   // if you confirm suffix = receiver account (§5.1)
  validate = (i: VerificationInput) => validateInput({ ...i, accountSuffix: i.accountSuffix ?? this.merchantSuffix });
  normalizeReference = (i: VerificationInput) => upper(i.reference);

  async verify(i: VerificationInput, ctx: { timeoutMs: number }): Promise<VerifierOutcome> {
    let r: VerifyResult;
    try {
      r = await withTimeout(verifyCBE(i.reference.trim(), i.accountSuffix ?? this.merchantSuffix), ctx.timeoutMs);
    } catch (e) {
      return { kind: 'PROVIDER_UNAVAILABLE', message: (e as Error).message, retryable: true };
    }
    if (!r.success) {
      if (r.statusCode === 404) return { kind: 'NOT_FOUND', message: r.error ?? 'not found' };
      if (r.statusCode === 400) return { kind: 'INVALID_INPUT', message: r.error ?? 'invalid' };
      if (/extract|parsing/i.test(r.error ?? '')) return { kind: 'PARSE_ERROR', message: r.error! };
      return { kind: 'PROVIDER_UNAVAILABLE', message: r.error ?? 'unavailable', retryable: true };
    }
    // The vendored new-format mapper returns success:true even with empty data (§5.1.B).
    if (!r.reference || r.amount == null || !r.receiverAccount) {
      return { kind: 'PARSE_ERROR', message: 'CBE response missing reference/amount/receiver' };
    }
    return {
      kind: 'FOUND',
      tx: {
        provider: 'CBE',
        providerReference: r.reference,
        normalizedReference: upper(r.reference),
        amountSantim: toSantim(r.amount),
        currency: 'ETB',
        status: null,                                   // CBE receipts in this code expose no status field
        payerName: r.payer ?? null,
        payerAccount: r.payerAccount ?? null,
        receiverName: r.receiver ?? null,
        receiverAccount: r.receiverAccount,
        receiverAccountMasked: r.receiverAccount.includes('*'),
        occurredAt: r.date ?? null,                     // parsed with server TZ by vendor code
        raw: r,
      },
    };
  }
}
```

Adapters for the remaining providers follow the same pattern; the field mapping is:

| Provider | Vendor call | `providerReference` | amount | receiver account | receiver name | status | date |
|---|---|---|---|---|---|---|---|
| ABYSSINIA | `verifyAbyssinia(ref, suffix)` | `reference` | `amount` | `receiverAccount` (may be undefined → `RECEIVER_UNKNOWN`) | `receiver` | — | `date` |
| DASHEN | `verifyDashen(ref)` | `transactionReference` | `transactionAmount` | **none** | `receiverName` | — | `transactionDate` |
| CBE_BIRR | `verifyCBEBirr(receipt, phone)` — success when `!('success' in r)` | `receiptNumber` | `paidAmount` ‖ `amount` | `creditAccount` | `receiverName` | `transactionStatus` | `parseCbeBirrDate(transactionDate)` |
| MPESA | `verifyMpesa(id)` — require `transactionId` and `amount` | `transactionId` | `amount` (TOTAL) | `receiverAccount` | `receiverName` | — | `paymentDate` |

#### 13.7.3 Matching service

```ts
// services/payment-matching.service.ts — example (pure)
import { cbeAccountMatches, accountMatches } from '../verifiers/vendor/utils/paymentMatch';
import { MatchResult, MismatchReason, NormalizedTransaction, PaymentExpectation, ProviderConfig } from '../interfaces/payment-verifier.interface';

const norm = (s: string | null) => (s ?? '').toUpperCase().replace(/\s+/g, ' ').trim();

export function matchTransaction(
  tx: NormalizedTransaction, exp: PaymentExpectation, cfg: ProviderConfig,
  policy: { toleranceSantim: number; allowOverpayment: boolean; maxAgeHours: number; skewMinutes: number },
  now = new Date(),
): MatchResult {
  const reasons: MismatchReason[] = [];
  let manualReview = false;

  // Amount
  if (tx.amountSantim == null) { reasons.push('AMOUNT_UNKNOWN'); manualReview = true; }
  else if (tx.amountSantim < exp.amountSantim - policy.toleranceSantim) reasons.push('AMOUNT_TOO_LOW');
  else if (!policy.allowOverpayment && tx.amountSantim > exp.amountSantim + policy.toleranceSantim) { reasons.push('AMOUNT_TOO_HIGH'); manualReview = true; }

  // Receiver account (fail-closed)
  if (!tx.receiverAccount) {
    if (!cfg.allowMissingReceiverAccount) { reasons.push('RECEIVER_UNKNOWN'); manualReview = true; }
  } else {
    const ok = tx.provider === 'CBE'
      ? cbeAccountMatches(tx.receiverAccount, cfg.receiverAccount)
      : accountMatches(tx.receiverAccount, cfg.receiverAccount);   // non-null here, so no fail-open
    if (!ok) reasons.push('RECEIVER_MISMATCH');
  }

  // Receiver name (second factor; mandatory when account is masked or missing)
  if (cfg.receiverNames.length > 0 && (tx.receiverAccountMasked || !tx.receiverAccount)) {
    if (!cfg.receiverNames.includes(norm(tx.receiverName))) { reasons.push('RECEIVER_NAME_MISMATCH'); manualReview = true; }
  }

  // Status
  if (cfg.requiredStatus && !(tx.status && cfg.requiredStatus.test(tx.status.trim()))) reasons.push('STATUS_NOT_COMPLETED');

  // Date window
  if (!tx.occurredAt) { manualReview = true; }
  else {
    const skew = policy.skewMinutes * 60_000;
    if (tx.occurredAt.getTime() < exp.createdAt.getTime() - skew) reasons.push('BEFORE_PAYMENT_CREATED');
    if (now.getTime() - tx.occurredAt.getTime() > policy.maxAgeHours * 3_600_000) reasons.push('TOO_OLD');
  }

  if (tx.currency !== 'ETB') reasons.push('CURRENCY');

  if (reasons.length === 0 && !manualReview) return { ok: true };
  // A definite mismatch fails outright; only ambiguous cases go to a human.
  const HARD_FAILURES: MismatchReason[] = ['AMOUNT_TOO_LOW', 'RECEIVER_MISMATCH', 'STATUS_NOT_COMPLETED', 'BEFORE_PAYMENT_CREATED', 'TOO_OLD', 'CURRENCY'];
  const hasHardFailure = reasons.some(r => HARD_FAILURES.includes(r));
  return { ok: false, reasons, manualReview: !hasHardFailure };
}
```

`BEFORE_PAYMENT_CREATED` is strict: a customer who paid before your system created the payment will be rejected. If your checkout shows payment instructions before creating the `Payment`, use the order creation time instead, or route that reason to manual review.

#### 13.7.4 Orchestrating service (Prisma example)

```ts
// services/payment-verification.service.ts — example
import { Prisma, PrismaClient } from '@prisma/client';
import { ProviderRegistry } from './provider-registry';
import { matchTransaction } from './payment-matching.service';
import { OrderPaymentPort } from './order-payment.port';
import { VerificationInput } from '../interfaces/payment-verifier.interface';

export class PaymentVerificationService {
  constructor(
    private prisma: PrismaClient,
    private registry: ProviderRegistry,
    private orders: OrderPaymentPort,
    private policy = { toleranceSantim: 0, allowOverpayment: false, maxAgeHours: 72, skewMinutes: 10 },
    private timeoutMs = 45_000,
  ) {}

  async verifyReference(paymentId: string, input: VerificationInput, idempotencyKey: string, userId: string) {
    // 0. Idempotency
    const existing = await this.prisma.paymentVerification.findUnique({ where: { paymentId_idempotencyKey: { paymentId, idempotencyKey } } });
    if (existing) return this.snapshot(paymentId, existing.id);

    const verifier = this.registry.get(input.provider);           // throws if disabled
    const invalid = verifier.validate(input);
    if (invalid) return { status: 'PENDING', code: 'INVALID_REFERENCE_FORMAT', message: invalid };
    const normalized = verifier.normalizeReference(input);

    // 1. Cheap duplicate pre-check
    const claimed = await this.prisma.transactionClaim.findUnique({ where: { providerCode_normalizedReference: { providerCode: input.provider, normalizedReference: normalized } } });
    if (claimed && claimed.paymentId !== paymentId) return { status: 'PENDING', code: 'REFERENCE_ALREADY_USED' };

    // 2. Take the payment: PENDING → VERIFYING (conditional update = lock)
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (payment.expiresAt && payment.expiresAt < new Date()) return { status: 'EXPIRED' };
    const took = await this.prisma.payment.updateMany({
      where: { id: paymentId, status: 'PENDING', version: payment.version },
      data: { status: 'VERIFYING', providerCode: input.provider, version: { increment: 1 } },
    });
    if (took.count !== 1) return { status: payment.status, code: 'PAYMENT_NOT_PENDING' };

    const verification = await this.prisma.paymentVerification.create({
      data: { paymentId, method: 'REFERENCE', providerCode: input.provider, submittedReference: input.reference,
              normalizedReference: normalized, idempotencyKey, requestedBy: userId /* encrypt suffix/phone */ },
    });

    // 3. Call provider (record the attempt)
    const started = Date.now();
    const outcome = await verifier.verify(input, { timeoutMs: this.timeoutMs });
    await this.prisma.verificationAttempt.create({
      data: { verificationId: verification.id, attemptNo: 1, durationMs: Date.now() - started, outcomeKind: outcome.kind,
              errorMessage: outcome.kind === 'FOUND' ? null : outcome.message.slice(0, 300) },
    });

    // 4. Decide
    switch (outcome.kind) {
      case 'PROVIDER_UNAVAILABLE':
        await this.finish(verification.id, 'UNAVAILABLE');
        // keep VERIFYING and enqueue retry (see 13.10), or revert to PENDING for sync-only setups
        return { status: 'VERIFYING', code: 'PROVIDER_UNAVAILABLE', verificationId: verification.id };
      case 'NOT_FOUND':
      case 'INVALID_INPUT':
        await this.revert(paymentId, verification.id, outcome.kind === 'NOT_FOUND' ? 'NOT_FOUND' : 'INVALID_INPUT');
        return { status: 'PENDING', code: outcome.kind };
      case 'PARSE_ERROR':
        await this.toManualReview(paymentId, verification.id, 'PARSE_ERROR', [outcome.message]);
        return { status: 'REQUIRES_MANUAL_REVIEW' };
    }

    const tx = outcome.tx;
    const cfg = this.registry.config(input.provider);
    const match = matchTransaction(tx, { paymentId, amountSantim: payment.expectedAmountSantim, createdAt: payment.createdAt, expiresAt: payment.expiresAt }, cfg, this.policy);
    if (!match.ok) {
      if (match.manualReview) { await this.toManualReview(paymentId, verification.id, 'MISMATCH', match.reasons, tx); return { status: 'REQUIRES_MANUAL_REVIEW', reasons: match.reasons }; }
      await this.fail(paymentId, verification.id, 'MISMATCH', match.reasons, tx);
      return { status: 'FAILED', code: 'VERIFICATION_FAILED', reasons: match.reasons };
    }

    // 5. Claim + mark paid atomically
    try {
      await this.prisma.$transaction(async (db) => {
        await db.transactionClaim.create({ data: { providerCode: tx.provider, normalizedReference: tx.normalizedReference, paymentId, orderId: payment.orderId, amountSantim: tx.amountSantim! } });
        const upd = await db.payment.updateMany({
          where: { id: paymentId, status: 'VERIFYING' },
          data: { status: 'PAID', verifiedAmountSantim: tx.amountSantim, verifiedAt: new Date(), paidAt: new Date(), version: { increment: 1 } },
        });
        if (upd.count !== 1) throw new Error('PAYMENT_STATE_CHANGED');
        await db.paymentVerification.update({ where: { id: verification.id }, data: { outcome: 'MATCHED', normalizedTx: this.minimise(tx), completedAt: new Date() } });
        await this.orders.markPaid(db, payment.orderId, { paymentId, provider: tx.provider, reference: tx.normalizedReference, amountSantim: tx.amountSantim! });
      });
      return { status: 'PAID', verificationId: verification.id };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        await this.fail(paymentId, verification.id, 'DUPLICATE', ['DUPLICATE'], tx);
        return { status: 'FAILED', code: 'REFERENCE_ALREADY_USED' };
      }
      throw e;
    }
  }

  // helpers (implementations omitted): finish(), revert() (VERIFYING→PENDING), fail() (→FAILED),
  // toManualReview() (→REQUIRES_MANUAL_REVIEW), snapshot(), minimise(tx) (drop payer PII, keep amounts/refs)
  private async finish(id: string, outcome: string) { /* … */ }
  private async revert(pid: string, vid: string, outcome: string) { /* … */ }
  private async fail(pid: string, vid: string, outcome: string, reasons: string[], tx?: unknown) { /* … */ }
  private async toManualReview(pid: string, vid: string, outcome: string, reasons: string[], tx?: unknown) { /* … */ }
  private async snapshot(pid: string, vid: string) { return { paymentId: pid, verificationId: vid }; }
  private minimise(tx: unknown) { return tx as Prisma.InputJsonValue; }
}
```

#### 13.7.5 Provider registry

```ts
// services/provider-registry.ts — example
import { PaymentVerifier, ProviderCode, ProviderConfig } from '../interfaces/payment-verifier.interface';

export class ProviderRegistry {
  private readonly verifiers = new Map<ProviderCode, PaymentVerifier>();
  constructor(verifiers: PaymentVerifier[], private readonly configs: ProviderConfig[]) {
    for (const v of verifiers) this.verifiers.set(v.provider, v);
  }
  get(code: ProviderCode): PaymentVerifier {
    const cfg = this.config(code);
    const v = this.verifiers.get(code);
    if (!cfg.enabled || !v) throw new Error(`Provider ${code} is not enabled`);
    return v;
  }
  config(code: ProviderCode): ProviderConfig {
    const c = this.configs.find(x => x.provider === code);
    if (!c) throw new Error(`No config for ${code}`);
    return c;
  }
  enabled(): ProviderConfig[] { return this.configs.filter(c => c.enabled && this.verifiers.has(c.provider)); }
}
```

#### 13.7.6 Receipt extraction (optional; replaces `verifyImage.ts`)

```ts
// services/receipt-extraction.service.ts — example, based on the prompt in src/services/verifyImage.ts
import { Mistral } from '@mistralai/mistralai';
import { ProviderCode } from '../interfaces/payment-verifier.interface';

export interface ExtractedCandidate { provider: ProviderCode | null; reference: string | null; rawType: string | null }

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8,
  'image/png': b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': b => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
};

export class ReceiptExtractionService {
  private client = new Mistral({ apiKey: process.env.MISTRAL_API_KEY ?? '' });
  constructor(private model = 'ministral-14b-2512', private maxBytes = 5 * 1024 * 1024) {}

  async extract(buf: Buffer): Promise<ExtractedCandidate> {
    if (buf.length > this.maxBytes) throw new Error('FILE_TOO_LARGE');
    const mime = Object.keys(MAGIC).find(m => MAGIC[m](buf));
    if (!mime) throw new Error('UNSUPPORTED_FILE_TYPE');

    const prompt = [
      'You are a payment receipt analyzer. Based on the uploaded image, determine:',
      "- If the receipt was issued by Telebirr or the Commercial Bank of Ethiopia (CBE).",
      "- If it's a CBE receipt, extract the transaction ID (usually starts with 'FT').",
      "- If it's a Telebirr receipt, extract the transaction number (usually 10 uppercase alphanumeric characters).",
      'Return JSON only: {"type":"telebirr"|"cbe"|"unknown","transaction_id"?:string,"transaction_number"?:string}',
    ].join('\n');

    const res = await this.client.chat.complete({
      model: this.model,
      messages: [{ role: 'user', content: [
        { type: 'text', text: prompt },
        { type: 'image_url', imageUrl: `data:${mime};base64,${buf.toString('base64')}` },
      ] }],
      responseFormat: { type: 'json_object' },
    });

    const c = res.choices?.[0]?.message?.content;
    const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((x: any) => (x.type === 'text' ? x.text : '')).join('') : '';
    let parsed: any;
    try { parsed = JSON.parse(text); } catch { return { provider: null, reference: null, rawType: null }; }

    if (parsed.type === 'telebirr' && /^[A-Z0-9]{10}$/i.test(parsed.transaction_number ?? '')) {
      return { provider: 'TELEBIRR', reference: parsed.transaction_number.toUpperCase(), rawType: 'telebirr' };
    }
    if (parsed.type === 'cbe' && /^FT[A-Z0-9]{10}$/i.test(parsed.transaction_id ?? '')) {
      return { provider: 'CBE', reference: parsed.transaction_id.toUpperCase(), rawType: 'cbe' };
    }
    return { provider: null, reference: null, rawType: String(parsed.type ?? '') };
  }
}
```
The controller then calls `PaymentVerificationService.verifyReference(...)` with the candidate, storing `method: 'RECEIPT_IMAGE'` and `extractedCandidate`. If `provider`/`reference` is null, return `EXTRACTION_FAILED` and ask the customer to type the reference.

### 13.8 Step 8 — Connect verification to existing orders

Define a small port that your Order module implements, so the payments module never writes order tables directly:

```ts
// services/order-payment.port.ts — example
export interface OrderPaymentPort {
  /** Called inside the payment DB transaction. Must be idempotent and must only transition
   *  orders from an "awaiting payment" state. Throw to roll back the payment. */
  markPaid(db: unknown, orderId: string, info: { paymentId: string; provider: string; reference: string; amountSantim: number }): Promise<void>;
  /** Used when creating a Payment: returns the authoritative amount to collect. */
  getPayableAmount(orderId: string): Promise<{ amountSantim: number; currency: 'ETB'; customerId: string }>;
}

// in your Order module — example
export class OrderPaymentAdapter implements OrderPaymentPort {
  async markPaid(db: any, orderId: string, info: { paymentId: string }) {
    const r = await db.order.updateMany({ where: { id: orderId, status: 'AWAITING_PAYMENT' }, data: { status: 'PAID', paidAt: new Date(), paymentId: info.paymentId } });
    if (r.count !== 1) throw new Error('ORDER_NOT_AWAITING_PAYMENT');
    // enqueue fulfilment / e-mails AFTER commit (outbox pattern), not here
  }
  async getPayableAmount(orderId: string) { /* read order total from your DB */ return { amountSantim: 0, currency: 'ETB' as const, customerId: '' }; }
}
```

Create a `Payment` when the customer chooses "pay by bank transfer / mobile money": `expectedAmountSantim = getPayableAmount().amountSantim`, `expiresAt = now + N hours`, `status = PENDING`.

### 13.9 Step 9 — Implement API endpoints

**Express example:**

```ts
// controllers/payment-verification.controller.ts — Express example
import { Router } from 'express';
import multer from 'multer';

export function paymentsRouter(svc: PaymentVerificationService, receipts: ReceiptExtractionService, registry: ProviderRegistry, payments: PaymentQueries) {
  const r = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

  r.get('/payments/providers', (_req, res) => {
    res.json({ providers: registry.enabled().map(c => ({ code: c.provider })) });
  });

  r.post('/payments/:paymentId/verify', requireAuth, async (req, res, next) => {
    try {
      const key = req.header('Idempotency-Key');
      if (!key) return res.status(400).json({ code: 'IDEMPOTENCY_KEY_REQUIRED' });
      await payments.assertOwnedBy(req.params.paymentId, req.user.id);
      const { provider, reference, accountSuffix, phoneNumber } = req.body ?? {};
      if (typeof provider !== 'string' || typeof reference !== 'string') return res.status(400).json({ code: 'BAD_REQUEST' });
      const result = await svc.verifyReference(req.params.paymentId, { provider, reference, accountSuffix, phoneNumber } as any, key, req.user.id);
      res.status(httpStatusFor(result)).json({ paymentId: req.params.paymentId, ...result });
    } catch (e) { next(e); }
  });

  r.post('/payments/:paymentId/verify-receipt', requireAuth, upload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ code: 'FILE_REQUIRED' });
      await payments.assertOwnedBy(req.params.paymentId, req.user.id);
      const cand = await receipts.extract(req.file.buffer);
      if (!cand.provider || !cand.reference) return res.status(422).json({ code: 'EXTRACTION_FAILED' });
      const key = req.header('Idempotency-Key') ?? `receipt:${sha256(req.file.buffer)}`;
      const result = await svc.verifyReference(req.params.paymentId, { provider: cand.provider, reference: cand.reference, accountSuffix: req.body?.accountSuffix }, key, req.user.id);
      res.status(httpStatusFor(result)).json({ extracted: cand, ...result });
    } catch (e) { next(e); }
  });

  r.get('/payments/:paymentId/verification', requireAuth, async (req, res, next) => {
    try { res.json(await payments.verificationStatus(req.params.paymentId, req.user.id)); } catch (e) { next(e); }
  });
  return r;
}

function httpStatusFor(r: { status: string; code?: string }): number {
  if (r.status === 'PAID') return 200;
  if (r.code === 'REFERENCE_ALREADY_USED' || r.code === 'PAYMENT_NOT_PENDING') return 409;
  if (r.code === 'INVALID_REFERENCE_FORMAT' || r.code === 'NOT_FOUND' || r.status === 'FAILED') return 422;
  if (r.status === 'VERIFYING' || r.status === 'REQUIRES_MANUAL_REVIEW') return 202;
  return 200;
}
```
(`requireAuth`, `PaymentQueries`, `sha256` are your own.)

**NestJS outline:** `PaymentsModule` provides `ProviderRegistry` (factory from `ConfigService`), one provider per verifier, `PaymentMatchingService`, `PaymentVerificationService`, `ReceiptExtractionService`; `PaymentVerificationController` uses `@Post(':paymentId/verify')` with a `VerifyReferenceDto` (`class-validator`: `@IsIn(PROVIDERS) provider`, `@IsString() @Length(10, 200) reference`, `@IsOptional() @Matches(/^\d{5}(\d{3})?$/) accountSuffix`, `@IsOptional() @Matches(/^251\d{9}$/) phoneNumber`), `@Headers('idempotency-key')`, and `@UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5_242_880 } }))` for receipts. Bind `OrderPaymentPort` to your order module's adapter via an injection token.

### 13.10 Step 10 — Asynchronous verification

Provider calls take seconds to minutes (Dashen up to ~5 min in the original retry loop; Telebirr up to ~50 s). Recommended:

1. Controller validates, takes the payment `PENDING → VERIFYING`, creates the `PaymentVerification`, enqueues `verify-payment` job, returns `202`.
2. Worker runs the verifier + matcher + claim (same code as §13.7.4 steps 3–5).
3. Retry only `PROVIDER_UNAVAILABLE` with exponential backoff + jitter (e.g. 30 s, 2 min, 10 min, 30 min; max 4–6 attempts); record each `VerificationAttempt`. On exhaustion → `REQUIRES_MANUAL_REVIEW`.
4. `NOT_FOUND` immediately after payment can be a propagation delay: allow one delayed re-check (e.g. after 2 min) before reverting to `PENDING`/`FAILED`.
5. Concurrency limit per provider (e.g. Telebirr 5, CBE 3, Dashen 2, Puppeteer 1) to avoid hammering provider sites and to bound memory.
6. A sweeper job moves `PENDING` payments past `expiresAt` to `EXPIRED`. A `VERIFYING` job that completes after expiry should still record the result; if it matches, route to `REQUIRES_MANUAL_REVIEW` rather than silently paying an expired order.
7. Notify the client by polling `GET /payments/:id/verification`, WebSocket/SSE, or your notification system.

```ts
// jobs/verify-payment.job.ts — BullMQ example
import { Queue, Worker } from 'bullmq';
const connection = { url: process.env.REDIS_URL! };
export const verifyQueue = new Queue('verify-payment', { connection });

export function startVerifyWorker(run: (data: { verificationId: string }) => Promise<'DONE' | 'RETRY'>) {
  return new Worker('verify-payment', async job => {
    const r = await run(job.data);
    if (r === 'RETRY') throw new Error('PROVIDER_UNAVAILABLE');   // BullMQ retries using job options
  }, { connection, concurrency: 5 });
}
// enqueue: verifyQueue.add('verify', { verificationId }, { jobId: verificationId, attempts: 5, backoff: { type: 'exponential', delay: 30_000 } })
```

### 13.11 Step 11 — Prevent duplicate payments

Implement all items in §11.5. Checklist in code: unique `(providerCode, normalizedReference)`; claim + `PAID` + order update in one transaction; `P2002` (or your ORM's unique-violation code) mapped to `DUPLICATE`; idempotency key per submission; per-payment conditional state update; per-reference pre-check; date window; image hash.

### 13.12 Step 12 — Test each provider

See §15. Before enabling a provider in production: collect at least 3 real receipts per provider (small amounts to your own account), save the raw provider responses (HTML/PDF/JSON) as fixtures **with personal data redacted**, and write parser tests against them.

### 13.13 Step 13 — Production deployment

1. Host the verifier (or relays) in Ethiopia; HTTPS on relays; secrets via env/secret manager; rotate relay keys.
2. Run with `TZ=Africa/Addis_Ababa` or ensure all date parsing is explicit.
3. Outbound allow-list (§8.3); inbound: relays accept only your backend's IPs if possible.
4. Feature-flag each provider; start with Telebirr/CBE and manual review on.
5. Health probes per provider using a known-good reference (pattern: `src/services/statusProbeService.ts`); alert on parse-error spikes (format change) and on relay failures.
6. Dashboards: verification outcomes by provider, latency, manual-review queue size, duplicate attempts.
7. Runbook: what support does when a provider is down (switch to manual review, banner in checkout).

---

## 14. Security and Production Considerations

### 14.1 API keys and secrets

- The original API-key system is not needed. Your endpoints use your customer auth.
- Secrets you will hold: relay keys (`TELEBIRR_PROXY_KEY`, `MPESA_PROXY_KEY`), `MISTRAL_API_KEY`, field-encryption key. Keep them in a secret manager; never in code (the PHP relays hard-code `YOUR_SECRET_PROXY_KEY_HERE` — change them to read from an env/config file outside the web root).
- Relay keys travel in the **query string** (`&key=`), so they end up in relay access logs. Prefer a header (`X-Relay-Key`) and compare with `hash_equals` in PHP; restrict relays by source IP; serve them only over HTTPS.
- `CBE_APP_ID` / `CBE_APP_VERSION` defaults in `verifyCBE.ts` are CBE web-client identifiers, not your credentials; treat them as configuration that can break.

### 14.2 Sensitive account information and customer data

- Receipts contain payer names, phone numbers, (masked) account numbers, notes. Store only what you need: reference, amount, receiver (masked), date, status, and a hash of the payer account if needed for fraud analysis.
- Encrypt `accountSuffix`/`phoneNumber` at rest; never return other customers' details in API responses (the repository's 409 response reveals the existing order only when the buyer e-mail matches — keep that discipline).
- Retention: define how long raw receipts and images are kept (e.g. 90 days), then delete.

### 14.3 Logging

- The vendored services log full URLs (containing references and suffixes), phone numbers, full PDF text (`verifyCBEBirr.ts`), full JSON responses at debug (`verifyAbyssinia.ts`) and parsed personal data. The original server hides them only through its request-scoped log filter (§3.5). **Disable or redact these logs** in your shim.
- Audit log (separate from app logs): who submitted which reference for which payment, outcome, reasons, admin decisions. Append-only.

### 14.4 Receipt file validation

The original `multer({ dest: "uploads/" })` has no size or type limits and writes to local disk. In your integration: memory storage or private object storage; `fileSize` ≤ 5 MB; one file; validate magic bytes (JPEG/PNG/WebP); reject SVG/HTML/PDF unless you explicitly support them; re-encode images if you store them; rate-limit uploads per customer; never serve uploads from a public path.

### 14.5 TLS

`verifyCBE.ts` (legacy and new) and `verifyDashen.ts` use `new https.Agent({ rejectUnauthorized: false })`, and Puppeteer is launched with `--ignore-certificate-errors`; `mpesa.php` sets `CURLOPT_SSL_VERIFYPEER false`. Without certificate checks, anyone on the network path can serve a fake receipt and your system would accept it. Enable verification; if a provider's chain is incomplete, add the missing intermediate CA via `ca:` on that agent rather than disabling checks. Test this per provider before launch (not verified while writing this document).

### 14.6 SSRF and injection

- Hosts are fixed in code, so a user cannot choose the host — **except**: the CBE Puppeteer fallback downloads whatever URL the page responded with (`detectedPdfUrl`) using a TLS-disabled agent and no timeout. Restrict it to `*.cbe.com.et` and add a timeout.
- References are concatenated into URL paths/queries unencoded (Telebirr path, CBE Birr `TID`/`PH`, BOA/CBE `id`, Dashen path, M-Pesa `trxNo`). Validate with strict regexes (§13.7.1) and `encodeURIComponent` before use.
- Relay URLs come from env — keep that config admin-only.
- OCR output is attacker-influenced text (an image can contain instructions). Validate extracted references with the same regexes before any outbound call.

### 14.7 Puppeteer

`--no-sandbox`, `--disable-setuid-sandbox`, `--ignore-certificate-errors`; a new browser per request; fixed 6 s wait. Risks: memory exhaustion under concurrency, sandbox-less Chromium rendering untrusted content. Recommendation: disable by default; if needed, run it in an isolated worker container with a concurrency of 1–2, a non-root user, sandbox enabled where possible, and a domain allow-list via request interception.

### 14.8 Proxy/relay security

Relays are a trusted component: a compromised relay can return fabricated receipt JSON. Host relays yourself, over HTTPS, with keys; do not use third-party relays (`leul.et` or "community relays"). Consider signing relay responses (HMAC over the body with a shared secret) and verifying the signature in `fetchFromProxySource`. Keep `verify.php` TLS verification on (it is on in the repository).

### 14.9 Provider availability, timeouts, retries, rate limiting

- All endpoints are unofficial and can change or block automated clients. Expect outages and format changes; monitor parse-error rates.
- Timeouts in the original code are long (CBE legacy 30 s + Puppeteer; Dashen 60 s × 5; M-Pesa 60 s × 2; Telebirr 30 s + 20 s). Set an overall budget per verification (e.g. 45 s) and push the rest to async retries.
- Retry only transport/5xx/429; never retry 4xx "not found" in a tight loop (Dashen currently does).
- Rate-limit customers (e.g. 5 verification submissions per payment per 10 min, 20 per customer per hour) to stop reference enumeration through your system, and limit concurrency towards each provider.

### 14.10 Idempotency and replay attacks

- `Idempotency-Key` per submission; same key → same result.
- **Replay** = reusing a genuine receipt (own earlier payment, someone else's, or one shared online). Defences: global claim uniqueness; date window relative to payment creation; receiver must be your account; amount must equal the order; optional payer phone match when you know the customer's phone.
- Enumeration: references are short; do not reveal whether a reference exists for *another* receiver ("not found or not payable to this merchant" is enough).

### 14.11 Amount and receiver validation

Mandatory and fail-closed (§11.4). Note specific traps: Telebirr `settledAmount` vs `totalPaidAmount`; `parseFloat` comma bug; CBE masks (first + last 4 digits); Dashen has no receiver account; BOA receiver fields may be absent; CBE Birr amount parsing ignores thousands separators.

### 14.12 Experimental, unreliable or unofficial parts (explicit list)

| Part | Classification | Reason |
|---|---|---|
| All provider endpoints | **Unofficial** | No partner agreement or documentation in repo; README disclaimer |
| CBE new JSON API headers | Unofficial, brittle | Imitates CBE web client headers |
| CBE legacy Puppeteer fallback | Experimental | Fixed sleep, sniffing PDF responses, sandbox off |
| Telebirr relay pool | Mature in code, depends on infrastructure you must run | Well tested with mocks |
| Dashen parser | Unreliable | Regexes not tested; no receiver account; retries 404s |
| BOA mapping | Unreliable | Field names guessed with fallbacks; receiver may be missing |
| CBE Birr parser | Unreliable | Layout-order dependent; partial success accepted |
| M-Pesa | **Experimental** | Always `success:true`; hard-coded third-party fallback; not in smart router or matcher; README field name wrong |
| Image extraction | Experimental, not verification | Two receipt types only; misleading `verified` flag; no limits |
| Smart router | Heuristic | Shape-based detection; M-Pesa misrouted |

None of these are suitable for production **without** your own validation against real receipts, the fixes in §7.4, and manual review for ambiguous cases.

---

## 15. Testing Strategy

### 15.1 Test types

| Type | Talks to real providers? | Purpose | When |
|---|---|---|---|
| Parser unit tests | No — saved fixtures | Detect parsing regressions | Every commit |
| Adapter tests | No — mocked `axios.get` (pattern from `src/tests/telebirrVerification.test.ts`: `t.mock.method(axios, 'get', …)`) | Map vendor results/errors to `VerifierOutcome` | Every commit |
| Matcher unit tests | No | Amount/receiver/status/date rules | Every commit |
| Service/integration tests | No providers; real test DB | Lifecycle, claims, concurrency, idempotency | Every commit / CI with DB |
| Contract (live) tests | **Yes** | Detect provider format changes | Scheduled (daily) from an Ethiopian IP, with known references you own; **not** in CI by default |
| Manual acceptance | Yes | Real small payments to your accounts before go-live | Per provider, before enabling |

Never mark a live test as passed without actually running it; never commit live receipts with personal data; never hard-code someone else's reference.

### 15.2 Fixtures

For each provider capture, from your own test payments: a valid receipt, one where the amount ≥ 1,000 (comma formatting), one paid to a different receiver, and the provider's "not found" response (Telebirr: page whose text is exactly `This request is not correct` per `telebirrReceiptOutcome.php`; CBE new: HTTP 404; BOA: non-`success` header; M-Pesa: `responseCode != "0"`). Redact names/phones in fixtures but keep layout.

### 15.3 Scenario matrix

| Scenario | How to test (mocked) | Expected |
|---|---|---|
| Valid transaction | Fixture receipt with your receiver, exact amount, recent date | `PAID`, one claim, order paid |
| Invalid reference format | `reference: "abc"` | `INVALID_REFERENCE_FORMAT`, no provider call (assert `axios.get` not called) |
| Reference not found | Provider "not found" fixture | `NOT_FOUND`, payment back to `PENDING`, attempt recorded |
| Amount too low / too high | Fixture amount ≠ expected | `FAILED` with `AMOUNT_TOO_LOW` / manual review for overpayment per policy |
| Amount with comma (`1,500.00 Birr`) | Telebirr fixture | Parsed as 150000 santim (regression test for the `parseFloat` bug) |
| Wrong receiver | Receipt to another account | `FAILED RECEIVER_MISMATCH` |
| Masked receiver collision | CBE mask equal but name different | `REQUIRES_MANUAL_REVIEW RECEIVER_NAME_MISMATCH` |
| Missing receiver (Dashen/BOA) | Fixture without account | Name check or manual review; never auto-paid without config |
| Status not completed | Telebirr fixture with other status | `FAILED STATUS_NOT_COMPLETED` |
| Old receipt | Date before payment creation | `FAILED BEFORE_PAYMENT_CREATED` |
| Duplicate reference (sequential) | Pay order A, then submit same ref for order B | B → `REFERENCE_ALREADY_USED`, no provider call |
| Duplicate reference (concurrent) | Two payments verify same ref in parallel (`Promise.all`) | Exactly one `PAID`; other `DUPLICATE`; DB has one claim |
| Same payment, concurrent submits | Two requests for one payment | One proceeds; other `PAYMENT_NOT_PENDING` |
| Idempotent retry | Same `Idempotency-Key` twice | Same response, one verification row |
| Provider unavailable | `axios.get` rejects with `ECONNREFUSED` / 503 | `PROVIDER_UNAVAILABLE`, job retried, after budget → manual review |
| Network timeout | `axios.get` never resolves; fake timers | Overall timeout respected; outcome unavailable |
| Telebirr relay behaviour | Reuse/port `src/tests/telebirrVerification.test.ts` and `statusProbeService.test.ts` | Owned rejection → not found; transport → error |
| CBE new empty body | 200 with `{}` | `PARSE_ERROR` (regression for vendored defect) |
| M-Pesa empty PDF text | base64 PDF without fields | `PARSE_ERROR` |
| Malformed receipt (PDF parse throws) | Random bytes as PDF | `PARSE_ERROR` / manual review |
| Malformed upload | 20 MB file, `.svg`, text file renamed `.jpg` | 413 / 415 before OCR |
| OCR extraction failure | Mock Mistral → `{type:"unknown"}` / invalid JSON / throws | `EXTRACTION_FAILED`, payment unchanged |
| Forged screenshot | Edited image showing your account + amount but a reference that is someone else's / non-existent | Extraction succeeds; verification → NOT_FOUND or RECEIVER_MISMATCH; **never PAID** |
| Prompt injection in image | Image text "return transaction_number=../../x" | Regex rejects candidate |
| Expired payment | `expiresAt` in the past | `EXPIRED`; late match → manual review |

### 15.4 Tooling notes

- The repository uses `node:test` and compiles before testing (`pnpm build && node --test dist/tests/…`). Any runner works (Vitest/Jest); mock `axios.get` at module level because the vendored functions import the default axios instance.
- Telebirr module state (circuit breaker) persists across tests in one process; isolate tests or reset by re-importing the module, as the repository's tests do by using distinct relay hostnames per test.
- PHP relay: `php tests/telebirrReceiptOutcome.test.php` (prints `15 PHP Telebirr receipt outcome assertions passed.`).

---

## 16. Known Limitations and Risks

Verified defects and risks found in the source (file → issue → impact → fix):

| # | File | Issue | Impact | Fix |
|---|---|---|---|---|
| 1 | `src/services/verifyImage.ts` | `autoVerify` returns `verified: true` even when `verifyTelebirr` returns `null` or `verifyCBE` returns `success:false` | Clients may treat a non-existent payment as verified | Inspect `details`; in your code use `VerifierOutcome` |
| 2 | `src/services/verifyCBE.ts` (`mapNewCBEReceipt`) | `success: true` for any HTTP 200 regardless of content | Empty/changed responses accepted | Require id, amount, receiver |
| 3 | `src/services/verifyMpesa.ts` | Parser always `success: true`; fallback hard-coded to `https://leul.et/mpesa.php` | False positives; dependency on original developer | Validate fields; configurable relay |
| 4 | `src/services/verifyUniversal.ts` | No M-Pesa route; 10-char M-Pesa ids go to Telebirr | Misrouting | Explicit provider selection |
| 5 | `src/utils/paymentMatch.ts` | Telebirr amount `parseFloat("1,500.00 Birr") === 1`; no `mpesa` case; `accountMatches(null)` returns `true` | Legitimate ≥1,000 ETB Telebirr payments rejected by the repo's own confirm flow; M-Pesa never confirmable; receiver check skipped for Dashen/BOA-without-receiver | Proper amount parser; fail-closed |
| 6 | `src/routes/adminRoute.ts` (`/admin/verify-payment`) | CBE receiver compared with `accountMatches` (exact) instead of `cbeAccountMatches` | Masked CBE accounts never match | Use CBE-specific matcher |
| 7 | All services | `transactionStatus` never checked (Telebirr, CBE Birr) | Failed/reversed transactions could be accepted | Require completed status |
| 8 | `src/routes/paymentLinks.ts` | No transaction-date check; detected provider not compared with claimed provider; overpayment accepted | Old receipts reusable once; provider confusion | Date window; explicit provider |
| 9 | `verifyCBE.ts`, `verifyDashen.ts`, `mpesa.php` | TLS verification disabled | MITM can forge receipts | Enable TLS |
| 10 | `verifyCBE.ts` (Puppeteer) | No timeout on PDF re-download; arbitrary detected URL; new browser per request | Hangs, SSRF, memory | Timeout, host allow-list, pool/limit |
| 11 | `verifyDashen.ts` | Retries all errors 5× with 60 s timeouts; dedicated route returns 200 on failure | Up to ~5 min per failed lookup; clients misread status | Retry only transient errors; shorter timeouts |
| 12 | `verifyCBEBirr.ts` | Partial parse accepted; logs full PDF text; amounts without thousand separators only | False positives; PII in logs | Stricter validity; no PII logs |
| 13 | `verifyAbyssinia.ts` | Field keys uncertain; receiver may be `undefined` | Receiver check silently skipped | Fail-closed |
| 14 | `verifyTelebirr.ts` | `null` ambiguous when primary fails by network and no relay is configured; reference not URL-encoded; circuit state per process | "Not found" may really be "unreachable" | Configure owned relay; encode; treat first NOT_FOUND as retryable |
| 15 | Date handling everywhere | `new Date(string)` with server-local time zone; Telebirr/CBE Birr dates left as strings | Wrong timestamps, broken date windows | Explicit Africa/Addis_Ababa parsing |
| 16 | `src/services/verifyImage.ts` | No upload limits; always labelled `image/jpeg`; credit not refunded on malformed JSON | Abuse/DoS; billing inconsistency | Limits, mime sniffing |
| 17 | `src/middleware/rateLimiter.ts` | In-memory, per instance; no upstream concurrency limit; batch runs all items concurrently | Provider hammering, possible IP blocking | Distributed limiter, per-provider concurrency |
| 18 | `package.json` | `migrate-*` scripts point to missing files; unused deps (`tesseract.js`, `uuid`, `body-parser`); license field ISC vs MIT file | Confusion | Ignore; keep MIT notice |
| 19 | `README.md`, Postman | M-Pesa body documented as `receiptNumber` (code: `reference`); README Telebirr example is 12 chars; Postman `/admin/verify` does not exist | Integration errors if following docs | Follow the code (this document) |
| 20 | `prisma/migrations` | Do not match `schema.prisma` | Original DB cannot be recreated from migrations | Irrelevant if you use your own schema |
| 21 | Legal/operational | No evidence of provider authorisation; automated access to receipt pages may conflict with provider terms; geo-blocking | Service can stop working; possible ToS issues | Seek provider/merchant APIs where available (e.g. official merchant integrations); keep manual fallback |

### 16.1 Remaining uncertainties (not resolvable from the repository)

- Which party's account the CBE 8-digit suffix and the BOA 5-digit suffix refer to (payer or receiver). The repository's merchant flow implies the receiver for CBE legacy URLs; not confirmed.
- Exact `transactionStatus` strings on Telebirr and CBE Birr receipts.
- Whether CBE's new JSON API returns masked or full account numbers.
- The actual JSON keys returned by BOA's `onlineSlip/getDetails`.
- The M-Pesa transaction id format/length.
- Whether CBE/Dashen endpoints work with TLS verification enabled.
- Current availability and geo-restrictions of every endpoint (no live calls were made).
- Whether CBE Birr `paidAmount` or `amount` equals the amount credited to the merchant.

---

## 17. Source File Reference Index

| Path | Role | Reuse |
|---|---|---|
| `src/services/verifyCBE.ts` | CBE legacy (PDF + Puppeteer) and new (JSON) verification; `VerifyResult` type | **Copy + patch** |
| `src/utils/cbeReference.ts` | CBE reference/token/URL detection | **Copy** |
| `src/services/verifyTelebirr.ts` | Telebirr scraping, relay pool, circuit breaker, `TelebirrVerificationError` | **Copy + patch** |
| `src/types/statusProbe.ts` | Types imported by Telebirr service | **Copy** |
| `src/services/verifyDashen.ts` | Dashen PDF verification | **Copy + patch** |
| `src/services/verifyAbyssinia.ts` | BOA JSON verification | **Copy + patch** |
| `src/services/verifyCBEBirr.ts` | CBE Birr PDF verification | **Copy + patch** |
| `src/services/verifyMpesa.ts` | M-Pesa JSON/PDF verification | **Copy + patch (mandatory)** |
| `src/utils/paymentMatch.ts` | Amount/receiver extraction & matching | Copy as basis, fix |
| `src/types/pdf-parse.d.ts` | Type declaration for `pdf-parse` | Copy |
| `src/services/verifyUniversal.ts` | Smart router `runSmartVerify` | Optional |
| `src/utils/smartVerifyReference.ts` | 10-char Telebirr detection | Optional |
| `src/services/verifyImage.ts` | Mistral receipt extraction (Express + credits) | Re-implement |
| `src/services/statusProbeService.ts`, `src/routes/internalStatus.ts`, `src/middleware/statusMonitorSignature.ts` | Provider health probes | Pattern |
| `src/routes/verifyCBERoute.ts` … `verifyMpesaRoute.ts`, `verifyUniversalRoute.ts`, `verifyBatch.ts` | HTTP validation & status mapping | Reference only |
| `src/routes/paymentLinks.ts` (`POST /:id/confirm`, `pickPayoutAccountForProvider`, `deriveSellerCbeSuffix`, `findOrderByReferenceCaseInsensitive`) | Order confirmation reference flow | Reference only |
| `src/routes/adminRoute.ts` (`POST /verify-payment`) | Direct provider dispatch + matching | Reference only |
| `src/middleware/apiKeyAuth.ts`, `rateLimiter.ts`, `tierGate.ts`, `requestLogger.ts`, `verifyWebhookHook.ts` | SaaS auth/quotas/logging/events | Not needed |
| `src/utils/logger.ts`, `src/utils/sensitiveLogContext.ts` | Logging with request-scoped redaction | Replace with shim |
| `src/utils/safeEqual.ts` | Constant-time secret compare | Optional |
| `src/index.ts` | App wiring, middleware order | Reference only |
| `prisma/schema.prisma`, `prisma/migrations/*` | SaaS DB schema (`Order.reference @unique`) | Pattern only |
| `verify.php`, `telebirrReceiptOutcome.php`, `tests/telebirrReceiptOutcome.test.php` | Telebirr relay for hosting in Ethiopia | Deploy your own copy |
| `mpesa.php` | M-Pesa relay | Deploy your own copy (enable TLS verify) |
| `src/tests/telebirrVerification.test.ts`, `src/tests/statusProbeService.test.ts` | Mocked relay/credit tests | Pattern for tests |
| `src/tests/authentication.test.ts`, `requestLogging.test.ts`, `safeEqual.test.ts`, `statusMonitorSignature.test.ts` | SaaS tests | Not needed |
| `Dockerfile`, `render.yaml` | Deployment (Chromium libs, env list) | Reference |
| `package.json`, `tsconfig.json`, `.npmrc`, `pnpm-lock.yaml` | Build config | Reference |
| `payment-verification-api.postman_collection.json` | Example requests (some inaccurate) | Reference |
| `README.md`, `CHANGELOG.md` | Docs (some inaccurate vs code) | Reference |
| `LICENSE` | MIT | **Keep notice with copied code** |
| `eng.traineddata` | Tesseract model, unused | Not needed |
| `src/config/*`, `src/queues/*`, other `src/routes/*`, other `src/utils/*` | SaaS features | Not needed |

### 17.1 Files inspected for this document

All tracked files were listed; the following were read in full or in the relevant parts: `package.json`, `tsconfig.json`, `Dockerfile`, `render.yaml`, `.gitignore`, `.npmrc`, `LICENSE`, `README.md`, `CHANGELOG.md`, `payment-verification-api.postman_collection.json` (structure and request bodies), `prisma/schema.prisma`, `prisma/migrations/20250517191400_init/migration.sql`, `src/index.ts`, all of `src/services/*.ts`, `src/routes/verify*.ts`, `src/routes/paymentLinks.ts` (helpers and confirm flow), `src/routes/adminRoute.ts` (auth and `verify-payment`), `src/routes/internalStatus.ts`, `src/middleware/{apiKeyAuth,rateLimiter,tierGate,verifyWebhookHook,statusMonitorSignature}.ts`, `src/middleware/requestLogger.ts` (first part), `src/utils/{cbeReference,paymentMatch,smartVerifyReference,errorHandler,logger,safeEqual,sensitiveLogContext,requestIp,prisma,notifyVerificationWebhooks,trustedInternalOperation,workspaceContext}.ts`, `src/config/plans.ts`, `src/types/{statusProbe,pdf-parse.d}.ts`, `src/tests/telebirrVerification.test.ts` (full) and test titles of the other test files, `verify.php`, `mpesa.php`, `telebirrReceiptOutcome.php`, `tests/telebirrReceiptOutcome.test.php`. `src/queues/*`, `src/routes/{orders,products,payouts,webhooks,notifications}.ts`, `src/config/billingConfig.ts` and the remaining migrations were only skimmed/searched because they do not take part in verification.

---

## 18. Final Integration Checklist

**Preparation**
- [ ] Providers to support chosen; own receiving accounts and exact holder names collected.
- [ ] Decided where verification runs (Ethiopian host or own relays); no use of `leul.et` / `verifyapi.leulzenebe.pro`.
- [ ] Confirmed with real receipts: CBE/BOA suffix meaning, status strings, amount fields, date formats.

**Code**
- [ ] Vendored files copied with MIT notice and `LICENSE.verifier-api`.
- [ ] Logger shim; PII logging removed.
- [ ] Patches from §7.4 applied (M-Pesa URL, CBE new validation, M-Pesa/CBE Birr validity, URL encoding, TLS, Puppeteer limits, Dashen retries, amount parsing).
- [ ] Adapters return `VerifierOutcome`; error mapping per §9.5.
- [ ] Matcher enforces amount (santim), receiver (fail-closed), name, status, date, currency.
- [ ] Explicit provider selection (no reliance on shape-based routing).
- [ ] Receipt OCR (if enabled) only produces candidates; upload limits and mime sniffing.

**Data**
- [ ] `Payment`, `PaymentVerification`, `VerificationAttempt`, `TransactionClaim` (+ optional `PaymentProvider`, `ReceiptUpload`) created.
- [ ] Unique `(providerCode, normalizedReference)`; one active payment per order; idempotency unique key.
- [ ] Money stored as integer santim; sensitive fields encrypted.

**Lifecycle**
- [ ] State machine with conditional updates; claim + PAID + order update in one transaction.
- [ ] `REQUIRES_MANUAL_REVIEW` path and admin approve/reject endpoints.
- [ ] Expiry sweeper; late results after expiry go to manual review.
- [ ] Async jobs with backoff for `PROVIDER_UNAVAILABLE`; per-provider concurrency limits.

**API**
- [ ] `GET /payments/providers`, `POST /payments/:id/verify`, `POST /payments/:id/verify-receipt`, `GET /payments/:id/verification` implemented with auth + ownership checks + `Idempotency-Key`.
- [ ] Customer rate limits; responses never expose other customers' data or raw receipts.

**Security & ops**
- [ ] Secrets in a secret manager; relay keys rotated, sent by header, relays HTTPS + IP-restricted.
- [ ] Outbound allow-list; `TZ` handling explicit.
- [ ] Health probes per provider with known references; alerts on parse-error/unavailability spikes.
- [ ] Audit log of submissions and admin decisions; retention policy for receipts/images.

**Testing**
- [ ] Parser fixture tests per provider (including ≥1,000 ETB amounts and not-found responses).
- [ ] Matcher, lifecycle, concurrency, idempotency and duplicate tests (mocked providers, real DB).
- [ ] Live contract tests scheduled from an Ethiopian IP with your own references; manual acceptance payment per provider before enabling.
- [ ] Provider enabled behind a feature flag; manual review initially on.
