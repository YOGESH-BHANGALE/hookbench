# Code0 activity 01: architecture review

| | |
|---|---|
| **Tool** | Frigga Code0 (CodeZero), VS Code |
| **Started** | 2026-12-19T22:11:20.173Z (UTC), from the session log |
| **Task** | Review the HookBench architecture and find risks before Phase 1 |
| **Project state** | Phase 0 only, commit `b20f861` |
| **Files changed by Code0** | None |

## Exact prompt

> Analyse my HookBench project and its complete assignment specification. Explain the architecture, database relationships, backend modules and webhook testing workflow. Identify any architectural risks. Do not modify files.

## Outcome

- Code0 reported 16 findings. Each was checked against the brief, the code and the installed packages.
- 12 were genuine and 4 needed clarification. Two claims inside them were rejected as false positives, and one suggested fix was rejected as not enough.
- Four findings covered gaps that the separate design review had missed: the connection test, serving the built client, settings in CI, and provider signatures.
- The full comparison, with reasons for each disagreement, is in [DESIGN_DECISIONS.md](../DESIGN_DECISIONS.md#codezero-comparison).

**How it was checked:** the findings were compared with the brief and the code, and tested with scripts. The project owner made the final decisions.

**My part:** I ran this review in Code0 and asked for every finding to be verified independently instead of accepted. Then I made the final decisions:

- A timeout counts as failed, because the receiver didn't answer in time. A failed DNS lookup is inconclusive, because it says nothing about the receiver.
- Only queued runs can be cancelled.
- Running a scenario again creates a new, linked run. The original report never changes.
- If the first attempt already succeeds, a retry scenario is inconclusive, because no retry was tested.
- Signature formats of single providers, such as Stripe, stay out of the first version.

The checks in this file were automated, with a separate AI coding assistant. I did not repeat them by hand.

## Screenshot

![Code0 reports its analysis of the architecture](screenshots/activity-01.png)

Taken from the original Code0 session in VS Code and cropped to the CodeZero panel.

## Original output

Everything below this line is Code0's output, copied unchanged from the session log.

---

# HookBench analysis

**Only Phase 0 (setup) of HookBench exists so far.** There is one commit, with an Express server exposing `/api/health`, a MongoDB connection, a React status page, CI and one test file. Models, auth, services, worker and UI folders contain only `.gitkeep`. Most of what follows therefore describes the design in `HOOKBENCH_ASSIGNMENT_AGENT_BRIEF.md`, not working code.

I changed no project files and did not run the test suite. I did run one in-memory check of the spec's schemas against your installed Mongoose.

## Architecture

```text
React + Vite ──JWT/REST──> Express API ──> MongoDB
                           routes → middleware → controllers → services
                                                  ▲
                           Run worker (same process) polls and claims queued runs
                                │ signed HTTP POSTs
                                ▼
                           Developer's receiver / local mock receiver
```

HookBench sends webhooks; it isn't an inbox. The API only queues a run and returns `202`. The worker does the slow network work, with MongoDB as the queue.

## Database relationships

```text
User 1─* Project 1─* WebhookEndpoint 1─* TestSuite (scenarios embedded)
                 1─* TestSuite 1─* TestRun 1─* TestCaseResult 1─* DeliveryAttempt
```

- **Ownership:** only `Project` stores the owner. Checking an attempt means walking case → run → project → owner.
- **Embedded or separate:** scenarios are edited with their suite, so they are embedded. Attempts grow per run, so they get their own collection.
- **Snapshots:** a run should keep the configuration it was created with, so later edits don't change its meaning.

## Backend modules

| Module | Responsibility | Status |
|---|---|---|
| `config` | Validated environment, database connection with retry | Built |
| Health route and controller | Returns 200, or 503 if the database is down | Built |
| `middleware` | Auth, ownership, Zod validation, rate limits, errors | Empty |
| `models` | The seven collections above | Empty |
| `services` | Auth, endpoints, suites, runs, delivery, signatures, assertions, analytics | Empty |
| `workers` | Claim and execute runs | Empty |
| `utils` | Safe URL checks, redaction, concurrency limit | Empty |

## Webhook testing workflow

1. The user registers an endpoint. Its URL is safety-checked and its secret encrypted with AES-256-GCM.
2. The user builds a suite from seven scenario types: valid, invalid signature, missing signature, duplicate, retry, timeout and out-of-order.
3. `POST /api/suites/:id/runs` checks ownership, stores a `queued` run and returns `202`.
4. The worker claims the run with one atomic `findOneAndUpdate`, so two workers can't take the same run.
5. For each event, it serializes the body once and signs those exact bytes with HMAC-SHA256.
6. Retries and duplicates reuse the event ID, but every HTTP attempt gets a new delivery ID.
7. It records status, latency and redacted previews, and classifies each attempt as response, timeout or network error.
8. Assertions mark each case passed, failed or inconclusive, and the run summary is saved.

A 2xx response shows how the receiver answered, not that it processed the event exactly once.

## Architectural risks

### Critical: settle before writing the models

1. **The `TestSuite` schema fails if copied literally** (spec lines 278–291). Mongoose reads `type: String` as "this is an array of strings", and saving a scenario threw a `CastError`. Use `type: { type: String }` in both `scenarios` and `assertions`.
2. **Payloads can change silently.** Mongoose removes empty objects by default: `{"id":"evt_1","data":{},...}` was saved without `data`. Set `minimize: false` or store the payload as a JSON string.
3. **The run snapshot is incomplete.** `TestRun` stores only `suiteVersion` and four endpoint fields, and old suite versions aren't kept. It also needs the scenarios, headers and expected status, plus a rule for secrets changed while a run is queued.
4. **SSRF rules conflict with the demo.** The spec blocks loopback addresses, but the definition of done needs a localhost mock receiver.
   - Add an explicit flag that defaults to off. Don't infer it from `NODE_ENV`, which defaults to `development` (`env.js:12`).
   - Check URLs at send time as well as on save. Pinning DNS needs the `undici` package, which isn't installed.
5. **Cross-project references.** A suite takes an endpoint ID from the client. Unless you check that the endpoint belongs to the same project, one user could send through another user's endpoint and secret.

### High: worker and results

6. **A crash can block an endpoint permanently.** An interrupted run stays `running`, and only one active run per endpoint is allowed. `node --watch` restarts on every save, so you will hit this in development. I'd make stale-run recovery required, not optional.
7. **Cancellation race.** The final status update must require `status: 'running'`, or it can overwrite `cancelled`.
8. **Pass/fail rules are ambiguous.**
   - `expectedStatuses` could mean "any of these" or "one per delivery".
   - It is unclear whether a retry case is judged on its last attempt.
   - A retry test passes without testing anything if the first response is 200. The mock receiver needs a "fail N times, then succeed" route.
9. **Missing fields.**
   - `TestRun` has no endpoint reference, which per-endpoint limits and analytics need.
   - `TestCaseResult` has no scenario ID, in-progress status or `createdAt`, though its index uses `createdAt`.
   - Out-of-order scenarios have one payload but need at least two events.
10. **`POST /cases/:id/retry` is undefined.** Create a new linked run, so old reports stay unchanged and limits still apply.
11. **`test-connection` bypasses the worker.** It should share the same URL checks, limits and rate limiting.

### Medium

12. **Sensitive data:** custom headers may hold tokens but are stored in plaintext, and the endpoint snapshot keeps the full URL, including its query string.
13. **Production serving:** nothing serves the built client. `/api` calls currently rely on Vite's proxy.
14. **CI:** `env.js` exits the process on missing variables. Once `app.js` imports it, tests will fail in CI unless test values are set.
15. **Real providers:** Stripe and GitHub receivers expect different signature headers, so even a "valid" delivery would be rejected. Make the header configurable or document the limit.
16. **Spec inconsistencies:** `inconclusive` is missing from the run statuses in §3.6, and three retry delays are suggested although three attempts use only two.

## Recommended next step

Settle risks 1–5, 8 and 9 in a short design note before Phase 1, because they shape the schemas. Phase 1 (auth, projects, ownership, validation and errors) can then follow the spec's order.

If you have Frigga's original assignment email, compare it with this brief. I could only check the brief.
