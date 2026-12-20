# HookBench

A webhook reliability testbench. It sends controlled webhook events to a receiver you own, including wrong signatures, duplicates, retries, timeouts and events in the wrong order, and reports how the receiver behaved.

![Report of a test run with five scenarios](docs/screenshots/run-report.png)

## The problem

Payment providers, shops and code hosts tell other systems about events by calling their webhook. In practice these calls arrive twice, late, in the wrong order, or with a signature that doesn't match. A receiver that was only tested with one correct request can charge a customer twice or accept a forged event.

These cases are hard to produce by hand. Tools that show incoming webhooks help to look at requests, but they don't test the receiver. HookBench does the opposite: it is the **sender**, and it produces the difficult cases on purpose.

## Features

- **Seven scenario types:** valid event, invalid signature, missing signature, duplicate delivery, retry and recovery, timeout, out of order.
- **Checks on each response:** status range, maximum response time, a header, or a value in the JSON answer.
- **Background runs:** a run is stored first and executed by a worker, so the browser doesn't have to wait.
- **Full reports:** every request with its headers, body, answer and timing. Secrets are removed before a report is stored.
- **Reports never change.** Running a scenario again creates a new, linked run.
- **Dashboard:** pass rate, response times and latest failures for 7 or 30 days.
- **Security:** encrypted credentials, protection against requests to internal addresses (SSRF), rate limits, and strict separation between users.

### How it is used

1. Create a project.
2. Add an endpoint: the URL of your receiver, its signing secret and optional headers. You confirm that you are allowed to test it.
3. Build a test suite from scenarios.
4. Run it and open the report.
5. Fix the receiver and run the failed scenario again.

| Endpoint | Suite builder | Retry report |
|---|---|---|
| ![Endpoint with a connection test](docs/screenshots/endpoint.png) | ![Suite builder with an open scenario](docs/screenshots/suite-builder.png) | ![Report with three attempts: 503, 503, 200](docs/screenshots/run-retry.png) |

| Dashboard | Failed run |
|---|---|
| ![Dashboard with pass rate and latest failures](docs/screenshots/dashboard.png) | ![Report of a receiver that answered too slowly](docs/screenshots/run-failed.png) |

## Architecture

```mermaid
flowchart TB
  UI["React app<br/>in the browser"]
  subgraph server["One Node.js process"]
    API["Express API<br/>login, validation, ownership"]
    W["Run worker<br/>looks for runs every second"]
    D["Delivery service<br/>address check, signature, timeout"]
  end
  DB[("MongoDB")]
  R["Webhook receiver<br/>owned by the user"]

  UI -->|"JSON over /api"| API
  API -->|"saves queued runs"| DB
  DB <-->|"claims runs, saves results"| W
  API -->|"connection test"| D
  W -->|"scenarios"| D
  D -->|"signed POST"| R
```

What happens when you press **Run suite**:

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant M as MongoDB
  participant W as Worker
  participant R as Receiver
  B->>A: POST /api/suites/:id/runs
  A->>M: Save the run with a copy of all settings
  A-->>B: 202 Accepted, status "queued"
  W->>M: Claim the oldest queued run (atomic update)
  loop Each scenario, at most 5 at the same time
    W->>R: Signed POST
    R-->>W: Status and body, or nothing
    W->>M: Save the attempt without secrets, then the result
  end
  W->>M: Close the run with its summary
  B->>A: Ask for the run until it is finished
```

- **Why 202 and a worker?** A run can take up to two minutes. The run is safe in the database before the answer is sent, so it isn't lost if the browser or the server stops.
- **Why can't two workers take the same run?** Claiming is one atomic update that only matches a run that is still `queued`. A unique index also allows only one running run per endpoint.
- **What if the server crashes?** Each claim has a time limit. After that, the run is closed as inconclusive. Nothing is sent again, because extra events would spoil the test.

The reasons behind each decision, with the evidence for them, are in [docs/DESIGN_DECISIONS.md](docs/DESIGN_DECISIONS.md).

### Technology

| Part | Used | Why |
|---|---|---|
| Frontend | React 18, React Router, Vite, plain CSS | Small bundle and a fast development server. No UI library is needed for a few screens |
| Backend | Node.js, Express 5 | Express 5 passes errors of async functions to the error handler by itself |
| Database | MongoDB with Mongoose | A suite with its scenarios is one document, and atomic updates are enough for a small job queue |
| Validation | Zod | One place for each rule. Unknown fields are refused |
| Outgoing requests | undici | Lets the server check the address at the moment of connecting, which a plain `fetch` doesn't |
| Login | JSON Web Tokens, bcrypt | No session store needed |
| Tests | Node's test runner, supertest, mongodb-memory-server | No extra test framework, and a real temporary MongoDB |

### Project structure

```text
client/
  src/pages/          One file per screen
  src/components/     Scenario form, attempt inspector, chart, shared parts
  src/scenarioDraft.js  Logic of the suite builder, without React
server/
  src/routes/         Addresses, login and limits
  src/validation/     Zod schemas
  src/controllers/    Turn requests into service calls
  src/services/       Rules of the application, delivery, encryption, run logic
  src/workers/        Background worker
  src/models/         Mongoose models and indexes
  src/utils/          Address check, redaction, response format
  scripts/            Mock receiver for demos
  tests/              Server tests
docs/                 API reference, decisions, QA report, Code0 evidence
```

## Setup

You need:

- Node.js 22.12 or newer
- MongoDB, either installed locally or as a free MongoDB Atlas cluster

```bash
git clone https://github.com/YOGESH-BHANGALE/hookbench.git
cd hookbench
npm install
cp server/.env.example server/.env     # PowerShell: Copy-Item server/.env.example server/.env
```

Create two keys and put them into `server/.env`:

```bash
node -e "console.log('JWT_SECRET=' + require('crypto').randomBytes(48).toString('base64url'))"
node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
```

To use the mock receiver, also set `DEV_ALLOWED_TARGET_ORIGIN=http://127.0.0.1:4000`. If your MongoDB isn't on this computer, change `MONGODB_URI`.

### Environment variables

All are read from `server/.env`. The server checks them when it starts and names what is wrong.

| Name | Required | Meaning |
|---|---|---|
| `MONGODB_URI` | Yes | Address of the database |
| `JWT_SECRET` | Yes | Signs login tokens. At least 32 characters |
| `ENCRYPTION_KEY` | Yes | Encrypts URLs, secrets and header values. Exactly 64 hexadecimal characters |
| `NODE_ENV` | No | `development` (default), `test` or `production` |
| `PORT` | No | Port of the API, 5000 by default |
| `HOST` | No | Address to listen on. `127.0.0.1` by default, so only this computer can connect |
| `DEV_ALLOWED_TARGET_ORIGIN` | No | The one local address that may receive webhooks during development. Refused in production |
| `BLOCKED_TARGET_RANGES` | No | More addresses that must never receive webhooks |
| `TRUSTED_PROXIES` | No | Number of reverse proxies in front of the server, 0 by default |

If `ENCRYPTION_KEY` changes, saved URLs and credentials can't be read any more and must be entered again.

### Run

Development, with two terminals:

```bash
npm run dev     # API on port 5000 and the app on http://localhost:5173
npm run mock    # mock receiver on http://127.0.0.1:4000
```

Production. The server delivers the API and the built app from one address:

```bash
npm run build
# In server/.env: NODE_ENV=production and an empty DEV_ALLOWED_TARGET_ORIGIN
npm start       # http://127.0.0.1:5000
```

A public installation needs HTTPS, usually through a reverse proxy, plus `HOST` and `TRUSTED_PROXIES`. In production only `https://` receivers on public addresses are accepted.

## Try it with the mock receiver

`npm run mock` starts a receiver with a known secret, `local-demo-secret`. Create an endpoint for each row, add the scenarios to a suite, and run it. These results were observed with this version:

| Endpoint URL | Scenario | Result |
|---|---|---|
| `http://127.0.0.1:4000/webhook`, with the secret | Valid event | Passed, 200 |
| | Invalid signature, missing signature | Passed, because the receiver refuses them with 401 |
| | Duplicate delivery, 2 deliveries | Passed. The second answer contains `"duplicate": true` |
| | Out of order | Passed |
| `http://127.0.0.1:4000/flaky?failures=2` | Retry and recovery, 3 attempts | Passed: 503, 503, 200 |
| `http://127.0.0.1:4000/slow?ms=3000` | Timeout of 1000 ms, expecting a timeout | Passed |
| | Valid event with a timeout of 1000 ms | Failed: the receiver did not answer in time |
| `http://127.0.0.1:4000/error` | Valid event | Failed: 500 |
| | Retry and recovery | Failed after 3 attempts |

A scenario can also be **inconclusive**. Then the run says nothing about the receiver, for example because it couldn't be reached, or because a retry scenario succeeded at the first attempt.

### Signature scheme

Each request with a secret carries this header:

```text
X-HookBench-Signature: sha256=<hex digest>
```

The digest is HMAC-SHA256 over the exact bytes of the request body. A receiver must check it against the raw body, before parsing the JSON. The header name can be changed for each endpoint.

Other headers: `X-HookBench-Event-Id` (the same for duplicates and retries of one event), `X-HookBench-Delivery-Id` (new for every request), `X-HookBench-Event-Type`, `X-HookBench-Attempt` and `X-HookBench-Sequence` (only for events out of order).

Providers sign in different ways. HookBench doesn't copy them, and Stripe's scheme with a timestamp isn't supported.

## API

All addresses start with `/api`. The complete reference with examples is in [docs/API.md](docs/API.md).

| Area | Routes |
|---|---|
| Health | `GET /health` |
| Account | `POST /auth/register`, `POST /auth/login`, `GET` and `PATCH /auth/me` |
| Projects | `/projects`, `/projects/:projectId` |
| Endpoints | `/projects/:projectId/endpoints`, `/endpoints/:endpointId`, `POST /endpoints/:endpointId/test-connection` |
| Suites | `/projects/:projectId/suites`, `/suites/:suiteId` |
| Runs | `POST /suites/:suiteId/runs`, `GET /projects/:projectId/runs`, `GET /runs/:runId`, `GET /runs/:runId/cases`, `POST /runs/:runId/cancel`, `GET /cases/:caseId/attempts`, `POST /cases/:caseId/retry` |
| Analytics | `GET /analytics/overview`, `GET /analytics/endpoints/:endpointId` |

Errors always have the same form. `details` names the wrong fields, and some errors have a `code`:

```json
{
  "error": "Validation failed",
  "details": [
    {
      "path": "scenarios.0.duplicateCount",
      "message": "Enter a whole number from 2 to 20"
    }
  ]
}
```

## Tests

```bash
npm test
```

There are 217 server tests and 12 client tests. They need no settings and no installed MongoDB, because they start a temporary one. The first run downloads it.

| Area | What is tested |
|---|---|
| Accounts and ownership | Forged and expired tokens, password storage, access to another user's data on the routes |
| Endpoints | Encryption, blocked addresses, DNS answers that change, URL changes |
| Suites | Every rule of every scenario type, conflicting edits |
| Runs | Signatures checked by separate code, duplicates, order, retries, timeouts, size limits |
| Worker | Two workers at once, crashes, lost connections, time limits |
| Secrets | Receivers that send secrets back in many encodings. None may appear in a report or a log |
| Suite builder | Draft logic and the place of error messages |

React components have no automated tests in the repository. They were checked with browser scripts and by the results in [docs/QA_REPORT.md](docs/QA_REPORT.md). GitHub Actions runs the tests and the build on every push to `main`.

## Security

- URLs, signing secrets and header values are encrypted with AES-256-GCM. The API never returns them.
- Before each request, the address of the receiver is checked while connecting. Private, loopback, link-local and cloud metadata addresses are refused, also if a DNS answer changes between check and connection. Redirects aren't followed.
- Limits: 10 runs per minute for each user, 20 for each receiver host, 5 connection tests, 20 logins in 15 minutes per address, 50 requests per run, and 32 KB read of each answer.
- Secrets, signatures and header values are replaced before anything is stored or logged.

## AI development experience – Code0

Frigga Code0 was used for five activities. Each file contains the exact prompt, Code0's unchanged answer, and what was accepted or not.

| # | Task | What Code0 did | How it was checked | Result |
|---|---|---|---|---|
| 1 | [Architecture review](docs/code0/activity-01-architecture-review.md) | Reported 16 findings | Compared with the brief, the code and the packages. 12 were genuine, 4 needed clarification | Design changed, `7bd2811` |
| 2 | [Security design review](docs/code0/activity-02-security-design-review.md) | Reported 12 findings and 11 more points | Claims tested with scripts | Design changed, `0a1a616` |
| 3 | [Security review of the endpoint code](docs/code0/activity-03-endpoint-security-review.md) | Reported 8 findings and 6 missing tests | 7 reproduced as bugs, 1 was a known limitation | 7 bugs fixed, 6 test gaps closed, `4720a53` |
| 4 | [Scenario form](docs/code0/activity-04-component-development.md) | Built the React component `ScenarioEditor.jsx` | Review, tests and browser scripts | 3 problems corrected afterwards, `1b3b67d` |
| 5 | [Debugging an error message](docs/code0/activity-05-debugging.md) | Found the cause, wrote a failing test, fixed it | Test repeated on the old code, 374 inputs compared, browser script | Accepted unchanged, `e981bbd` |

**Rejected or corrected:** one suggested fix for lost empty objects was not enough, counting rate limits by IP address would have punished strangers who share an address, and the scenario form lost typed values while a number was being changed. The reasons are in the files above.

The rest of the code was written with a separate AI coding assistant.

All screenshots are in [docs/code0/screenshots](docs/code0/screenshots/).

![Code0 reports its findings in the endpoint code](docs/code0/screenshots/activity-03.png)

**My part:** I ran the five activities and made the final decisions. Three examples:

- **What a result means:** a timeout is a failure of the receiver, but a failed DNS lookup is inconclusive. A retry scenario that never needed a retry is inconclusive too.
- **Reports can be trusted:** running a scenario again creates a new, linked run and never changes the old report.
- **Cases for the scenario form:** I approved Code0's plan only together with four more cases, such as an empty number of deliveries.

**What I verified myself:** I used the scenario form from activity 4 in the running application. I set a duplicate scenario to 2 deliveries, added a valid event, saved the suite and ran it against the mock receiver. Both scenarios passed, with 2 requests and 1 request ([screenshot](docs/code0/screenshots/owner-check.png)).

The checks in the table were automated. Each activity file describes my part, and the [activity log](docs/code0/ACTIVITY_LOG.md) has the details.

## Known limitations

- The worker runs inside the API process and executes one run at a time. A run that has started can't be cancelled.
- Rate limits are kept in memory. They reset on restart and don't work across several servers.
- Signing out removes the token from the browser only. A copied token works for up to one day.
- A passed duplicate scenario shows that the receiver answered as expected, not that it processed the event only once. Use a check on the answer if your receiver reports duplicates.
- Payloads are stored as written. Values shorter than 6 characters aren't hidden in reports.
- There is no way to replace the encryption key without entering all secrets again.
- Tested with a local MongoDB, in Microsoft Edge and Google Chrome. MongoDB Atlas and other browsers were not tested.

**Possible next steps:** a separate worker process, shared rate limits, signature schemes of well-known providers, scheduled runs, component tests.
