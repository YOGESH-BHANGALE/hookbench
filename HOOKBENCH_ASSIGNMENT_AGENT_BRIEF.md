# Frigga Cloud – Software Developer Intern Assignment: HookBench Complete Build Brief

> **Project:** HookBench – Webhook Reliability Testing Platform  
> **Purpose:** A MERN application that helps developers test whether their webhook receivers handle retries, duplicate deliveries, invalid signatures, timeouts, and out-of-order events safely.  
> **Important:** The candidate owns the implementation and must be able to explain it. Use Code0 during development and record only genuine usage. Never invent Code0 activity or test results.

---

## 1. Assignment context and project fit

The Frigga Cloud assessment asks the candidate to build a small, functional MERN application that solves a practical problem. The submission is evaluated on implementation, maintainability, problem-solving, Code0 usage, testing, documentation, and independent understanding.

HookBench is a developer-tooling / reliability-engineering project. It is intentionally different from a webhook inbox or request inspector:

- A webhook inspector primarily receives and displays incoming requests.
- **HookBench actively sends controlled test deliveries to a developer-owned webhook receiver and evaluates the receiver's responses against explicit test expectations.**

The goal is to help developers catch integration failures before production. HookBench does not claim to prove internal business-side effects (for example, whether a payment was actually processed once); it can verify observable HTTP behaviour and user-configured assertions.

### Problem statement

Webhook providers may retry deliveries, send the same event more than once, deliver events late, or encounter timeouts and server errors. A receiver that works for the happy path may still mishandle duplicate events, invalid signatures, retries, or unusual delivery order. Developers need a repeatable way to test those behaviours before relying on the integration in production.

### Target users

- Backend developers integrating Stripe-like payment, GitHub, or other webhook providers.
- Small engineering teams building and maintaining webhook consumers.
- QA engineers who need repeatable webhook reliability test cases.

### Project positioning

Do not describe HookBench as a unique invention or claim no one else has built something similar. Position it as a focused, educational reliability testbench with a clear MVP and explicit trade-offs.

---

## 2. Product definition

### One-line description

**HookBench is a webhook reliability testbench that sends controlled event scenarios to a developer-owned endpoint and reports whether the receiver behaves as expected.**

### Core workflow

1. The user signs in and creates a project.
2. The user registers a webhook receiver URL they own or are authorised to test.
3. The user creates a test suite and chooses scenarios.
4. HookBench sends test requests with traceable event IDs and records the HTTP response, latency, and delivery attempts.
5. HookBench evaluates configured assertions and marks each test case passed, failed, or inconclusive.
6. The user reviews the run report, inspects redacted request/response details, and re-runs a case after fixing their receiver.

### Important scope boundary

HookBench is a **test sender**, not a public webhook inbox, event broker, production queue, payment gateway, or DDoS/load-testing service. It does not need real Stripe/GitHub credentials. Use a local mock receiver for development and demo purposes.

---

## 3. MVP features – build these first

### 3.1 Authentication and projects

- Register, log in, and retrieve the current user using JWT.
- Passwords are hashed with bcrypt.
- Users can create and manage their own projects.
- Every project, endpoint, suite, and run is scoped to its owner/project. Enforce ownership in every database query; do not trust IDs supplied by the client.
- For a 72-hour MVP, use a single-user workspace model. Team invitations and multi-tenant billing are out of scope.

### 3.2 Webhook endpoint registry

Each endpoint stores:

- Friendly name and project reference.
- Receiver URL and HTTP method (MVP: POST only).
- Optional custom headers.
- Optional shared signing secret, encrypted at rest.
- Request timeout (for example, 1–10 seconds; enforce server-side bounds).
- Expected HTTP status range (default 200–299).
- Optional expected response JSON path/value or response-header assertion.
- Created/updated timestamps and active state.

Require the user to confirm that they own or are authorised to test the destination. Never allow arbitrary internal/private destinations by default.

### 3.3 Test suites and scenario builder

A test suite belongs to one endpoint and contains one or more scenarios. Keep the scenario builder small and understandable.

MVP scenario types:

1. **Valid delivery:** Send a valid JSON event and expect a configured successful status.
2. **Invalid signature:** Send a deliberately incorrect signature and expect the receiver to reject it (typically 400 or 401, configurable).
3. **Missing signature:** Omit the signature header and verify the receiver rejects it.
4. **Duplicate delivery:** Send the same event ID and payload more than once. The user configures the expected status/response for each delivery. Explain that HTTP responses alone cannot prove the receiver performed its business side effect exactly once.
5. **Retry behaviour:** Simulate a sender retry policy after retryable responses (such as 5xx or timeout). Record every attempt and backoff. Cap the number of attempts and total run duration.
6. **Timeout handling:** Use a short request timeout and record timeout outcomes. The receiver can be a deliberately slow local demo target.
7. **Out-of-order delivery:** Send two or more events with sequence metadata in a deliberately reversed order. Evaluate the configured response assertions; do not claim to know the receiver's internal state.

Optional, only after the MVP works:

- Small bounded concurrency/burst scenario.
- Custom JSONPath-style assertions.
- Import a saved event payload from a JSON file.

### 3.4 Delivery engine

For every attempt:

- Create a unique run ID and test-case ID.
- Generate a stable event ID for retries and duplicate-delivery scenarios.
- Include diagnostic headers such as `X-HookBench-Event-Id`, `X-HookBench-Delivery-Id`, `X-HookBench-Attempt`, and `X-HookBench-Event-Type`.
- Send JSON using Node's `fetch` with an abort timeout.
- Record start time, response status, latency, a safe subset of response headers, and a redacted response body preview.
- Classify network errors, timeouts, and HTTP responses separately.
- Retry only according to the scenario's explicit retry policy. Set a small maximum attempt count and bounded backoff.
- Never allow a failed test request to crash the API server or worker.

Suggested retry defaults for a demo: at most 3 attempts, with short configurable delays (for example 300 ms, 700 ms, then 1.5 s). Do not implement unlimited retries.

### 3.5 Signature testing

Use HMAC-SHA256 for the MVP:

- Serialize the payload once to a UTF-8 JSON string.
- Calculate `HMAC_SHA256(secret, exactRawBody)`.
- Send `X-HookBench-Signature: sha256=<hex-digest>` for a valid-signature test.
- For invalid-signature tests, alter the digest; for missing-signature tests, omit the header.
- Document this exact scheme because webhook providers use different canonicalization rules.
- Use Node's `crypto.timingSafeEqual` when comparing fixed-length digests in the HookBench demo receiver/test helper.
- Encrypt stored secrets with AES-256-GCM using an application key from the environment. Never return decrypted secrets from an API.

### 3.6 Run results and report

A run report should show:

- Overall status: queued, running, passed, failed, or cancelled.
- Total, passed, failed, and inconclusive test cases.
- Per-scenario status and duration.
- Attempt timeline with attempt number, HTTP status, latency, and error category.
- Redacted request/response inspection.
- Assertion results explaining exactly why a case passed or failed.
- Run creation/completion times.

Use three result states:

- **Passed:** all configured assertions passed.
- **Failed:** at least one configured assertion failed.
- **Inconclusive:** no reliable evaluation was possible (for example, DNS failure or a setup error).

Do not mark a case passed simply because the endpoint returned any 2xx if the configured assertions require more.

### 3.7 Dashboard and analytics

The dashboard can remain compact:

- Registered endpoints.
- Test runs in the selected period.
- Pass rate (only for completed, evaluable cases).
- Recent failed scenarios.
- Average/p95 response latency for completed attempts (optional if time permits).

Use MongoDB aggregation for at least one useful report, such as run counts and pass rate by day or endpoint. Avoid loading every run into React and calculating all analytics client-side.

---

## 4. Suggested UI pages

1. **Login / Register** – simple form with client-side validation.
2. **Dashboard** – endpoint count, recent runs, pass rate, latest failures.
3. **Projects** – create/select a project.
4. **Endpoints** – list, add, edit, deactivate, and test endpoint connectivity.
5. **Endpoint detail** – endpoint configuration, associated suites, latest runs.
6. **Test suite builder** – select scenario types, edit event JSON, expected status, timeout and retry limits.
7. **Run detail** – result summary, scenario rows, delivery-attempt timeline, redacted request/response inspector.
8. **Settings** – profile and safe project settings.

Keep the UI responsive and usable. Prioritise a complete working flow over elaborate animation.

---

## 5. Architecture

```text
React + Vite client
  |  JWT-authenticated REST requests
  v
Express API
  |-- auth / ownership middleware
  |-- Zod request validation
  |-- controllers -> services
  |-- endpoint / suite / run APIs
  v
MongoDB (Mongoose)
  |-- User
  |-- Project
  |-- WebhookEndpoint
  |-- TestSuite
  |-- TestRun
  |-- TestCaseResult / DeliveryAttempt

Run execution worker
  |-- atomically claims queued TestRun
  |-- executes scenarios with bounded concurrency
  |-- sends HTTP requests to authorised public receiver URLs
  |-- stores attempts and assertion results
  v
Developer-owned webhook receiver / local mock receiver
```

### Recommended backend boundaries

- **Routes:** define URL and HTTP method only.
- **Controllers:** translate HTTP input/output; do not hold business logic.
- **Services:** endpoint validation, suite management, run orchestration, delivery, signature generation, assertions, analytics.
- **Models:** Mongoose schemas and indexes.
- **Middleware:** authentication, ownership, validation, rate limiting, central errors.
- **Jobs/worker:** atomically claim and execute queued runs.
- **Utils:** safe URL checks, redaction, payload serialization, IDs, time helpers.

### Execution model for a 72-hour assignment

Use a simple worker in the server process with a short polling interval. A worker claims a queued run with one atomic `findOneAndUpdate` and changes its status to `running`. This prevents two worker loops from claiming the same run.

For a more reliable deployment, the worker can later run as a separate process. Document that the assignment MVP uses a single-process worker and is not yet a distributed job platform.

---

## 6. Data model (Mongoose)

Keep schemas small. Add indexes for common lookups and enforce ownership in services.

### User

```js
{
  name: String,
  email: { type: String, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, select: false },
  createdAt: Date,
  updatedAt: Date
}
```

### Project

```js
{
  name: String,
  description: String,
  owner: { type: ObjectId, ref: 'User', index: true },
  createdAt: Date,
  updatedAt: Date
}
```

### WebhookEndpoint

```js
{
  project: { type: ObjectId, ref: 'Project', index: true },
  name: String,
  url: String,
  method: { type: String, enum: ['POST'], default: 'POST' },
  headers: Map,
  encryptedSecret: String, // AES-256-GCM ciphertext; never expose
  timeoutMs: Number,
  expectedStatus: { min: Number, max: Number },
  active: Boolean,
  createdAt: Date,
  updatedAt: Date
}
```

### TestSuite

```js
{
  project: { type: ObjectId, ref: 'Project', index: true },
  endpoint: { type: ObjectId, ref: 'WebhookEndpoint', index: true },
  name: String,
  scenarios: [
    {
      name: String,
      type: String, // valid, invalid_signature, missing_signature, duplicate, retry, timeout, out_of_order
      enabled: Boolean,
      payload: Object,
      expectedStatuses: [{ min: Number, max: Number }],
      timeoutMs: Number,
      maxAttempts: Number,
      retryDelaysMs: [Number],
      duplicateCount: Number,
      sequenceOrder: [Number],
      assertions: [{ type: String, path: String, expected: String }]
    }
  ],
  version: Number,
  createdAt: Date,
  updatedAt: Date
}
```

Validate scenario settings with Zod before saving. In a production-grade system, scenario types should have separate strongly typed configuration schemas. For the assignment, use a discriminated union in Zod and a clear service per scenario type.

### TestRun

```js
{
  project: { type: ObjectId, ref: 'Project', index: true },
  suite: { type: ObjectId, ref: 'TestSuite', index: true },
  suiteVersion: Number,
  endpointSnapshot: { name: String, url: String, method: String, timeoutMs: Number },
  status: { type: String, enum: ['queued', 'running', 'passed', 'failed', 'cancelled', 'inconclusive'], index: true },
  summary: { total: Number, passed: Number, failed: Number, inconclusive: Number },
  startedAt: Date,
  completedAt: Date,
  lockedAt: Date,
  triggeredBy: { type: ObjectId, ref: 'User' },
  createdAt: Date
}
```

Snapshot the suite version/config at run creation so later suite edits do not silently change an already queued run. Never snapshot decrypted secrets into client-visible fields.

### TestCaseResult

```js
{
  run: { type: ObjectId, ref: 'TestRun', index: true },
  scenarioName: String,
  scenarioType: String,
  status: { type: String, enum: ['passed', 'failed', 'inconclusive'] },
  assertionResults: [{ name: String, passed: Boolean, expected: String, actual: String }],
  attemptCount: Number,
  totalDurationMs: Number,
  startedAt: Date,
  completedAt: Date
}
```

### DeliveryAttempt

```js
{
  run: { type: ObjectId, ref: 'TestRun', index: true },
  caseResult: { type: ObjectId, ref: 'TestCaseResult', index: true },
  eventId: String,
  deliveryId: String,
  attemptNumber: Number,
  requestMethod: String,
  requestUrlHost: String, // host only; avoid persisting query secrets
  requestHeadersRedacted: Object,
  requestBodyPreview: String,
  responseStatus: Number,
  responseHeadersRedacted: Object,
  responseBodyPreview: String,
  latencyMs: Number,
  outcome: String, // response, timeout, network_error
  errorCode: String,
  sentAt: Date
}
```

Suggested indexes:

- `Project: { owner: 1, createdAt: -1 }`
- `WebhookEndpoint: { project: 1, active: 1 }`
- `TestSuite: { project: 1, updatedAt: -1 }`
- `TestRun: { project: 1, createdAt: -1 }`
- `TestCaseResult: { run: 1, createdAt: 1 }`
- `DeliveryAttempt: { caseResult: 1, attemptNumber: 1 }`

Optional retention: add a TTL index for raw delivery-attempt logs (for example 30 days) only after confirming the run-report retention behaviour. Do not TTL-delete records that a still-visible run report requires.

---

## 7. API design

Use consistent JSON responses and validate every request body, query, and path parameter.

### Authentication

```text
POST   /api/auth/register
POST   /api/auth/login
GET    /api/auth/me
```

### Projects

```text
GET    /api/projects
POST   /api/projects
GET    /api/projects/:projectId
PATCH  /api/projects/:projectId
DELETE /api/projects/:projectId
```

### Endpoints

```text
GET    /api/projects/:projectId/endpoints
POST   /api/projects/:projectId/endpoints
GET    /api/endpoints/:endpointId
PATCH  /api/endpoints/:endpointId
DELETE /api/endpoints/:endpointId
POST   /api/endpoints/:endpointId/test-connection
```

### Test suites and runs

```text
GET    /api/projects/:projectId/suites
POST   /api/projects/:projectId/suites
GET    /api/suites/:suiteId
PATCH  /api/suites/:suiteId
DELETE /api/suites/:suiteId
POST   /api/suites/:suiteId/runs
GET    /api/runs/:runId
GET    /api/runs/:runId/cases
GET    /api/cases/:caseId/attempts
POST   /api/cases/:caseId/retry
POST   /api/runs/:runId/cancel
```

### Dashboard and analytics

```text
GET    /api/analytics/overview?range=7d|30d
GET    /api/analytics/endpoints/:endpointId?range=7d|30d
GET    /api/health
```

### Error contract

Use a predictable shape:

```json
{
  "error": "Validation failed",
  "details": [
    { "path": "url", "message": "A valid HTTPS URL is required" }
  ]
}
```

Suggested status codes:

- `400` invalid input or malformed JSON.
- `401` missing/invalid authentication.
- `403` authenticated but not authorised for the resource.
- `404` resource not found (including resources outside the user's ownership scope).
- `409` duplicate or invalid state transition.
- `413` payload too large.
- `429` rate limit or test quota exceeded.
- `500` generic server error; log details internally, do not leak stack traces.

---

## 8. Core engineering logic

### 8.1 Safe target URL validation (critical)

HookBench sends outbound requests to user-supplied URLs, so it creates an SSRF risk. Treat this as a first-class security requirement.

MVP protections:

- Allow only `https:` by default; optionally allow `http:` only in local development behind an explicit environment flag.
- Reject URL credentials (`username:password@host`).
- Reject localhost, loopback, private, link-local, multicast, reserved, and cloud metadata destinations.
- Resolve DNS records and reject a hostname if any resolved address is non-public.
- Do not automatically follow redirects. If redirects are supported later, validate every redirect target again.
- Apply strict timeout, response-size, run-count, and concurrency limits.
- Require confirmation that the user owns or is authorised to test the destination.
- Rate-limit run creation per user and per endpoint.
- Store the host for diagnostics; redact query strings and sensitive headers from logs.

Important limitation: a DNS validation check followed by a normal fetch can still have DNS-rebinding/time-of-check-to-time-of-use concerns. For stronger protection, pin the validated address at connection time using an HTTP client/dispatcher with a custom DNS lookup, and enforce outbound network restrictions at deployment. Document any mitigation not implemented in the MVP.

Never include examples that target cloud metadata services, internal corporate networks, or third-party endpoints without permission. Use the bundled local mock receiver for demos.

### 8.2 Request construction

- Build the payload once and serialize it once per event.
- Reuse the same `eventId` for retries and duplicate-delivery cases.
- Generate a new `deliveryId` for each HTTP attempt.
- Add diagnostic headers: event ID, delivery ID, attempt number, and event type.
- Do not forward arbitrary browser cookies or the user's authentication token to the target.
- Restrict custom headers and reject hop-by-hop headers such as `Host`, `Content-Length`, and `Connection`.

### 8.3 Retry policy

- Retry network errors, timeouts, and configured retryable statuses (default 5xx and optionally 429).
- Do not retry ordinary 4xx responses by default.
- Enforce `maxAttempts` between 1 and 3 in the MVP.
- Enforce a maximum total scenario duration.
- Use bounded backoff and record every attempt.
- The retry engine must not block the Express request that creates the run; the API should return `202 Accepted` with the run ID.

### 8.4 Assertions

Implement a small assertion set first:

- HTTP status is within configured range.
- Response time is below configured maximum.
- A named response header equals an expected value.
- A basic JSON response path equals an expected value (optional if time permits).

Store expected and actual values for every assertion. Explain that HookBench evaluates observable responses, not the hidden internal state of the target application.

### 8.5 Duplicate and out-of-order semantics

- Duplicate delivery: send the same event ID and payload multiple times. Report how the receiver responded to each delivery. Do not claim the receiver is idempotent solely because it returned 2xx twice.
- Out-of-order delivery: send sequence-labelled events in a chosen order. Report response and assertion results. Do not claim the receiver processed them correctly unless the developer supplies an observable assertion endpoint or expected response contract.

### 8.6 Concurrency limits

For the assignment demo, keep limits intentionally small:

- Maximum 5 concurrent requests per run.
- Maximum 20 deliveries per scenario.
- Maximum 50 deliveries per run.
- One active run per endpoint (or queue subsequent runs).

Enforce the limits on the server, not only in React. These values are assignment defaults and may be lowered in development.

### 8.7 Worker execution

- `POST /api/suites/:suiteId/runs` validates ownership and configuration, stores a queued TestRun, and returns `202`.
- A worker polls for queued runs and atomically claims one using `findOneAndUpdate({ status: 'queued' }, { $set: { status: 'running', lockedAt: now } })`.
- Execute test cases with a bounded concurrency helper.
- Persist attempt records and case results as they complete.
- Calculate the run summary and mark the run `passed`, `failed`, or `inconclusive` when all cases finish.
- On shutdown, stop claiming new runs and allow current requests to finish within a bounded grace period.
- Add stale-running-run recovery only if time permits; otherwise document the single-process limitation.

---

## 9. Recommended stack and project structure

Use the required MERN stack and simple, maintainable modules.

- **Root:** npm workspaces (`server`, `client`) and `concurrently` for development.
- **Server:** Node.js 20/22, Express 5, Mongoose 9, Zod 4, `jsonwebtoken`, `bcryptjs`, `helmet`, `cors`, `express-rate-limit`, `morgan`, `dotenv`, `ipaddr.js` or an equivalent IP classification helper, and Node `crypto`.
- **Client:** React 18, Vite, React Router, Tailwind CSS or plain CSS, Recharts for charts (optional).
- **Tests:** `node:test` + Supertest, with a real local MongoDB or `mongodb-memory-server` fallback.
- **Local demo receiver:** Node's built-in `http` server with routes that return success, 401, 500, or delayed responses. Bind it only to localhost and do not expose it publicly.

Suggested structure:

```text
hookbench/
  package.json
  server/
    src/
      app.js
      server.js
      config/{env.js,db.js}
      models/{User.js,Project.js,WebhookEndpoint.js,TestSuite.js,TestRun.js,TestCaseResult.js,DeliveryAttempt.js}
      routes/{auth.routes.js,project.routes.js,endpoint.routes.js,suite.routes.js,run.routes.js,analytics.routes.js}
      controllers/
      services/{auth.service.js,endpoint.service.js,suite.service.js,run.service.js,delivery.service.js,signature.service.js,assertion.service.js,analytics.service.js}
      workers/{runWorker.js}
      middleware/{auth.js,validate.js,errors.js,rateLimits.js,ownership.js}
      utils/{safeUrl.js,redact.js,asyncLimit.js}
    scripts/{seed.js,mock-receiver.js}
    tests/{helpers.js,auth.test.js,endpoint.test.js,suite.test.js,run.test.js,delivery.test.js}
    .env.example
  client/
    src/
      main.jsx
      App.jsx
      api.js
      auth/
      components/
      pages/{Login.jsx,Register.jsx,Dashboard.jsx,Projects.jsx,Endpoints.jsx,EndpointDetail.jsx,SuiteBuilder.jsx,RunDetail.jsx}
      hooks/
      styles/
  docs/{screenshots/,code0/}
  .github/workflows/ci.yml
  README.md
```

---

## 10. Testing plan

Use Node's built-in test runner and Supertest for API tests. Use a local mock receiver for delivery tests so the suite does not depend on public internet services.

Minimum tests:

### Auth and ownership

- Registration hashes the password.
- Login works with correct credentials and rejects incorrect credentials.
- Protected routes reject missing/invalid JWT.
- User A cannot read, update, delete, or execute User B's project/endpoint/suite/run.

### Endpoint validation and security

- Reject non-HTTPS URLs in production mode.
- Reject URL credentials and malformed URLs.
- Reject localhost, loopback, private, link-local, and reserved IPs.
- Reject disallowed headers and excessive header/payload sizes.
- Endpoint test uses a bounded timeout.

### Suite validation

- Reject unknown scenario types.
- Reject invalid timeout, retry count, concurrency, and delivery count.
- Reject invalid expected status ranges.
- Reject oversized JSON payloads.

### Delivery engine

- A mock 200 response passes a status assertion.
- A mock 500 response fails a non-retry scenario.
- A retry scenario records all attempts and stops at the configured limit.
- A delayed mock receiver produces a timeout result.
- Valid HMAC signature matches the demo receiver's verification.
- Invalid and missing signatures produce the expected result.
- Duplicate deliveries reuse the same event ID and have separate delivery IDs.
- Out-of-order scenario sends the configured event order.
- A failed target request does not crash the worker.

### Runs and analytics

- A run is created as queued and claimed only once.
- A run finishes with the correct summary counts.
- Cancelling a queued run prevents execution.
- Analytics aggregation returns known counts for fixture data.
- Empty data is represented as no data / zero runs, not a misleading 100% pass rate.

### Error handling

- Malformed JSON returns 400 JSON.
- Unknown API route returns 404 JSON.
- Oversized payload returns 413.
- Rate-limited run creation returns 429.
- Production errors do not expose stack traces or secrets.

---

## 11. Known pitfalls and engineering notes

1. **Do not use a webhook inbox as the core product.** The central workflow is outbound test execution against a user's receiver.
2. **Do not claim true idempotency detection from HTTP status alone.** A duplicate-delivery test proves how the endpoint responded to repeated deliveries, not whether it duplicated a database side effect.
3. **Do not claim out-of-order correctness without an observable assertion.** Sequence metadata and response checks are evidence, not proof of internal business correctness.
4. **Do not make unlimited load testing possible.** Enforce low server-side limits and rate limits.
5. **Do not store raw secrets.** Encrypt endpoint signing secrets at rest and never return them to the client.
6. **Redact Authorization, Cookie, Set-Cookie, signature, and user-defined sensitive headers from logs.** Avoid storing query strings because they may contain tokens.
7. **Prevent SSRF.** URL validation, DNS checks, redirect restrictions, timeouts, and outbound network controls are essential.
8. **Do not follow redirects blindly.** A public target may redirect to an internal address.
9. **Limit response body reads.** A receiver could return a very large body; read only a bounded preview and record truncation.
10. **Keep API request paths fast.** Create a queued run and return 202; execute network requests in the worker.
11. **Protect against overlapping workers.** Atomically claim queued runs before executing them.
12. **Snapshot suite configuration.** A later edit should not mutate an already-created run's meaning.
13. **Use a local mock receiver for tests.** Do not make automated test cases call Stripe, GitHub, or random public URLs.
14. **Windows shell:** use PowerShell commands such as `Stop-Process`; `pkill` is not available by default.
15. **Test a production build and start command** before submission; require a strong JWT secret and encryption key in production.

---

## 12. 72-hour execution plan

The objective is a narrow, end-to-end working MVP, not every optional feature.

| Phase | Work | Completion condition |
|---|---|---|
| 0 – Setup | Git repo, npm workspaces, Vite client, Express server, Mongo connection, CI skeleton | Client loads and `/api/health` works |
| 1 – Foundation | Auth, projects, ownership middleware, Zod validation, central errors | Auth and ownership tests pass |
| 2 – Endpoint setup | Endpoint CRUD, URL safety checks, encrypted signing secret, local mock receiver | Endpoint can be saved and validated safely |
| 3 – Test suite | Suite CRUD, scenario schemas, payload builder | User can save a suite with valid and invalid-signature cases |
| 4 – Delivery engine | Run queue, worker, HMAC, timeout, retries, attempt recording, assertions | A run completes against the local mock receiver |
| 5 – UI and reports | Dashboard, endpoint list, suite builder, run detail, response inspector | Complete demo workflow is clickable |
| 6 – Tests and security | API tests, worker tests, redaction, limits, production build | Core tests pass; no secrets or unsafe target access |
| 7 – Submission | README, screenshots, Code0 evidence, public GitHub repo | Fresh clone setup works and repo is ready to share |

Suggested time allocation: setup 1–2 h; foundation 4–5 h; endpoints and suite builder 5–6 h; delivery engine 7–9 h; UI 7–9 h; tests/security/docs 5–7 h. Adjust honestly based on progress. If time runs short, omit analytics charts and advanced assertions before compromising the delivery engine or security.

Commit after meaningful milestones with conventional messages such as `feat:`, `fix:`, `test:`, `docs:`, and `chore:`. Never commit `.env`, JWT secrets, encryption keys, or real webhook secrets.

---

## 13. README structure

The public GitHub README should contain:

1. Project name, one-line description, and real problem statement.
2. Core features and clear user workflow.
3. Technology stack and why each tool was selected.
4. Architecture diagram: React → Express → MongoDB, plus worker → webhook receiver.
5. Project structure.
6. Setup prerequisites and installation commands.
7. Environment-variable reference using `.env.example` (no real secrets).
8. Run instructions for development and production.
9. Local mock receiver instructions and sample test workflow.
10. API reference and error response format.
11. Testing instructions and what the tests cover.
12. Screenshots or a short demo recording.
13. AI development experience – Code0 (genuine entries only).
14. Known limitations and future improvements.

Example setup/run section (adapt to the actual scripts):

```bash
npm install
# Copy server/.env.example to server/.env and fill local values
npm run dev
```

Do not claim a command, screenshot, CI badge, deployment, or passing test exists until it has been verified in the repository.

---

## 14. Code0 – mandatory genuine usage (15% of assessment)

The candidate must install and actually use the Frigga Code0 VS Code extension during development. The AI agent must not fabricate this section.

Suggested real activities:

1. Ask Code0 to review the proposed test-run worker lifecycle; compare its suggestion with the implemented atomic claim logic.
2. Ask Code0 to draft one scenario form or Express route; review validation, ownership, and error handling before accepting changes.
3. Give Code0 an actual failing test or stack trace from the project; record its diagnosis and the fix you independently verified.
4. Ask Code0 to help draft tests for HMAC signature handling or retry limits; run the tests and inspect edge cases.
5. Ask Code0 to review SSRF protections and log redaction; verify each accepted suggestion and document rejected suggestions.

For each real activity record:

- Task and date.
- Exact prompt or request made to Code0.
- What Code0 suggested or changed.
- What you independently checked (tests, documentation, manual run, security edge case).
- What you changed or rejected and why.
- Final outcome and related commit hash.
- Screenshot saved under `docs/code0/` (remove secrets and personal data).

README template – leave unfilled until actual use:

```md
## AI development experience – Code0

| # | Task | How Code0 helped | What I verified myself | Outcome / commit |
|---|---|---|---|---|
| 1 | TODO – genuine activity | TODO | TODO | TODO |
| 2 | TODO – genuine activity | TODO | TODO | TODO |
| 3 | TODO – genuine activity | TODO | TODO | TODO |

### What I corrected or rejected
TODO – describe real examples only.

Screenshots: `docs/code0/`
```

Do not fill these rows with invented activity. The assignment explicitly requires real usage.

---

## 15. Interview preparation

The candidate should be able to explain:

- What webhook delivery is and why retries and duplicate events happen.
- How HookBench differs from a webhook request inspector.
- The complete flow from React form to Express route, validation, service, MongoDB, worker, outbound HTTP request, and stored result.
- Why the API returns `202 Accepted` and executes tests asynchronously.
- How an atomic database claim prevents two workers from running the same queued run.
- How HMAC-SHA256 signatures are generated and why the exact raw request body matters.
- Why the same event ID is reused across retry attempts but the delivery ID changes.
- Why HTTP 2xx responses cannot prove that a business operation was performed exactly once.
- How timeout, retry, concurrency, response-size, and run-count limits work.
- The SSRF risk of sending requests to user-provided URLs and the implemented mitigations.
- How logs redact credentials and signatures.
- What would change for scale: separate worker process, durable queue, distributed rate limits, connection pinning, and stronger audit/retention controls.
- Exactly what Code0 helped with and what the candidate independently verified.

---

## 16. Submission checklist

- [ ] Public GitHub repository with clean commit history.
- [ ] No `.env`, JWT secret, encryption key, access token, or real webhook secret committed.
- [ ] Fresh clone → install → configure `.env` → start works as documented.
- [ ] Local mock receiver works and can demonstrate success, failure, timeout, and retry behaviour.
- [ ] Core auth, ownership, endpoint, signature, retry, and run tests pass.
- [ ] React frontend and production build complete successfully.
- [ ] README contains architecture, setup, usage, tests, screenshots, limitations, and API reference.
- [ ] Code0 section contains 3–5 genuine activities and screenshots; no fabricated claims.
- [ ] Known limitations are stated honestly.
- [ ] Reply to the original Frigga assignment email at `career@frigga.cloud` within the stated 72-hour deadline, with the repository link and a short project summary (plus demo link if available).

---

## 17. Explicit MVP cuts if time becomes tight

Keep these cuts deliberate and document them:

- Do not add Stripe/GitHub OAuth or real provider integrations.
- Do not add team invitations or complex multi-tenant roles.
- Do not build a generic webhook inbox.
- Do not add unlimited load testing.
- Do not add AI-generated debugging explanations unless the core test engine is already complete.
- Do not add a complex visual workflow editor.
- Do not claim real-world idempotency verification without an observable assertion supplied by the user.
- Do not weaken SSRF protections to make arbitrary URLs work.

**Definition of done:** A user can register, create a project, register an authorised webhook receiver, build a suite with at least valid-delivery, invalid-signature, duplicate-delivery, and retry scenarios, run it against the local mock receiver, inspect attempts and assertions, and see a saved report. Tests cover the critical backend behaviour, and the candidate can explain the implementation.
