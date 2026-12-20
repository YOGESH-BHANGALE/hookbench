# HookBench API

All addresses start with `/api`. Requests and answers are JSON. The examples were taken from a running server and shortened.

- [Basics](#basics)
- [Errors](#errors)
- [Account](#account)
- [Projects](#projects)
- [Endpoints](#endpoints)
- [Test suites](#test-suites)
- [Test runs](#test-runs)
- [Analytics](#analytics)
- [Limits](#limits)

## Basics

**Login.** Every route except `GET /health`, `POST /auth/register` and `POST /auth/login` needs this header. Tokens are valid for one day.

```text
Authorization: Bearer <token>
```

**Ownership.** Data belongs to the user who owns the project. Another user's data answers 404, as if it didn't exist.

**Unknown fields** are refused with 400.

**Versions.** Endpoints and suites have a `version`. A change must send the version it is based on. If someone else was faster, the answer is 409 with the code `version_conflict`.

**Hidden values** are shown as `••••••`. That text is never accepted as input.

## Errors

```json
{
  "error": "Validation failed",
  "details": [{ "path": "url", "message": "The URL must start with https://" }]
}
```

`error` is always present. `details` lists fields, and `code` is present only for the errors marked below.

| Status | Meaning |
|---|---|
| 400 | Invalid input or malformed JSON |
| 401 | Not logged in, or wrong email or password |
| 404 | Not found, or it belongs to another user |
| 409 | Not possible in the current state. Codes: `version_conflict`, `credentials_required`, `credentials_unreadable` |
| 413 | The request body is too large |
| 429 | Too many requests. The `Retry-After` header names the seconds to wait |
| 500 | Unexpected error. The answer contains no details |
| 503 | The database is not available |

## Health

`GET /health` → 200, or 503 while the database is not available.

```json
{ "status": "ok", "database": "connected", "uptimeSeconds": 15 }
```

## Account

| Route | Body | Answer |
|---|---|---|
| `POST /auth/register` | `name`, `email`, `password` (at least 8 characters, at most 72 bytes) | 201, `{ user, token }` |
| `POST /auth/login` | `email`, `password` | 200, `{ user, token }` |
| `GET /auth/me` | - | 200, `{ user }` |
| `PATCH /auth/me` | `name` | 200, `{ user }` |

```json
{
  "user": {
    "id": "6b27b279b0e60426750dcdf5",
    "name": "Demo User",
    "email": "demo@example.com",
    "createdAt": "2026-12-20T10:48:25.686Z"
  },
  "token": "<token>"
}
```

## Projects

| Route | Body | Answer |
|---|---|---|
| `GET /projects` | - | 200, `{ projects }` |
| `POST /projects` | `name`, optional `description` | 201, `{ project }` |
| `GET /projects/:projectId` | - | 200, `{ project }` |
| `PATCH /projects/:projectId` | `name`, `description`, at least one | 200, `{ project }` |
| `DELETE /projects/:projectId` | - | 204. Deletes everything in the project. 409 while a run is running |

## Endpoints

| Route | Answer |
|---|---|
| `GET /projects/:projectId/endpoints` | 200, `{ endpoints }` |
| `POST /projects/:projectId/endpoints` | 201, `{ endpoint }` |
| `GET /endpoints/:endpointId` | 200, `{ endpoint }` |
| `PATCH /endpoints/:endpointId` | 200, `{ endpoint }` |
| `DELETE /endpoints/:endpointId` | 204. 409 if a suite uses it or a run is unfinished |
| `POST /endpoints/:endpointId/test-connection` | 200, `{ result }` |

Fields when creating one:

| Field | Required | Rule |
|---|---|---|
| `name` | Yes | 1 to 100 characters |
| `url` | Yes | `https://` on a public address, at most 2048 characters, without user name and `#` part |
| `authorisationConfirmed` | Yes | Must be `true` |
| `signingSecret` | No | 8 to 256 characters, or `null` |
| `headers` | No | At most 10 of `{ name, value }`. Names that HookBench sets itself are refused |
| `signatureHeader` | No | `X-HookBench-Signature` by default |
| `timeoutMs` | No | 1000 to 10000, default 5000 |
| `expectedStatus` | No | `{ min, max }`, default 200 to 299 |
| `active` | No | Default `true` |

```json
{
  "endpoint": {
    "id": "6b27b279b0e60426750dcdf7",
    "projectId": "6b27b279b0e60426750dcdf6",
    "name": "Order receiver",
    "url": "http://127.0.0.1:4000/••••••",
    "method": "POST",
    "headers": [{ "name": "X-Api-Key", "value": "••••••" }],
    "hasSecret": true,
    "signatureHeader": "X-HookBench-Signature",
    "credentialsRequired": false,
    "timeoutMs": 5000,
    "expectedStatus": { "min": 200, "max": 299 },
    "active": true,
    "authorisationConfirmedAt": "2026-12-20T10:48:25.749Z",
    "version": 1,
    "createdAt": "2026-12-20T10:48:25.758Z",
    "updatedAt": "2026-12-20T10:48:25.758Z"
  }
}
```

**Changing one.** Send `version` and the fields to change. In `headers`, an entry without a `value` keeps the stored one. A new `url` needs `authorisationConfirmed: true` again and removes the stored secret and header values, so they can't reach the wrong server. If the endpoint had credentials, it can't be used (`credentialsRequired`) until one change contains both `signingSecret` and `headers`. If none are needed, send `null` and `[]`.

**Connection test.** Sends one signed `hookbench.ping` event and stores nothing.

```json
{ "result": { "outcome": "response", "status": 200, "latencyMs": 58 } }
```

`outcome` is `response`, `timeout` or `network_error`. The last two have an `errorCode` instead of a status.

## Test suites

| Route | Answer |
|---|---|
| `GET /projects/:projectId/suites` | 200, `{ suites }` without scenarios, but with `scenarioCount` and `enabledCount` |
| `POST /projects/:projectId/suites` | 201, `{ suite }` |
| `GET /suites/:suiteId` | 200, `{ suite }` |
| `PATCH /suites/:suiteId` | 200, `{ suite }` |
| `DELETE /suites/:suiteId` | 204. 409 while it has an unfinished run. Old reports are kept |

```json
{
  "name": "Order events",
  "endpointId": "6b27b279b0e60426750dcdf7",
  "scenarios": [
    {
      "name": "Paid order",
      "type": "valid",
      "events": [{ "eventType": "order.paid", "payloadJson": "{\"id\":\"evt_1001\"}" }],
      "assertions": [{ "type": "json_path_equals", "path": "received", "expected": "true" }]
    }
  ]
}
```

A suite has at most 20 scenarios. When changing one, send `version` and the complete new list of scenarios. A scenario that keeps its `id` stays the same one, and one that is left out is removed.

**Fields of every scenario**

| Field | Rule |
|---|---|
| `name`, `type` | Required |
| `enabled` | Default `true`. Disabled scenarios are skipped |
| `timeoutMs` | 1000 to 10000. Without it, the endpoint's timeout is used |
| `events` | One event. Two to five for `out_of_order`. `payloadJson` is text with a JSON object or array, at most 32 KB, and is sent exactly as written |
| `expectedStatuses` | List of `{ min, max }`. Empty means the endpoint's range. One range applies to all deliveries, or there is one for each |
| `assertions` | At most 10 checks, see below |

**Types and their own fields**

| Type | Own fields |
|---|---|
| `valid` | - |
| `invalid_signature`, `missing_signature` | One expected range, 400 to 401 by default. The endpoint needs a secret |
| `duplicate` | `duplicateCount`, 2 to 20 deliveries in total, default 2 |
| `retry` | `maxAttempts`, 2 or 3 (default). `retryDelaysMs`, 0 to 5000 each, one fewer than the attempts |
| `timeout` | `expectedOutcome`, required: `timeout` or `response` |
| `out_of_order` | `sequenceOrder`, the positions of the events in sending order, for example `[2, 1]` |

**Checks.** `expected` is always text.

| Type | `path` | `expected` |
|---|---|---|
| `max_latency` | - | Milliseconds, `"1"` to `"10000"` |
| `header_equals` | Name of the header, except `Set-Cookie` | Exact value |
| `json_path_equals` | For example `data.items[0].id` | A JSON value, such as `"\"paid\""`, `"10"` or `"true"` |

## Test runs

| Route | Answer |
|---|---|
| `POST /suites/:suiteId/runs` | 202, `{ run }` with the status `queued` |
| `POST /cases/:caseId/retry` | 202, `{ run }`. A new run of this one scenario with the current settings, linked by `retryOf` |
| `GET /projects/:projectId/runs` | 200, `{ runs, total, page, pageCount }`, newest first, 20 per page. Query: `page`, `endpointId`, `suiteId` |
| `GET /runs/:runId` | 200, `{ run }` |
| `GET /runs/:runId/cases` | 200, `{ cases }`, one for each scenario that has finished |
| `POST /runs/:runId/cancel` | 200, `{ run }`. Only while it is `queued`, otherwise 409 |
| `GET /cases/:caseId/attempts` | 200, `{ attempts }` |

**Status of a run:** `queued`, `running`, then `passed`, `failed`, `inconclusive` or `cancelled`. One failed scenario makes the run `failed`. Without a failure, one inconclusive scenario makes it `inconclusive`.

```json
{
  "run": {
    "id": "6b27b27ab0e60426750dce17",
    "suiteName": "Order events",
    "suiteVersion": 1,
    "endpoint": { "name": "Order receiver", "url": "http://127.0.0.1:4000/••••••" },
    "status": "passed",
    "summary": { "total": 5, "passed": 5, "failed": 0, "inconclusive": 0 },
    "createdAt": "2026-12-20T10:48:26.025Z",
    "startedAt": "2026-12-20T10:48:26.582Z",
    "completedAt": "2026-12-20T10:48:26.673Z",
    "scenarios": [{ "name": "Paid order", "caseId": "6b27b27ab0e60426750dce12" }]
  }
}
```

**A case** is the result of one scenario:

```json
{
  "id": "6b27b27ab0e60426750dce12",
  "name": "Paid order",
  "type": "valid",
  "status": "passed",
  "checks": [
    { "name": "Status", "passed": true, "expected": "200-299", "actual": "200" },
    { "name": "JSON received", "passed": true, "expected": "true", "actual": "true" },
    { "name": "Latency", "passed": true, "expected": "at most 1000 ms", "actual": "20 ms" }
  ],
  "attemptCount": 1,
  "durationMs": 48
}
```

Cases that didn't pass have a `reason`. A run that was cancelled or stopped has a `failureReason`: `cancelled_by_user`, `endpoint_inactive`, `project_deleted`, `worker_lost` or `credentials_unreadable`.

| Status | Reasons |
|---|---|
| `failed` | `unexpected_response`, `timeout`, `response_received`, `retries_exhausted` |
| `inconclusive` | `retry_not_exercised`, `not_connected`, `response_too_large`, `destination_unavailable`, `connection_refused`, `connection_closed`, `host_unreachable`, `tls_error`, `network_error`, `run_time_limit`, `worker_lost`, `credentials_unreadable`, `internal_error` |

**An attempt** is one request. `deliveryIndex` counts duplicates and ordered events, and `attemptNumber` counts retries. `outcome` is `response`, `timeout`, `network_error` or `aborted` (the run reached its time limit). Without an answer, `response` is `null` and `errorCode` names the cause.

```json
{
  "deliveryIndex": 0,
  "attemptNumber": 1,
  "eventId": "972a1730-046c-4f64-8481-445eca012f5e",
  "deliveryId": "a4639ce0-60fe-4f2b-bbc5-35ecb6962a41",
  "eventType": "order.paid",
  "outcome": "response",
  "latencyMs": 20,
  "sentAt": "2026-12-20T10:48:26.597Z",
  "request": {
    "method": "POST",
    "host": "127.0.0.1:4000",
    "headers": [{ "name": "X-HookBench-Signature", "value": "••••••" }],
    "body": "{\"id\":\"evt_1001\"}"
  },
  "response": {
    "status": 200,
    "headers": [{ "name": "content-type", "value": "application/json" }],
    "body": "{\"received\":true,\"duplicate\":false}",
    "truncated": false
  }
}
```

Only these headers of the answer are stored: `Content-Type`, `Content-Length`, `Date`, `Retry-After` and the origin of `Location`. Stored bodies are cut at 8 KB.

A retry scenario tries again after a timeout, a network error, status 429, or status 500 and above. It doesn't try again if the address can't be found or may not be used.

## Analytics

| Route | Answer |
|---|---|
| `GET /analytics/overview?range=7d` | All projects of the user |
| `GET /analytics/endpoints/:endpointId?range=30d` | One endpoint |

`range` is `7d` (default) or `30d`, in whole UTC days including today.

```json
{
  "range": "7d",
  "projectCount": 1,
  "endpointCount": 4,
  "runs": { "total": 4, "queued": 0, "running": 0, "passed": 2, "failed": 2, "inconclusive": 0, "cancelled": 0 },
  "cases": { "passed": 7, "failed": 3, "inconclusive": 0 },
  "passRate": 0.7,
  "latency": { "responses": 14, "averageMs": 12, "slowestMs": 30 },
  "byDay": [{ "date": "2026-12-20", "runs": 4, "passed": 7, "failed": 3, "inconclusive": 0, "passRate": 0.7 }],
  "recentFailures": [{ "scenarioName": "Valid event", "reason": "unexpected_response", "endpointName": "Broken receiver" }]
}
```

`passRate` leaves out inconclusive cases. It is `null` if there is nothing to count. `projectCount` and `endpointCount` are only in the overview.

## Limits

| What | Limit |
|---|---|
| Register and login together | 20 in 15 minutes per IP address |
| New runs and re-runs | 10 per minute per user and per endpoint, 20 per minute per receiver host |
| Queued runs | 5 per user |
| Connection tests | 5 per minute per user, 10 per minute per receiver host, 2 at the same time per user |
| Creating an endpoint or changing its URL | 20 per minute per user |
| Projects per user, endpoints and suites per project | 50 each |
| Requests in one run | 50 |
| Longest possible time of one scenario | 60 seconds, checked when saving |
| Longest time of one run | 120 seconds |
| Payloads of one suite together | 256 KB |
| Request body | 100 KB, 1 MB for suites |
| Read from each answer of a receiver | 32 KB |
