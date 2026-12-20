# HookBench design decisions

**Status:** revision 5, **approved** by the owner for Phases 2 to 7. Phase 1 was built from revision 4 (commit `ee5e88d`). Revision 5 adds the endpoint security review: sections 25 to 29 are new, and sections 3, 4, 5, 7, 8, 13, 14, 17, 22 and 23 changed. Progress is tracked in [PROGRESS.md](PROGRESS.md). Phase 6 added what its tests showed to sections 11, 18 and 26.
**Date:** 2026-12-20
**Reviewed against:** `HOOKBENCH_ASSIGNMENT_AGENT_BRIEF.md` (cited as "brief L123") and the Phase 0 code at commit `b20f861`.

## How to read this

Each decision has the same five parts: verified issue, evidence, final decision, reason, and required tests. Each is also labelled:

- **Genuine:** the brief's schema or rule fails, or loses data, as written.
- **Needs clarification:** the brief is ambiguous or contradicts itself. Section 23 records how each question was settled.

"Tested" means the behaviour was reproduced with temporary scripts, kept outside this repository, on Mongoose 9.13.6 and MongoDB 8.3.16 (standalone, through `mongodb-memory-server`). The delivery prototype ran on Node 20.20.2, 22.12.0, 22.24.0 and 25.9.0. The required tests will prove the same behaviour inside the repository.

## CodeZero comparison

The owner ran a Frigga CodeZero architecture review and supplied its output after revision 3 of this document was written. Each finding was then checked against the brief, the code and the installed packages. The numbers are CodeZero's own. Its unedited output is in [code0/activity-01-architecture-review.md](code0/activity-01-architecture-review.md).

**Result:** of 16 findings, 12 are genuine and 4 need clarification. None is wrong as a whole, but two claims inside them are false positives (4b and 9b), and one suggested fix is not enough (2). Findings 11, 13, 14 and 15 led to new sections, because the independent review had missed them or left them undefined.

| # | CodeZero finding | Verdict | Independent check | Section |
|---|---|---|---|---|
| 1 | `type: String` breaks the suite schema | Genuine | Same failure reproduced | 1 |
| 2 | Payloads lose empty objects | Genuine, but one suggested fix is rejected | Same loss reproduced. `minimize: false` is not enough; see below | 2 |
| 3 | The run snapshot is incomplete | Genuine | Confirmed at L308 and L319. The rule it asks for on changed secrets is defined | 3, 7 |
| 4a | SSRF rules conflict with the localhost demo; use an explicit flag, not `NODE_ENV`; check at send time too | Needs clarification | Contradiction confirmed, and `env.js:12` does default to `development`. Solved with one exact allowed origin | 4, 5 |
| 4b | "Pinning DNS needs the `undici` package" | **False positive** | Node's built-in `https.request` also pinned the address and refused a blocked one; see below | 4 |
| 5 | A suite could use another user's endpoint and secret | Genuine | Nothing in the brief links a suite's endpoint to its project | 6 |
| 6 | A crash can block an endpoint permanently | Genuine | Reproduced once the one-run-per-endpoint rule is enforced | 11 |
| 7 | A final status update can overwrite `cancelled` | Genuine | An unguarded update did overwrite a closed run. Only queued runs can be cancelled, and every final update is guarded | 10, 11, 16 |
| 8 | Pass and fail rules are ambiguous | Needs clarification | All three ambiguities confirmed and settled | 13 |
| 9a | Missing endpoint reference, scenario ID, `createdAt` and multiple events | Genuine | Confirmed in the brief's schemas | 2, 8 |
| 9b | `TestCaseResult` needs an in-progress status | **False positive** for this design | Progress can be shown without it; see below | 8 |
| 10 | `POST /cases/:id/retry` is undefined | Needs clarification | Same conclusion: create a new linked run | 15 |
| 11 | `test-connection` bypasses the worker's protections | Genuine | Only mentioned in passing before. Now defined | 17 (new) |
| 12 | Header tokens in plain text; full URL in the snapshot | Genuine | Confirmed at L261 and L308 | 3, 7 |
| 13 | Nothing serves the built client | Genuine, missed by the independent review | Confirmed: no static files or CORS setup in `server/src` | 18 (new) |
| 14 | CI will fail once `app.js` imports `env.js` | Genuine as a future risk, missed by the independent review | Not failing today, because only `server.js` imports it. A test importing it without variables did fail | 19 (new) |
| 15 | Stripe and GitHub receivers expect other signature headers | Needs clarification, missed by the independent review | A limit of the product, not a bug. The owner chose a configurable header name without provider adapters. That does not make Stripe receivers work | 20 (new) |
| 16 | Run status and retry delay inconsistencies | Genuine | Confirmed at L133, L309 and L115 | 13 |

**Where this review disagrees**

- **Finding 2, `minimize: false`.** It keeps empty objects, but the payload is still an object. Tested: numeric keys were still reordered, large numbers rounded, `10.00` became `10`, and `__proto__` was dropped. The HMAC must cover the exact text the user entered, so only CodeZero's other option, a JSON string, is accepted.
- **Finding 4b, `undici` is required.** It isn't. It remains the choice because it keeps the `fetch` style the brief asks for (L109), and the owner approved it. The built-in module is a fallback if the dependency ever becomes a problem.
- **Finding 9b, in-progress status.** Case results are inserted once, when a case ends, and never updated (section 16). An in-progress status would need later updates, which weakens that rule. The run already lists its scenarios, so one without a result yet is shown as waiting or running.

**Also in CodeZero's output.** Its description of the architecture, relationships and workflow matches the brief, and it reaches the same ownership model as section 6. It recommends settling findings 1-5, 8 and 9 before Phase 1; all are settled here. It also suggests comparing the brief with Frigga's original assignment email. Only the owner can do that, and it is worth doing before Phase 1.

**Found only by the independent review:** a busy endpoint blocking the whole queue (10), redundant and missing indexes (9), gaps in IP range checks (4), `select: false` leaking from create responses (7), writes allowed before unique indexes exist (12), counting retries towards limits (14), project deletion racing the worker (15), and the weakness of `immutable` (16).

## Are the critical issues resolved?

"Resolved" means the design has one definite answer. The code and its tests don't exist yet.

| Area | Sections | Design status | Prototype result |
|---|---|---|---|
| Schema | 1, 2, 8, 9 | Resolved | Corrected schemas save, reload and build their indexes |
| Payload and signature | 2 | Resolved | Same bytes and a valid HMAC on every attempt |
| Run snapshot and immutable reports | 3, 16 | Resolved | Later suite edits don't affect the run; a second finish is refused |
| Ownership | 6 | Resolved | Another user can't read, update or delete |
| SSRF | 4, 5 | Resolved, with the trade-offs listed in section 4 | DNS rebinding blocked before any request was sent |
| Encryption | 7 | Resolved | Values moved to another endpoint, field, header or origin can't be decrypted |
| Endpoint updates | 25 | Resolved | The credential race was reproduced, and the version check stopped it |
| Redaction | 26 | Resolved | Caught every listed encoding. A first version could be frozen by hostile text and was replaced |
| Rate limits | 27 | Resolved | Not prototyped |
| Worker | 10, 11, 12 | Resolved | Claiming, expired leases and late finishes behave as designed. Startup order and shutdown not prototyped |
| Retry and timeout results | 13 | Resolved | Failure then recovery passes; no failure is inconclusive; an expected timeout passes only if the receiver was reached |
| Connection test | 17 | Resolved | Not prototyped |
| Production serving and test setup | 18, 19 | Resolved | Both worked in a prototype |
| Project deletion | 15 | Resolved | 400 races against the worker: no project was deleted while its run was sending |

## Summary

| # | Topic | Label | Decision in one line |
|---|---|---|---|
| 1 | Scenario `type` field | Genuine, critical | Declare it as `type: { type: String }` |
| 2 | Payload preservation | Genuine, critical | Store, sign and send one exact JSON string |
| 3 | Run snapshot | Genuine, critical | Copy the full scenarios and endpoint settings into the run |
| 4 | SSRF | Genuine, critical | Check and pin the address at connection time |
| 5 | Local mock receiver | Needs clarification, critical | Allow one exact local origin; forbid it in production |
| 6 | Ownership | Genuine, critical | Only `Project` has an `owner`; scope every query through it |
| 7 | Encryption and custom headers | Genuine | Encrypt the URL, secret and header values, bound to their endpoint; fail closed |
| 8 | Missing fields | Genuine | See the table |
| 9 | Indexes | Genuine | See the table |
| 10 | Claiming runs | Genuine | Back the atomic claim with a partial unique index |
| 11 | Crashed runs | Genuine | Recovery by lease becomes mandatory |
| 12 | Worker loop and startup | Genuine | Start only after the database and indexes are ready |
| 13 | Retries and results | Needs clarification | Timeouts fail unless expected, DNS errors are inconclusive, a retry must fail and then recover |
| 14 | Limits | Needs clarification | Count every HTTP attempt; check the worst case when saving |
| 15 | Cancel, delete, re-run | Needs clarification | Cancel queued runs only; deleting a project deletes everything in it; a re-run uses current settings in a new run |
| 16 | Immutable reports | Genuine | One guarded write path; a finished run is never edited |
| 17 | Connection test | Genuine | One attempt through the same delivery code, with its own rate limit |
| 18 | Serving the built client | Genuine | Express serves `client/dist` in production |
| 19 | Configuration in tests and CI | Genuine | A setup file supplies fake test values |
| 20 | Signing and real providers | Needs clarification | Generic HMAC-SHA256 with a configurable header name; no provider adapters |
| 25 | Endpoint updates | Genuine, critical | Version check on every update; any URL change clears credentials |
| 26 | Redaction and safe logging | Genuine, critical | Redact before cutting; log codes, never raw errors |
| 27 | Rate limits and concurrency | Genuine | Limits per user, endpoint and destination; 10 outbound requests at once |

---

## 1. Scenario `type` field

**Verified issue (genuine, critical).** The brief's `TestSuite` schema cannot save any scenario.

**Evidence**
- Brief L278-292 declares `scenarios: [{ name: String, type: String, ... }]`, and L290 does the same for `assertions`.
- Mongoose treats a key called `type` as the type declaration (`typeKey: 'type'`, `mongoose/lib/schema.js:640`). It reads the whole object as "an array of strings".
- Tested: saving a scenario fails with `Cast to [string] failed`, while saving the plain string `"valid"` succeeds.

**Final decision**
- Write `type: { type: String, enum: [...], required: true }` in both places.
- Keep the field name `type` in the API.
- Use a Zod discriminated union on `type` for the per-scenario rules. Don't add Mongoose discriminators.

**Reason.** This is the smallest correct change. Renaming the field or changing `typeKey` globally would affect more code for no benefit.

**Required tests**
- A suite containing all seven scenario types can be saved and read back unchanged.
- An unknown scenario type returns 400.
- A scenario sent as a plain string returns 400.

## 2. Payload preservation

**Verified issue (genuine, critical).** Storing the payload as `Object` changes it, so HookBench would sign and send something different from what the user entered.

**Evidence.** Brief L283 uses `payload: Object`, while L121-122 requires signing the exact raw body. Tested by saving and re-reading:

| Payload entered | After `payload: Object` |
|---|---|
| `{"data":{},"n":null}` | `data` is removed |
| `{}` | The whole field is missing |
| `{"b":1,"2":"x","1":"y"}` | Keys are reordered to `1`, `2`, `b` |
| `{"id":12345678901234567890}` | Becomes `12345678901234567000` |
| `{"amount":10.00}` | Becomes `10` |
| `{"__proto__":{"a":1},"b":2}` | `__proto__` is removed |
| `{"_bsontype":"ObjectId","id":"abc"}` | The save throws an error |

`minimize: false` fixes only the first two. A payload stored as a string came back identical in every case that could be saved, and its HMAC matched. Re-serialising the parsed object gave a different HMAC.

**Final decision**
- Store `payloadJson: String`, the exact text from the editor.
- On save, check that it parses as a JSON object or array, is within the size limit, and passes `isWellFormed()`. Never store the parsed copy.
- When sending, create one `Buffer.from(payloadJson, 'utf8')` per event. Use that same buffer for the HMAC and the request body on every retry and duplicate.
- Replace the single `payload` with `events: [{ eventType, payloadJson }]`. Out-of-order scenarios need 2 to 5 events; every other type has exactly one.
- HookBench never adds fields to the body. Event ID, type and sequence go in `X-HookBench-*` headers.

**Reason.** A signature covers bytes, not objects. Keeping one string makes "what was entered, signed and sent" the same thing. The `events` list also fixes a gap: the brief's schema has one payload and no event type, but L94 needs several events and L108 sends an event type header.

**Required tests**
- Every payload in the table, plus non-ASCII text, reaches the mock receiver byte for byte.
- The receiver's own HMAC of the raw body matches the signature header.
- Retries and duplicates send identical bytes and the same event ID.
- Invalid JSON, a bare number, a lone surrogate and an oversized payload are rejected.

## 3. Run snapshot

**Verified issue (genuine, critical).** The run stores too little to be executed, or explained later.

**Evidence**
- Brief L319 requires a snapshot, but the schema (L307-308) holds only `suiteVersion` and the endpoint's name, URL, method and timeout.
- Earlier suite versions aren't stored anywhere, so `suiteVersion` points to nothing once the suite is edited.
- Missing: scenarios, expected statuses, custom headers, the signing secret and the endpoint's ID.
- `endpointSnapshot.url` may contain tokens in its query string, which L347 says not to persist.

**Final decision.** Create the run with two parts:

| Part | Contents | Visibility |
|---|---|---|
| `scenarios`, `endpointSnapshot` | Enabled scenarios with defaults filled in; endpoint name, method and origin (no path or query) | Shown to the owner, never changed |
| `execution` | Encrypted URL, encrypted headers, encrypted secret, copied unchanged from one read of the endpoint | `select: false`; removed by the same write that ends the run |

- Suite edits match on `_id`, owned project and `version`, and add 1 to `version`. If the version is out of date, return 409.
- Scenario `_id` values are kept in the snapshot and across suite edits, because a re-run uses them to find the current scenario. Updates must send the `_id` of each existing scenario; an `_id` that isn't in the suite returns 400.
- One exception: after claiming a run and before sending anything, the worker cancels it if the endpoint is inactive or gone (`endpoint_inactive`), or the project is being deleted or gone (`project_deleted`).
- If the endpoint's URL changes while a run is queued, that run still uses its own snapshot: the old URL, which was authorised, with the old credentials. Old and new are never mixed.

**Reason.** A queued run keeps its meaning after edits, and reports survive suite deletion. Secrets stay encrypted and exist only while needed. The exception exists because a user who switches an endpoint off, or deletes its project, expects traffic to stop. Tested: when an update left out scenario IDs, Mongoose created new ones and the link to old results was lost.

**Required tests**
- Editing the suite, URL or secret after queueing doesn't change what is sent.
- No run API response, including the one that creates the run, contains `execution`, or the URL's path or query string.
- `execution` is gone after the run passes, fails, is cancelled or is recovered after a crash.
- Two edits based on the same version: one succeeds, the other gets 409.
- Scenario IDs stay the same after a suite edit.
- Deactivating the endpoint cancels its queued run without sending anything.

## 4. SSRF protection

**Verified issue (genuine, critical).** Checking a URL and then calling `fetch` leaves a gap. DNS can return a public address for the check and a private one for the request.

**Evidence**
- Brief L474 describes this gap and leaves the fix optional.
- Tested: `fetch` follows redirects by default and reached an internal path. With `redirect: 'manual'` it returned the 302 without following it.
- Tested: with a hostname that was public when checked and loopback when connecting, the connection-time check blocked it and the receiver got no request.
- Tested: a pinned HTTPS connection still checks the certificate against the hostname. A wrong hostname and an untrusted certificate were both refused.
- Tested: the connection-time `lookup` is **never called when the URL contains an IP address**, so it can't be the only check.
- Tested: `ipaddr.js` 1.9.1, already present through Express, reports `198.18.0.1`, `fec0::1` and `64:ff9b:1::1` as ordinary public addresses. Version 2.5.0 handles these, but still accepts `::7f00:1`, an old IPv6 form of 127.0.0.1.

**Final decision.** Apply these checks in order:

1. **When saving and again before each run:** require `https:`, reject credentials in the URL, and parse with `new URL()`. This also turns forms like `http://2130706433/` into `127.0.0.1`.
2. **If the host is an IP address:** check it directly, after removing IPv6 brackets.
3. **If the host is a name:** resolve it and reject it if any address isn't public.
4. **When connecting:** use `fetch` and `Agent` from `undici` with a `lookup` that resolves the name, checks every address, and gives the socket only those checked addresses (IP pinning). Return a **list** when Node asks for all addresses. Tested: a single address then fails with `ERR_INVALID_IP_ADDRESS`.

**DNS resolver.** Use a new `dns.promises.Resolver` for each lookup, with `resolve4` and `resolve6`, a 3-second limit and `cancel()`. Don't use `dns.lookup`: it can't be cancelled and shares Node's four-thread pool. Tested: while 12 lookups hung, another finished in under 300 ms, and the hung ones ended on time. This resolver doesn't read the hosts file, so names defined only there don't work.

**Fallback, added in Phase 2.** If no DNS server can be reached at all (`ECONNREFUSED`), use the operating system's `dns.lookup` within the same 3 seconds. Found in testing: on the owner's Windows machine, Node 25.9 doesn't read the DNS settings and asks `127.0.0.1`, so every public name was refused. Node 22 isn't affected. Fallback answers go through the same address checks and pinning, but the lookup itself can't be cancelled, so on such a machine many unanswered names could slow down others. At most 10 may be unfinished at a time, with one per hostname, counted until they really end.

**Extra blocked addresses**
- `168.63.129.16`, Azure's internal platform address. Tested: `ipaddr.js` calls it an ordinary public address. The metadata addresses `169.254.169.254`, `100.100.100.200`, `192.0.0.192` and `fd00:ec2::254` are already covered by the range check.
- Every address of HookBench's own network interfaces.
- Any ranges listed in the optional setting `BLOCKED_TARGET_RANGES`, for addresses the app can't discover, such as its own public address behind a router.

Also:
- An address is public only if `ipaddr.js` 2.x reports `unicast` and, for IPv6, it is inside `2000::/3`.
- Create one `Agent` per attempt and destroy it afterwards, so every attempt is checked again.
- Always set `redirect: 'manual'`; a 3xx is recorded as the response and never followed. If redirects are ever supported, every destination must pass all of these checks again.
- Reject a URL with a fragment, a hostname ending in a dot, or more than 2,048 characters after encoding.
- Private, blocked and nonexistent destinations give the same message: "This URL can't be used. Check that it is a public HTTPS address."
- Read at most 32 KiB of the response body, then cancel it. Store at most 8 KiB, after redaction (section 26).
- Never turn off certificate verification.

**Dependencies.** To be added in Phase 2. They aren't installed in the project yet.

| Package | Declared Node support | Tested on |
|---|---|---|
| `undici@7` (7.30.5) | 20.18.1 or newer | 20.20.2, 22.12.0, 22.24.0, 25.9.0 |
| `ipaddr.js@2` (2.5.0) | 10 or newer | Same |

Neither has dependencies of its own, and results were the same on all four versions. `undici` 8 isn't used because it needs Node 22.19. Both `fetch` and `Agent` must come from the package: Node 25's built-in `fetch` rejected an `undici` 8 agent.

The project's own minimum stays at Node 22.12, because `concurrently` 10 needs Node 22 and Node 20 reached end of life in April 2026.

**Reason.** The connection-time check closes the DNS gap in a small amount of code, so there is little reason to leave it as a known limitation. Node's built-in `https.request` can also pin addresses (tested), but `undici` keeps the `fetch` interface named in brief L109, including its redirect and abort options.

**Security trade-offs**

| Choice | Cost |
|---|---|
| New connection per attempt | Latency includes DNS, TCP and TLS setup, so it is higher than for a sender that reuses connections |
| Reject a name if any address is private | Some unusual but legitimate split-DNS setups can't be tested |
| Reject IPv6 ranges that embed IPv4 addresses | Targets may be blocked when HookBench runs on an IPv6-only network that relies on them |
| Use the `undici` package | It needs its own security updates, separate from Node's |
| Allow any port on public hosts | Someone could probe ports on a public host. Rate limits and the authorisation confirmation reduce this but don't prevent it |
| Checks run inside the app | They don't replace outbound firewall rules, which a real deployment should also have |

**Required tests**
- Table test of blocked addresses: loopback, private, link-local, carrier-grade NAT, multicast, reserved, IPv4-mapped IPv6, `198.18.0.1`, `::7f00:1`, and decimal and hex IPv4 forms.
- A hostname that is public when checked and private when connecting is blocked, and the receiver gets no request.
- Mixed public and private DNS answers are blocked.
- A pinned HTTPS request succeeds with the right certificate and fails with the wrong hostname.
- A redirect to a second local server never reaches it.
- An endless response body stops at the limit and is marked as truncated.
- `168.63.129.16`, the machine's own address and a configured range are blocked, as a literal and through DNS.
- A name with several public addresses connects.
- A resolver that never answers ends on time, and other lookups still work.
- Private and nonexistent names give identical responses.

DNS tests use an injected resolver, so they need no internet access.

## 5. Local mock receiver

**Verified issue (needs clarification, critical).** The brief requires localhost to be rejected (L466, L599), and also requires demos and tests to use a receiver on localhost (L476, L543). Both can't hold without a defined exception.

**Evidence.** L464 allows `http:` in development behind a flag, but doesn't say whether the flag also permits loopback addresses. A general "allow local" switch would open every local port, including MongoDB on 27017.

**Final decision**
- Add one optional setting, `DEV_ALLOWED_TARGET_ORIGIN`, for example `http://127.0.0.1:4000`.
- It must be `http:`, a loopback IP address and an explicit port. `localhost` isn't accepted, so DNS is never involved.
- A target skips the address checks only if its origin matches exactly. Everything else still goes through section 4.
- It is empty by default. The server refuses to start if it is set while `NODE_ENV=production`, if it uses HookBench's own port or MongoDB's, or if HookBench itself isn't bound to a loopback address.
- Add a `HOST` setting, `127.0.0.1` by default. Today the API listens on every network interface (`server/src/server.js:8`), so anyone on the same network could register and send requests to the allowed local origin. A real deployment sets `HOST` explicitly.
- The mock receiver binds to `127.0.0.1` only. It includes `/flaky` and `/slow` routes for the retry and timeout scenarios (section 13).
- Mock receiver limits: 256 KB body, `/slow` up to 15 seconds, `/flaky` up to 5 failures, and at most 1,000 remembered event IDs, dropping the oldest.
- Check that a signature is 64 hex characters before calling `timingSafeEqual`. Tested: it throws when lengths differ, which would crash the receiver. A missing, short or non-hex signature returns 401.
- The URL policy is a function that takes its allowed origin as an argument, so tests can use random ports without changing global settings.

**Reason.** An exact origin gives the demo what it needs and nothing more. The default is safe even if someone forgets `NODE_ENV`, which `server/src/config/env.js` defaults to `development`.

**Required tests**
- With the setting empty, `http://127.0.0.1:4000` is rejected.
- With it set, that origin works, while another port, `localhost` and `https://127.0.0.1:4000` are rejected.
- The server exits at startup if it is set in production, isn't a loopback origin, uses a forbidden port, or `HOST` isn't loopback.
- Missing, short and non-hex signatures each return 401 and the receiver keeps running.
- Each mock receiver limit holds, and it listens only on `127.0.0.1`.

## 6. Ownership

**Verified issue (genuine, critical).** The brief says every query must enforce ownership, but only `Project` has an `owner`, and it doesn't define how the other records are checked.

**Evidence**
- Routes such as `/api/endpoints/:endpointId` and `/api/cases/:caseId/attempts` receive no project ID, so a plain `findById` would expose another user's data.
- A suite names both a `project` and an `endpoint`, and nothing says they must belong together.

**Final decision.** `Project.owner` is the only ownership field. All access goes through one module, `access.service.js`:

| Record | Rule |
|---|---|
| Project | `{ _id, owner: userId }` |
| Endpoint, suite, run | `{ _id, project: { $in: ownedProjectIds } }`, for reads, updates, deletes and lists |
| Case result | Load the case, then require its `run` to pass the run rule |
| Attempts | Require the parent case to pass the case rule, then query by `caseResult` |

- `ownedProjectIds` is one indexed query on `Project`, run once per request. Limit each user to 50 projects.
- Controllers and other services never call `findById` on these models for a user request. The worker is the only exception, because it acts on runs it has claimed.
- `Project.owner` and the `project` field on child records are `immutable: true`.
- A suite's endpoint must be in the same project as the suite.
- Never accept `owner` or `project` from the request body. The project comes from the route or the parent record. Zod rejects unknown keys.
- Another user's record returns **404**, the same as a missing one. Malformed IDs return 400.

**Reason.** Ownership is stored once, so it can't become inconsistent. The cost is one extra small query for most records and a short chain for cases and attempts. The main risk is forgetting the rule in a new route, so it lives in one module and every ID route gets a cross-user test.

Tested: user A could read their run and case; user B, and a user with no projects, could not. Scoped updates and deletes by user B matched nothing. Listing runs across several projects used `{ project: 1, createdAt: -1 }` without sorting in memory.

**Required tests**
- For every route that takes an ID, user B gets 404 for user A's record and nothing changes.
- A user with no projects gets empty lists, not everyone's data.
- Creating a suite with another user's endpoint, or one from a different project, returns 404.
- Sending `owner` or `project` in a request body returns 400.

## 7. Encryption and custom headers

**Verified issue (genuine, critical).** The URL, the signing secret and custom header values can all hold credentials. Revision 4 encrypted only the last two, and left the key format, the binding and decryption failures undefined.

**Evidence**
- Brief L261 uses `headers: Map`. Mongoose maps reject keys containing `.` or starting with `$` (`mongoose/lib/types/map.js:380-385`), although both are legal in HTTP header names.
- Tested: after `create()`, the returned document still contained a `select: false` field. A password hash or secret would leak from a 201 response.
- Tested: a 64-character hex key with one typo silently decoded to 10 bytes.
- Tested: Node accepted a GCM tag cut to 4 bytes unless `authTagLength: 16` was set.
- Tested: with `undici` 7, a custom `Content-Length` stalled the request for 6 seconds and then failed, and `Expect` failed at once. A custom `Content-Encoding` was sent and wrongly described the body.

**Final decision: encryption**
- `ENCRYPTION_KEY` is exactly 64 hexadecimal characters, which decode to 32 bytes. Anything else stops the server at startup. There is no default.
- Use AES-256-GCM with `authTagLength: 16`, a new random 12-byte IV each time, and the format `v1:<iv>:<tag>:<ciphertext>` in base64url. Check both lengths before decrypting.
- Encrypt the complete URL, the signing secret and each header value.
- Bind every value with AAD, a JSON list of: `v1`, endpoint ID, field name, lower-case header name (or null), and origin. Choose the endpoint's `_id` before encrypting. Runs copy values unchanged, because they also store the endpoint ID and origin.
- After decrypting the URL, check that its origin matches the stored one.
- **Fail closed.** If any value can't be decrypted, send nothing, and never fall back to an unsigned request. A run ends as inconclusive with reason `credentials_unreadable`. A connection test returns 409 with the same code.
- Changing the key makes every stored URL and credential unreadable. Users recover by entering the URL and credentials again. Key rotation with two keys is future work.

**Final decision: what is stored and shown**
- Store `encryptedUrl` and, separately in plain text, its `origin` (scheme, hostname and port). The origin is needed for AAD, rate limits and display.
- Responses show the URL only as `https://api.example.com/••••••`. The path is always hidden, because some providers put tokens there.
- Responses show each header as `{ name, value: "••••••" }`, and only whether a secret is set. Treat **every** custom header value as sensitive, instead of guessing from its name.
- Sending a mask back as a URL, secret or header value returns 400.
- Build every response with a function that lists the allowed fields. Keep `select: false` as a second layer.

**Final decision: input rules**

| Input | Rule |
|---|---|
| Custom headers | At most 10 |
| Header name | A valid HTTP name, at most 100 characters |
| Header value | 1 to 2,048 printable ASCII characters, with no line breaks |
| Signing secret | 8 to 256 characters |

- Reject these header names: `Host`, `Content-Length`, `Content-Type`, `Content-Encoding`, `Connection`, `Transfer-Encoding`, `Keep-Alive`, `TE`, `Trailer`, `Upgrade`, `Expect`, `Proxy-*`, `Cookie` and `X-HookBench-*`. Also reject the endpoint's own signature header name (section 20), `__proto__`, and duplicate names, ignoring case. Build request headers as a list, because a plain JavaScript object loses a header called `__proto__`.
- Reject invalid-signature and missing-signature scenarios if the endpoint has no secret.

Section 25 covers how credentials change.

**Reason.** Binding a value to its endpoint and origin means that copying it to another record, or pairing it with another host by mistake, makes it unreadable instead of leaking it. Failing closed avoids reports that blame the receiver for HookBench's own configuration problem.

**Required tests**
- The server refuses to start with a missing, 32-character, 63-character or non-hex key, and doesn't print it.
- Encrypting twice gives different text. A changed ciphertext or a 4-byte tag fails.
- A value moved to another endpoint, field, header name or origin fails to decrypt.
- With a different key, the receiver gets no requests, and the run and the connection test give the stated results.
- The raw database record contains no part of the URL's path or query, the secret or a header value.
- Register, create-endpoint, update-endpoint and list responses contain no hash, secret, ciphertext, path or query.
- Each forbidden header, each value with a line break and each size limit is rejected.

## 8. Missing fields

**Verified issue (genuine).** Features in the brief need fields that its schemas don't have.

**Evidence and final decision**

| Model | Add | Needed for |
|---|---|---|
| All | `timestamps: true` | L366 indexes `TestCaseResult.createdAt`, which the schema doesn't define |
| `WebhookEndpoint` | `authorisationConfirmedAt` (required) | L80; must be confirmed again on any URL change |
| `WebhookEndpoint` | `version` | Stopping stale updates (section 25) |
| `WebhookEndpoint` | `encryptedUrl` and `origin`, replacing `url` | Section 7 |
| `Project` | `deletingAt` | Safe project deletion (section 15) |
| `WebhookEndpoint` | `credentialsRequired` | Blocking runs after a URL change (section 25) |
| `WebhookEndpoint`, `TestRun.endpointSnapshot` | `signatureHeader` | Configurable signing (section 20) |
| `TestSuite.scenarios` | `events` | Section 2 |
| `TestSuite.scenarios` | `expectedOutcome` (timeout scenarios only) | Section 13 |
| `TestRun` | `endpoint` (it already has `project`) | One run per endpoint (L519) and endpoint analytics |
| `TestRun` | `suiteName`, `scenarios`, `execution` | Section 3 |
| `TestRun.scenarios` | `caseResultId`, created with the run | Linking attempts to a case before its result is saved |
| `TestRun` | `claimToken`, `leaseExpiresAt`, `failureReason` | Section 11 |
| `TestRun` | `retryOf: { run, caseResult }` | Section 15 |
| `TestCaseResult` | `scenarioId`, `position`, `reason` | Link to the scenario, stable order, why it was inconclusive |
| `DeliveryAttempt` | `deliveryIndex`, `eventType`, `sequence` | Telling duplicates and ordered events apart |
| `DeliveryAttempt` | `responseBodyTruncated` | Honest previews |

Also:
- `TestCaseResult` and `DeliveryAttempt` stay separate collections. A case result is the verdict on one scenario; an attempt is one HTTP request. Attempts load only when a case is opened.
- Neither gets `owner` or `project`. They are reached through `run` (section 6).
- Keep `TestRun.triggeredBy` as a record of who started the run. It is never used for access checks.
- Drop `lockedAt`, replaced by `startedAt` and `leaseExpiresAt`.
- Store redacted headers as `[{ name, value }]`, because receivers choose their own header names.
- For assertions, `path` holds the header name or JSON path. `expected` stays a string. For JSON checks it holds a JSON value, so `1` and `"1"` are different.
- Endpoint-level response assertions (L77, optional) are left out. They belong to scenarios.
- Add the route `GET /api/projects/:projectId/runs`, with an optional `endpointId` filter. The brief's pages show recent runs, but its API has no way to list them.

**Reason.** Mongoose drops unknown fields without an error, so a missing field shows up as lost data rather than a failure. Tested with an undeclared `workerId`.

**Required tests**
- Creating an endpoint without confirmation returns 400, and so does changing its URL without confirming again.
- A duplicate scenario with three deliveries stores `deliveryIndex` 0, 1 and 2.
- The JSON assertions `1` and `"1"` give different results.

## 9. Indexes

**Verified issue (genuine).** Some suggested indexes are redundant, one can't tell duplicate deliveries apart, and the worker's main query has none of its own.

**Evidence.** Tested: `index: true` on `project` plus `{ project: 1, createdAt: -1 }` builds two indexes, and the second already covers the first. Tested: as a unique key, `{ caseResult, attemptNumber }` (L367) rejects the second duplicate delivery, because both are attempt 1.

**Final decision.** Remove `index: true` wherever a compound index starts with the same field, and use:

| Model | Index | Used by |
|---|---|---|
| `User` | `{ email: 1 }` unique | Login, duplicate check |
| `Project` | `{ owner: 1, createdAt: -1 }` | Project list, every ownership check |
| `WebhookEndpoint` | `{ project: 1, createdAt: -1 }` | Endpoint list and dashboard count |
| `TestSuite` | `{ project: 1, updatedAt: -1 }` | Suite list |
| `TestSuite` | `{ endpoint: 1 }` | Endpoint detail, delete check |
| `TestRun` | `{ project: 1, createdAt: -1 }` | Run list, dashboard analytics |
| `TestRun` | `{ endpoint: 1, createdAt: -1 }` | Endpoint analytics |
| `TestRun` | `{ status: 1, createdAt: 1 }` | Claiming the oldest queued run |
| `TestRun` | `{ endpoint: 1 }` unique, only where `status` is `running` | Section 10 |
| `TestCaseResult` | `{ run: 1, position: 1 }` unique | Run report |
| `DeliveryAttempt` | `{ caseResult: 1, deliveryIndex: 1, attemptNumber: 1 }` unique | Attempt timeline |
| `DeliveryAttempt` | `{ run: 1 }` | Project deletion |

The "recent failures" panel finds recent failed runs in the user's projects, then loads their failed cases by `run`. A finished run is `failed` whenever any case failed.

No automatic expiry (TTL) in the MVP, because reports depend on the attempts.

**Reason.** Each index serves a named query. Tested: all of them build on Mongoose 9.13.6, and the claim query uses `{ status: 1, createdAt: 1 }`.

**Required tests**
- The indexes built for `TestRun` and `DeliveryAttempt` match this table.
- Registering the same email twice, with different letter case and at the same time, gives one 201 and one 409.

## 10. Claiming runs

**Verified issue (genuine).** The brief's atomic claim is sound, but on its own it doesn't enforce one active run per endpoint (L519).

**Evidence**
- Tested: 50 parallel claims on 10 queued runs gave 10 claims, all distinct.
- Tested: three queued runs for one endpoint were all claimed and running at once.
- Tested: with a partial unique index, one was claimed and two failed with error 11000.
- Tested: after that, the oldest queued run still belonged to the busy endpoint, so the next claim failed too, even though another endpoint's run was waiting.
- Tested: `findOneAndUpdate` returns the document as it was *before* the update by default. `{ new: true }` works but prints a deprecation warning.

**Final decision**
- Claim the oldest queued run, skipping endpoints that already have one running: `{ status: 'queued', endpoint: { $nin: busyEndpointIds } }`, sorted by `{ createdAt: 1, _id: 1 }`, with `returnDocument: 'after'`.
- Keep the partial unique index as the guarantee. On error 11000, wait for the next poll.
- Each worker process runs one run at a time.

**Reason.** The filter avoids the blocked queue; the index holds even if two server processes run by accident.

**Required tests**
- Parallel claims never return the same run twice.
- Two runs for one endpoint never run together.
- A run for a free endpoint isn't held up by an older one for a busy endpoint.

## 11. Crashed runs

**Verified issue (genuine).** The brief makes recovery of stale runs optional (L531). With one run per endpoint enforced, a crash would leave a run `running` forever and block that endpoint permanently.

**Evidence.** This will be common in development: the Phase 0 `dev` script uses `node --watch`, which restarts the server on every file save. Tested: without a guard, a worker that finishes late can overwrite a run that has already been closed.

**Final decision**
- When claiming, set `claimToken` (a random UUID) and `leaseExpiresAt` to now plus 150 seconds. That is the 120-second run limit plus 30 seconds.
- On every poll, mark runs whose lease has expired as `inconclusive` with reason `worker_lost`. Don't send their requests again.
- A lost run whose stored data is damaged can't get a complete report. Close it without one, so that it doesn't keep all other runs from starting. After any other error, such as a lost connection, leave it open and try again (added in Phase 6).
- Before closing a lost or timed-out run, insert an inconclusive result for each scenario that has none, using its `caseResultId` from the run. Attempts already saved stay attached to their case, and the report is complete.
- Close the run only after those results are saved. If that is interrupted, the next poll repeats it safely, because `{ run, position }` is unique.
- Finish a run only if `{ _id, status: 'running', claimToken }` still matches.

**Reason.** Runs have a hard time limit, so a fixed lease is enough and no heartbeat is needed. Re-sending automatically would deliver extra events the user didn't ask for, in a tool that measures exactly that.

**Required tests**
- A run with an expired lease becomes inconclusive, and its endpoint can run again.
- Recovery sends no requests.
- After a crash partway through a case, the report shows every scenario, and the saved attempts can still be opened.
- Running recovery twice creates no duplicate results.
- A worker with an old token can't change a finished run.

## 12. Worker loop, startup and shutdown

**Verified issue (genuine).** Phase 0 listens before MongoDB is ready. That is right for `/api/health`, but unsafe for data routes and the worker.

**Evidence**
- Tested: a query made before the first connection waits 10 seconds and then fails.
- Tested: two identical emails written before the unique index existed were both saved, and the index then couldn't be built.
- Tested: one unhandled error in a background timer ended the Node process with exit code 1.
- `server/src/server.js` has no shutdown handling, which is fine until a worker exists.

**Final decision**
- Startup order: listen, connect, build every model's indexes, mark the app ready, start the worker.
- Until the app is ready, and whenever MongoDB is disconnected, every route except `/api/health` returns 503 immediately.
- If an index can't be built, log it and exit.
- The loop waits for one pass to finish before scheduling the next. Don't use `setInterval`, which can overlap. Catch and log errors around the whole pass and around each case.
- If saving an attempt fails after it was sent, end the case as inconclusive. Never re-send it to obtain a record.
- On `SIGINT` or `SIGTERM`: stop claiming, wait up to 15 seconds, then exit. Section 11 covers anything left over, including Windows, where a process can be ended without these signals.

**Reason.** This keeps the useful Phase 0 behaviour while ensuring nothing touches the database too early.

**Required tests**
- Data routes return 503 quickly while the database is down; `/api/health` still answers.
- A database error during a poll doesn't stop later polls.
- An unexpected error in one case leaves the other cases and the server running.

## 13. Retries and result rules

**Verified issue (needs clarification).** The brief doesn't say how timeouts, retries and several deliveries combine into a result, and it contradicts itself in two places.

**Evidence**
- L133 lists run statuses without `inconclusive`; L309 and L529 include it.
- L115 suggests three delays (300 ms, 700 ms, 1.5 s) with at most three attempts. Three attempts have only two gaps, so the third delay would never be used.
- L91 wants an expected status for each duplicate delivery, but `expectedStatuses` doesn't say whether its entries mean "any of these" or "one per delivery".
- Nothing stops a retry scenario from passing when the first attempt succeeds, in which case no retry was tested.
- Tested: a timeout can also happen while reading the body, after `fetch` has already returned status 200.

**Final decision: result of one delivery**

| Last attempt | Result |
|---|---|
| Response received | Passed if the status and all assertions match, otherwise failed |
| Timeout | **Failed**, unless a timeout scenario expects it (see below) |
| DNS failure, including DNS that never answers | **Inconclusive**, reason `destination_unavailable` |
| Connection refused or TLS error | Inconclusive |
| Blocked by the URL policy | Inconclusive, also `destination_unavailable`, so a report doesn't reveal which names are private |
| Stored URL or credentials can't be decrypted | Inconclusive, reason `credentials_unreadable`; nothing is sent |
| A JSON assertion on a body larger than 32 KiB | Inconclusive, reason `response_too_large` |
| Run time limit or internal error | Inconclusive |

- A case, and then a run, is `failed` if anything failed, otherwise `inconclusive` if anything was inconclusive, otherwise `passed`.
- `expectedStatuses` has either one range, used for every delivery, or exactly one per delivery, in order.
- Deliveries within a scenario are sent one after another, each waiting for the previous one.
- One timer covers DNS, connecting, headers and body. The engine notes whether DNS was still pending when the timer fired, which separates the two kinds of timeout. The run's own time limit uses a separate signal.

**Final decision: the timeout scenario**

The user must choose `expectedOutcome`. The API has no default; the suite builder preselects `timeout`.

| What happened | Expects `timeout` | Expects `response` |
|---|---|---|
| Connected, but no complete response in time | Passed | Failed |
| Response received in time | Failed | Judged on status and assertions |
| Connection never completed in time | Inconclusive, reason `not_connected` | Failed |
| DNS failure, or DNS never answered | Inconclusive | Inconclusive |

- `timeout` checks that HookBench detects a slow receiver. `response` checks that the receiver answers within a short limit.
- A scenario that expects `timeout` can't also have expected statuses or assertions, since there is no response to check.
- Other scenario types don't accept `expectedOutcome`. A timeout there is a failure or, in a retry scenario, a reason to retry.

**Final decision: the retry scenario**

| What happened | Result |
|---|---|
| At least one retryable failure, then an expected response | Passed |
| Expected response on the first attempt | Inconclusive, reason `retry_not_exercised`. A valid-delivery scenario still passes on its first success |
| The last allowed attempt still returned 5xx or 429, or timed out | Failed |
| Unexpected response that isn't retryable, such as 400 | Failed, with no further retry |
| The last allowed attempt ended in a DNS, connection or TLS error | Inconclusive |

- Only this scenario type retries. Retryable failures are timeouts, network errors, 5xx and 429. A blocked target is never retried.
- `maxAttempts` is 2 or 3 here, and 1 for every other type. `retryDelaysMs` has exactly `maxAttempts - 1` entries and defaults to `[300, 700]` for three attempts.
- Its expected status range can't include 429 or 5xx, since those trigger a retry.
- Latency, header and JSON assertions apply to the last attempt only. Earlier attempts are shown in the timeline.
- Every attempt keeps the same event ID, body and signature, and gets a new delivery ID.

**Making a receiver fail on purpose.** The mock receiver gets a route `/slow?ms=3000` for timeout scenarios, and a route `/flaky?failures=2` that counts requests per `X-HookBench-Event-Id`, returns 503 until the count is used up, then returns 200. `mode=timeout` makes it hang instead. HookBench can't force someone's real receiver to fail. They need a test mode, for example one that fails when `X-HookBench-Attempt` is `1`. The suite builder should say so.

**Reason.** A receiver that accepts a connection and doesn't answer in time has shown observable behaviour, so it can be judged. If the connection never completed, nothing was delivered, so an expected timeout can't count as a pass. A DNS failure says nothing about how it handles webhooks. Calling an untriggered retry "passed" would claim something that was never tested. Sending in sequence is what makes "duplicate" and "out of order" meaningful, since parallel requests can arrive in any order.

Tested with a prototype: 503, 503, 200 passed; timeout, 200 passed; 503 three times failed; an immediate 200 was inconclusive; a 400 failed without a retry. The receiver verified the signature on every attempt and saw a different delivery ID each time. Every row of the timeout table was also tested, on Node 20.20.2, 22.12.0 and 25.9.0.

**Required tests**
- One test for each row of all three tables.
- All attempts in a retry share an event ID and body, and have different delivery IDs.
- Two runs against `/flaky` at the same time don't affect each other's counts.
- A response whose body stalls is recorded as a timeout.
- A timeout scenario without `expectedOutcome`, or any other type with it, returns 400.
- Failed plus inconclusive gives failed; passed plus inconclusive gives inconclusive.

## 14. Limits

**Verified issue (needs clarification).** "Delivery" isn't defined for counting, so retries could slip past the limits. The default body limit may also reject valid suites.

**Evidence.** L517-518 limit deliveries, while L482 creates a new delivery ID for each attempt. A scenario of 20 deliveries at 10 seconds each would take 200 seconds. `express.json()` accepts 100 KB by default (`body-parser/lib/utils.js:46`).

**Final decision.** Count every HTTP attempt, including retries, and check the worst case both when saving a suite and when creating a run:

| Limit | Value |
|---|---|
| Attempts per scenario / per run | 20 / 50 |
| Scenarios running at once | 5 |
| Request timeout | 1 to 10 seconds |
| Worst-case time per scenario | 60 seconds |
| Run time limit | 120 seconds; unfinished cases become inconclusive |
| Payload size, per event / per suite | 32 KB / 256 KB |
| Request body, suite routes / other routes | 1 MB / 100 KB |
| Response body read / stored | 32 KiB / 8 KiB |
| Endpoints per project | 50 |
| Queued runs per user | 5, then 429 |

Rate limits and the limit on outbound requests are in section 27.

For limits on stored records, count before saving and again afterwards, and remove the new record if there are now too many. Without the second count, 10 simultaneous requests got past the limit.

**Reason.** Checking the worst case up front gives a clear error when saving, instead of a run that can never finish. The 1 MB limit leaves room for escaping when a JSON payload is sent inside a JSON request.

**Required tests**
- One value at each limit is accepted, and one just over is rejected.
- A run that reaches its time limit finishes as inconclusive, and its endpoint is free afterwards.
- The sixth queued run returns 429, and an oversized body returns 413.

## 15. Cancel, delete and re-run

**Verified issue (needs clarification).** The brief lists these routes without saying what they do to related records.

**Evidence**
- L626 only requires cancelling queued runs.
- L418 has `POST /api/cases/:caseId/retry`, but doesn't say which settings it uses or whether it changes the old result.
- Tested: transactions fail on a standalone MongoDB, which is what a normal local install is.
- Tested: checking for a running run and then deleting isn't safe. In 14 of 400 races, the project was deleted while its worker was still sending. Marking the project first reduced that to 0.

**Final decision**

| Action | Behaviour |
|---|---|
| Cancel a queued run | Atomic change from `queued` to `cancelled` |
| Cancel any other run | 409. Cancelling a running run is future work; it ends within 120 seconds anyway |
| Re-run a case | Creates a new run; see below. Returns 202 |
| Delete a suite | 409 if it has queued or running runs. Otherwise allowed, and old reports stay |
| Delete an endpoint | 409 if a suite uses it or it has queued or running runs. Deactivate it instead |
| Delete a project | 409 while a run is running. Otherwise deletes everything in it, including queued runs and reports; see below |

**Deleting a project**
1. Set `deletingAt` with `findOneAndUpdate({ _id, owner: userId }, ...)`. No match returns 404, so ownership is checked before anything changes.
2. If any of its runs is `running`, clear `deletingAt` and return 409.
3. Delete attempts, case results, runs, suites and endpoints, in that order, and the project last.

- While `deletingAt` is set, creating or changing anything in the project returns 409, and the worker cancels any run it claims there before sending.
- If deletion is interrupted, the project stays and can be deleted again.
- If deletion and a claim happen at the same moment, the user may get a 409 even though that run is then cancelled. Trying again works.
- The UI asks for confirmation and says that all reports will be removed.

**Re-running a case**
- Find the current suite, and the current scenario by `scenarioId`. Use the suite's current endpoint.
- Create a new run holding only that scenario, with its own full snapshot (section 3) and `retryOf: { run, caseResult }`.
- The original run, case and attempts aren't touched. The link is stored only on the new run.
- Return 409 with a clear message if the original run hasn't finished, the suite or scenario no longer exists, the scenario is disabled, the endpoint is inactive, or the endpoint needs new credentials (section 25).
- The normal limits apply, including the queued-run limit.
- If `suiteVersion` differs from the original, the UI says the suite was edited in between, so the two reports aren't read as a like-for-like comparison.

**Reason.** The user has usually just fixed something, so current settings are what they want to test. The new snapshot records exactly what was used. The deletion mark closes the race with the worker, and deleting the project last means an interrupted delete can simply be repeated. Neither needs transactions.

**Required tests**
- A cancel and a claim at the same moment: exactly one wins, and a cancelled run sends nothing.
- After editing the scenario and the endpoint, a re-run uses the new values, and the original run, case and attempts are unchanged.
- Each 409 case above.
- Deleting a project removes all of its records and nobody else's.
- Deleting another user's project returns 404 and changes nothing.
- Deleting a project with a running run returns 409 and removes nothing.
- Racing a delete against a claim never sends a request for a deleted project.
- An interrupted delete can be repeated.

## 16. Immutable reports

**Verified issue (genuine).** The brief wants old reports to keep their meaning, but nothing in its design prevents later writes.

**Evidence**
- Tested: Mongoose's `immutable: true` ignored a `$set` of a whole field, but **allowed** `$set: { 'scenarios.0.name': ... }` and `$push` on the same field. It can't be the main protection.
- Tested: finishing a run with a filter on `status: 'running'` and `claimToken` matched once. A second attempt matched nothing.

**Final decision**
- Only the run service writes to `TestRun`. Every update filters on `queued` or `running`, so a finished run can't match.
- Case results and attempts are inserted once and never updated. No API route edits a run, case or attempt.
- The worker checks its own lease before each send and each save, and stops if it has expired.
- The final write sets the status, summary and completion time, and removes `execution`, in one operation.
- Keep `immutable: true` on snapshot fields as a second layer.
- "Immutable" means never edited. Deleting the whole project is the one way to remove its reports.

**Reason.** A filter in the database query holds no matter which code path runs. One small gap remains: a worker that pauses between its lease check and its save could still insert a late case or attempt. That needs a long pause at exactly that point, and a second worker closing the run in the meantime, so it is accepted for a single-process MVP.

**Required tests**
- After a run finishes, cancelling, finishing again and crash recovery all leave the run, its cases and its attempts identical.
- Editing or deleting the suite, or editing the endpoint, leaves old reports identical.
- A worker whose lease has expired saves nothing more.

---

## 17. Connection test

**Verified issue (genuine, from CodeZero finding 11).** `POST /api/endpoints/:endpointId/test-connection` sends a request outside the worker, and the brief doesn't say which protections apply.

**Evidence.** Brief L403 lists the route and L601 only asks for a bounded timeout. L651 says network requests belong in the worker. Without rules, this route could get around the URL checks, limits and redaction.

**Final decision**
- Call the same delivery service as the worker, so the URL policy, IP pinning, header rules, timeout, response limit and redaction are identical.
- Send exactly one `POST` with event type `hookbench.ping`, signed if the endpoint has a secret. Never retry.
- Run it inside the API request. The endpoint's timeout applies, and the whole request never takes longer than 10 seconds, including DNS.
- Return the outcome, status, latency and error category. Don't store it, and don't call it passed or failed.
- Return 409 if the endpoint is inactive, needs credentials or has a running run, or if its project is being deleted.
- Read the URL, flags and encrypted credentials in one query (section 25).
- Limit it to 5 per minute per user and 10 per minute per destination, with at most 5 running at once (section 27).

**Reason.** Sharing one delivery service means there is only one place to get security right. A single short request is a reasonable exception to the worker rule, because the user is waiting for the answer and a queued run would be more complex.

**Required tests**
- A blocked address is refused exactly as it is in a run, and nothing is sent.
- A slow receiver gives a timeout result within the limit.
- The response contains no secret or header value.
- Another user's endpoint returns 404, the sixth request in a minute returns 429, and each 409 case is covered.

## 18. Serving the built client

**Verified issue (genuine, from CodeZero finding 13).** `npm run build` creates the React app, but nothing serves it in production.

**Evidence.** `server/src` has no static file or CORS setup, and `/api` calls work in development only through the proxy in `client/vite.config.js`. Brief L656 requires the production build and start command to be tested.

**Final decision**
- In production, Express serves `client/dist` from the same origin as the API, so no CORS setup is needed.
- Order: API routes, JSON 404 for unknown `/api` paths, static files, then `index.html` for other GET requests.
- `server.js` passes the folder to `createApp`. If `NODE_ENV` is `production` and the build is missing, the server exits with a clear message.
- Added in Phase 6:
  - Files in `/assets` have a hash in their name and are cached for a year. The page itself is checked every time. API answers are sent with `no-store`.
  - The `upgrade-insecure-requests` rule that Helmet adds is off. Tested in Edge: with it, a page opened over plain HTTP under a name other than `localhost` stays empty, because its script is requested over HTTPS.
  - `TRUSTED_PROXIES` says how many reverse proxies stand in front of the server. The default is 0. Otherwise anybody could get around the login limit by sending an `X-Forwarded-For` header.

**Reason.** One process and one address are the simplest thing to deploy and explain. Tested with the Phase 0 build on Express 5: page links such as `/runs/123` returned the app, scripts had the right type, and `/api/nope` returned a JSON 404, not the page.

**Required tests**
- A page link returns the app, and an unknown `/api` path returns JSON 404.
- Starting in production mode without a build fails clearly.
- Before submission: `npm ci`, `npm run build` and `npm start` work from a fresh clone.

## 19. Configuration in tests and CI

**Verified issue (genuine as a future risk, from CodeZero finding 14).** `env.js` ends the process when a required variable is missing. Phase 1 code will need `JWT_SECRET`, so tests will start to load it.

**Evidence.** Today only `server.js` imports `env.js`, so the existing tests pass without variables. Tested: a test file importing it with none set failed with `MONGODB_URI: is required`. This would be easy to miss locally, where `server/.env` exists, and would appear only in CI.

**Final decision**
- Add `server/tests/setup.js`, which sets `NODE_ENV=test` and fixed, obviously fake values for every required variable.
- Change the test script to `node --import ./tests/setup.js --test`.
- The fake `MONGODB_URI` points to an unusable port. Tests connect only to their own in-memory MongoDB, never to the database in `server/.env`.
- Don't add defaults for secrets in `env.js`, and don't put real secrets in CI.

**Reason.** Local and CI runs then use the same values, and missing settings still stop the real server. Tested on Node 22.12.0 and 25.9.0.

**Required tests**
- The suite passes with no `server/.env` file and no variables set.
- The server still exits when a required variable is missing.

## 20. Signing and real providers

**Verified issue (needs clarification, from CodeZero finding 15).** A receiver written for Stripe or GitHub may reject HookBench's valid delivery, because it expects that provider's own signature.

**Evidence.** Brief L123 fixes the header as `X-HookBench-Signature`, L125 notes that providers differ, and L794 excludes real provider integrations. The following is from the providers' published schemes and wasn't tested here: GitHub signs the raw body with HMAC-SHA256 and sends it in `X-Hub-Signature-256`. Stripe signs a timestamp together with the body and uses its own header format.

**Final decision (owner)**
- Use generic HMAC-SHA256 signing. Each endpoint configures its **secret** and its **signature header name**.
- `signatureHeader` defaults to `X-HookBench-Signature`. It must be a valid header name, and can't be a forbidden header (section 7) or any other `X-HookBench-*` name.
- The rest is fixed: the value is `sha256=<hex digest>`, calculated over the exact raw body.
- The run snapshot stores the header name. Invalid-signature, missing-signature and masking rules all apply to the configured name.
- No provider adapters, timestamps or presets in the MVP. The README and the endpoint form must say that HookBench doesn't reproduce provider-specific signatures, and that Stripe's scheme isn't supported.

**Reason.** A header name is one small field that suits receivers with their own naming. Provider schemes differ in what they sign, not only in the header, so supporting them properly means separate adapters. Setting the name GitHub uses may work with a simple receiver, but it isn't tested or claimed as GitHub support.

**Required tests**
- The signature matches the documented scheme, checked by separate code in the mock receiver, with the default and a custom header name.
- Invalid and missing signature scenarios use the configured name.
- A forbidden or reserved name is rejected, and a custom header can't reuse the signature header's name.
- The signature is masked in stored previews when the name is customised.

---

## 21. Checked and found not to be a problem

| Concern | Finding |
|---|---|
| Two workers could claim the same run | No. The single `findOneAndUpdate` is atomic (section 10) |
| Payload keys such as `$set` or `x.y` break MongoDB storage | Not on MongoDB 8; they were stored unchanged. Storing a string makes this irrelevant anyway |
| A full snapshot could exceed MongoDB's 16 MB document limit | No. Payloads are limited to 256 KB per suite |
| The brief lists both 403 and 404 for access problems | No conflict. Its own 404 entry covers records outside the user's ownership |
| Checking ownership through `Project` needs a full collection scan | No. Both the project lookup and the run list use an index |
| Phase 0 code conflicts with these decisions | No. It only needs additions (section 22) |

## 22. Effect on existing Phase 0 files

The Phase 1 rows are done. Later phases will change:

| File | Addition | Phase |
|---|---|---|
| `server/src/config/env.js`, `server/.env.example` | `JWT_SECRET` | 1 |
| `server/package.json`, new `server/tests/setup.js` | Test setup file (section 19) | 1 |
| `server/src/app.js` | JSON parsing, ready check, routes, 404 and error handlers | 1 |
| `server/src/server.js` | Wait for indexes, mark ready | 1 |
| `server/src/config/env.js`, `server/.env.example`, `server/tests/setup.js` | `ENCRYPTION_KEY`, `HOST`, `DEV_ALLOWED_TARGET_ORIGIN`, `BLOCKED_TARGET_RANGES` | 2 |
| `server/src/server.js`, `client/vite.config.js` | Listen on `HOST`; point the proxy at `127.0.0.1` | 2 |
| `server/src/models/WebhookEndpoint.js` | Replace `url` with `encryptedUrl` and `origin`; add `version` | 2 |
| `server/src/models/TestRun.js` | Replace `displayUrl` with `origin`, and `execution.url` with `execution.encryptedUrl` | 2 |
| `server/src/middleware/errors.js` | Stop logging raw error objects (section 26) | 2 |
| `server/src/services/access.service.js` | Ownership rule for endpoints | 2 |
| `server/tests/models.test.js`, `projects.test.js`, `errors.test.js` | Use the new fields; expect a safe log entry instead of the raw message | 2 |
| `server/package.json` | `undici@7`, `ipaddr.js@2` | 2 |
| `server/src/server.js` | Start the worker, handle shutdown | 4 |
| `server/src/app.js`, `server/src/server.js` | Serve the built client (section 18) | 6 |

## 23. Owner decisions

All open questions are settled, including those raised by revision 5.

| Decision | Section |
|---|---|
| A normal timeout is failed. An expected timeout in a timeout scenario is passed. DNS failures are inconclusive | 13 |
| A retry scenario that never needed a retry is inconclusive | 13 |
| Retry scenarios must include a failure and then a recovery | 13 |
| Only queued runs can be cancelled; run time is limited | 14, 15 |
| A re-run uses current endpoint and suite settings, in a new linked run | 15 |
| Deleting a project deletes everything in it, but not while a run is running | 15 |
| Old reports are never changed | 16 |
| Header values are encrypted, masked, and re-entered to change | 7 |
| **Any** URL change clears the secret and custom headers, needs new confirmation, and blocks runs until credentials are entered. This replaces the earlier rule, which applied only to origin changes | 25 |
| Every endpoint update checks a version; a stale one returns 409 | 25 |
| The complete URL is encrypted and only shown masked | 7 |
| The encryption key, tag length, AAD and fail-closed rules | 7 |
| Redact before cutting; allowlist response headers; log safe codes only | 26 |
| Rate limits per user, endpoint and destination, and a limit on outbound requests | 27 |
| Extra blocked addresses, a resolver with a time limit, and list-style lookup results | 4 |
| Mock receiver limits and loopback binding | 5 |
| New runs are limited to 20 per minute per destination, across all users | 27 |
| URL paths and queries are always hidden in responses and logs | 7 |
| Blocked and unresolved destinations give the same client-facing error and the same report reason | 4, 13 |
| The API listens on `127.0.0.1` unless `HOST` is set | 5 |
| Revision 5 is approved for Phases 2 to 7 | All |
| `undici` and `ipaddr.js` may be added, with connection-time checks and pinning | 4 |
| Ownership goes through `Project`, without copied owner fields | 6 |
| Case results and attempts stay in separate collections | 8 |
| The connection test runs in the API request: one attempt, 10 seconds at most, 5 per minute per user, through the same delivery service | 17 |
| Signing is generic HMAC-SHA256 with a configurable secret and header name; no provider adapters | 20 |
| The design is approved for Phase 1 | All |

**Details added while applying these decisions**

1. An expected timeout passes only if the connection was made; otherwise it is inconclusive (section 13).
2. After a URL change, the user can state that the new URL needs no credentials, so the endpoint isn't blocked forever (section 25).
3. Deleting a project also removes its queued runs. Only a running run blocks deletion (section 15).

## 24. Assignment requirements check

**The original Frigga assignment email isn't in this project, so it hasn't been checked.** This table uses the requirements as the brief restates them. The owner should compare it with the original email.

| Requirement in the brief | Plan | Status |
|---|---|---|
| Small, functional MERN application for a practical problem (L11) | MongoDB, Express, React, Node | Done |
| Implementation and maintainability (L11) | Routes, controllers, services and models kept separate | Done |
| Testing (L11, section 10) | Required tests listed in every decision here | Done, see [QA_REPORT.md](QA_REPORT.md) |
| Genuine Code0 use, 15% of the assessment, 3 to 5 activities with screenshots (L712, L784) | `docs/code0/` | 5 activities recorded, screenshots missing |
| Documentation, README (L11, section 13) | Phase 7 | Done |
| Independent understanding (L11, section 15) | This document explains each decision | Owner to prepare |
| Public GitHub repository, no secrets committed (L777-778) | `.env` is ignored; only fake test values are committed | Not published |
| Submitted within 72 hours (L786) | Seven phases in brief section 12 | Owner to track; the start time isn't recorded |

Nothing in the approved design conflicts with the brief's scope. It departs from the brief's text in these places, each explained in its section: exact payload strings instead of objects (2), the `undici` package's `fetch` (4), required crash recovery (11), no expiry index (9) and a configurable signature header (20).

---

# Phase 2 security review

## 25. Endpoint updates

**Verified issue (genuine, critical).** Two updates at the same time can send old credentials to a new host, and revision 4 contradicted itself on whether stored header values survive a URL change.

**Evidence**
- Tested on the Phase 1 model: one update changed the URL and cleared the credentials, and a stale one then wrote the old values back. The result was the new URL, the old secret, the old header and `credentialsRequired: false`.
- Tested: with a version in the filter, the stale write matched nothing.
- Tested: filtering on the old URL isn't enough. If the URL changes away and back, that filter matches again, while the version doesn't.
- Revision 4 said that a header without a value keeps its stored one, and also that an origin change removes all headers. An edit form could send both at once.

**Final decision**
- Add `version`, starting at 1. Every update must send the version it was based on, and increases it. A missing version returns 400; an old one returns 409.
- Each update is one `findOneAndUpdate` filtered on `_id`, owned project and `version`. DNS checks happen before it, so a slow check can't hide a change.
- Runs, re-runs and connection tests read `encryptedUrl`, `origin`, `active`, `credentialsRequired`, `signatureHeader` and the encrypted credentials in **one query**. They never load the endpoint and its credentials separately.

**What an update does**

| Update | Result |
|---|---|
| URL not changed, header sent without a value | Keeps the stored value |
| URL not changed, header left out of the list | Removes it |
| URL not changed, `signingSecret` left out / `null` | Keeps it / removes it |
| **Any URL change** | Needs `authorisationConfirmed: true`, otherwise 400. Removes the stored secret and all headers in the same write |
| URL changed and a header has no value | 400; nothing changes. Stored values are never reused |
| URL changed with new credentials in the same request | Saves them, encrypted for the new origin |

- URLs are compared after `new URL()` normalises them, so adding `:443` isn't a change, but a different path or query is. If the stored URL can't be decrypted, any submitted URL counts as a change.
- `credentialsRequired` becomes true if the URL changes on an endpoint that had credentials or was already blocked. A second URL change can't clear it.
- It becomes false only when one request contains both `signingSecret` and `headers`. Either can be empty (`null` or `[]`), which states that none is needed and removes anything stored.
- While it is true, runs, re-runs and connection tests return 409 with the code `credentials_required`.

**Reason.** A version catches every kind of stale write, including two people editing headers. Applying the URL rule to any change is stricter than an origin rule, and right for shared hosts, where another path can belong to someone else.

**Required tests**
- Pause a header update after its read, complete a URL change, then resume: 409 and no stored credentials.
- Two updates from the same version: one succeeds and one gets 409.
- Change the path only: credentials are cleared, confirmation is required and runs are blocked. Adding `:443` changes nothing.
- Change the URL and send a header without a value: 400, endpoint unchanged.
- Change the URL twice before entering credentials: still blocked.
- State that no credentials are needed: unblocked, and nothing remains stored.
- Change the URL while a run or connection test is being created: it uses the old pair or the new pair, never a mix.
- Another user's endpoint returns 404 for reading, updating, deleting, testing and running.

## 26. Redaction and safe logging

**Verified issue (genuine, critical).** Receivers can echo credentials back, and errors can contain them. Revision 4 replaced only exact matches in the response body.

**Evidence**
- Tested: cutting the body at 8 KiB first left most of a secret visible at the cut.
- Tested: an `undici` 7.30.5 error for an invalid header value contains that value, and an invalid-URL error contains the URL. `server/src/middleware/errors.js:28` logs the whole error object.
- `DeliveryAttempt.responseHeadersRedacted` and `TestCaseResult.assertionResults.actual` had no rule for what may be stored.
- Tested: a first prototype used one regular expression covering every encoding. Crafted text kept it busy for over a minute, which would freeze the server. The design below took about 40 ms at the limits in section 7.

**Final decision: redaction**
- Order: read up to 32 KiB, evaluate assertions on the raw data in memory, redact, cut to 8 KiB, store. Raw data is never stored or logged.
- Values to hide: the signing secret, the signature, every custom header value, the full URL, its path with query, each query value, and path segments of 16 characters or more. For a value such as `Bearer abc`, also hide the part after the scheme, and for `Basic`, the decoded text and password.
- Find them as plain text, in JSON-escaped form and in URL-encoded form, also with one of these inside the other (added in Phase 6). Decode the text once for each form, then use a search whose time grows in line with the text size (KMP). Don't build regular expressions from secrets.
- If the body was cut at 32 KiB, discard its last part, 18 times the longest value (6 before Phase 6), so half a secret can't remain at the end.
- Don't search bodies for values shorter than 6 characters. Replacing `1` everywhere would make previews useless. They are still masked in the stored request headers.
- Apply the same function to the request body preview, response body, stored response headers, and the `expected` and `actual` values of assertions. Cut `actual` to 256 characters afterwards.

**Final decision: response headers.** Store only `Content-Type`, `Content-Length`, `Date`, `Retry-After` and `Location`, with `Location` reduced to its origin. A header assertion can check any other header except `Set-Cookie`, and stores only its redacted `actual`.

**Final decision: logging**
- Validate URLs and header values with Zod first, so library errors are rare.
- The delivery, DNS, URL and encryption code turns every error into a fixed code, such as `TIMEOUT` or `TLS_ERROR`, and drops the original error and its `cause`.
- The central error handler logs the method, route, error name, code and stack positions. It never logs the message, `cause` or other properties.
- Logs may include endpoint, run and user IDs. They never include URLs, paths of target URLs, headers, payloads or secrets.

**Reason.** Assertions need real data and reports must not keep it, so redaction sits exactly between the two. A fixed code can't contain a secret, while an error message can.

**Required tests**
- A receiver echoes a token in full, without `Bearer`, JSON-escaped, URL-encoded, in a header, in `Location` and in JSON, with assertions on each. The token appears nowhere in the stored attempt or case result.
- A secret across the 8 KiB cut, and another across the 32 KiB limit, leave no fragment.
- Hostile text and header values at the maximum size are processed in under one second.
- A one-character header value doesn't change the body preview.
- Headers outside the allowlist aren't stored, and an assertion on `Set-Cookie` is rejected.
- Force a failure in each step with a marker value in the URL, a header and the secret. Captured logs never contain it.

## 27. Rate limits and concurrency

**Verified issue (genuine).** Brief L471 requires limits on run creation per user and per endpoint. Revision 4 had only a cap of 5 queued runs, which refills as they finish, and nothing limited traffic to one destination.

**Evidence.** The only limiter in the code covers login by IP address (`server/src/middleware/rateLimits.js`). Saving an endpoint also triggers DNS lookups, with no limit at all.

**Final decision**

| Action | Per user | Per endpoint | Per destination, all users |
|---|---|---|---|
| Connection test | 5 per minute | - | 10 per minute |
| New run, including re-runs | 10 per minute | 10 per minute | 20 per minute |
| Creating an endpoint or changing its URL | 20 per minute | - | - |

- A destination is the hostname, ignoring the port and letter case, so different ports, paths or endpoints share one limit. Runs and connection tests have separate counters.
- Check in this order: login, user limit, validation, ownership, then endpoint and destination limits. Another user's endpoint returns 404 without using up its destination limit.
- Rejected requests also count. Every 429 has the same message and a `Retry-After` header.
- Keys use the user ID, not the IP address. Use the installed `express-rate-limit`.

**Outbound requests.** At most 10 at once for the whole process: 5 for the worker and 5 for connection tests. One user can have at most 2 connection tests running, so nobody can take every place. Anything above these limits gets 429 at once and isn't queued. Because each side has its own share, users can't block the worker by testing connections. At most 10 save-time DNS lookups run at once, and 2 per user.

**Reason.** The destination limit is higher than the user limit on purpose. If they were equal, one user could use up a host's limit and block everyone else who tests it.

**Required tests**
- The sixth connection test and the eleventh new run in a minute return 429, even when each run finishes at once. Re-runs count.
- Two users testing one host share its limit, and so do two endpoints or two ports on it.
- Another user's endpoint returns 404 and doesn't use the destination limit.
- The third simultaneous connection test of one user returns 429 while another user's works. So does the sixth in total, and the worker still sends.
- Never more than 10 outbound requests are open at once.
- Limits reset after a minute, tested with a controlled clock.

## 28. Security review findings

**Source.** Frigga Code0 reviewed revision 4 and commit `ee5e88d`. Its Security Reviewer agent made an independent second pass. Both outputs were read in full from the owner's local session log. Each claim was then checked against the design, the code or a test.

**Result.** All 12 Security Reviewer findings are genuine. There are no false positives. The reviewer ran no code, so the claims it marked as unverified were tested here.

| # | Severity | Security Reviewer finding | Independent check | Section |
|---|---|---|---|---|
| 1 | High | Concurrent updates can pair old credentials with a new origin | Reproduced on the Phase 1 model | 25 |
| 2 | High | "Keep the stored header value" contradicts "clear on origin change" | Confirmed in revision 4, section 7 | 25 |
| 3 | Medium | Response headers and assertion values aren't redacted | Confirmed in both models | 26 |
| 4 | Medium | Exact matching misses common echoes | Confirmed. The obvious regular-expression fix is itself unsafe | 26 |
| 5 | Medium | Invalid header values can reach the logs | Confirmed on `undici` 7.30.5, which the reviewer couldn't test | 7, 26 |
| 6 | Medium | `ENCRYPTION_KEY` has no format | Confirmed. One typo gave a 10-byte key | 7 |
| 7 | Medium | Ciphertext isn't bound to its context, and the tag length isn't fixed | Confirmed, including the 4-byte tag | 7 |
| 8 | Medium | Decryption failure and key changes are undefined | Confirmed | 7 |
| 9 | Medium | Saving an endpoint triggers unlimited DNS lookups | Confirmed. The thread-pool problem goes away with the new resolver | 4, 27 |
| 10 | Medium | The run rate limit doesn't exist | Confirmed at L471 | 27 |
| 11 | Low | URL tokens are stored in plain text | Confirmed in both models | 7 |
| 12 | Low | A public address isn't always external | Confirmed for `168.63.129.16` | 4 |

Its two wording conflicts are also settled in section 25: confirmation is needed on any URL change, and a second change can't clear `credentialsRequired`.

**Further findings from the main Code0 review**

| Finding | Check | Section |
|---|---|---|
| `lookup` must return a list | Tested | 4 |
| `dns.lookup` can't be cancelled; use `Resolver` | `Resolver` tested. Code0 hadn't tested it | 4 |
| Block HookBench's own hostname | Covered by blocking its own addresses and `BLOCKED_TARGET_RANGES` | 4 |
| The API listens on every network interface | Confirmed in `server.js` | 5 |
| The allowed origin could be HookBench's or MongoDB's port | Confirmed | 5 |
| `timingSafeEqual` throws on different lengths | Tested | 5 |
| Mock receiver has no limits | Confirmed | 5 |
| No limits on header count, size or URL length | Confirmed at L600 | 4, 7 |
| Block `Expect` and `Content-Encoding` | Tested | 7 |
| Very short values garble previews | Confirmed | 26 |
| Add destination and concurrency limits, keyed by user ID | Confirmed | 27 |

**Where the two Code0 reviews differed**
- The main review first suggested filtering updates on the old URL. The version field is better, as the test in section 25 shows. Code0 changed its own advice to this too.
- The main review first suggested confirming authorisation only on origin changes, and masking only the query string. The owner chose the stricter options: any URL change, and encrypting the whole URL.

## 29. Before Phase 2

**Conflicts with the assignment brief**

| Brief | Design | Why |
|---|---|---|
| L259 stores `url` as plain text | `encryptedUrl` and `origin` | Owner decision |
| L169 shows the endpoint's configuration | The path and query are never shown, so users must retype the URL to change it | Follows from encrypting it |
| L109 uses Node's `fetch` | `fetch` from the `undici` package | Needed for IP pinning (section 4) |
| L452 says to log error details internally | Logs have codes and stack positions, but no messages | Messages can contain secrets |

Limits on runs (L471), redaction (L472, L647), a safe subset of response headers (L110) and the loopback-only mock receiver (L543) now match the brief more closely than revision 4 did.

**Dependencies on the supported Node versions (22.12 or newer)**

| Package | Version | Needs Node | Tested on |
|---|---|---|---|
| `undici` (new) | 7.30.5 | 20.18.1 | 22.12.0, 22.24.0, 25.9.0 |
| `ipaddr.js` (new) | 2.5.0 | 10 | Same |
| `express-rate-limit` (installed) | 8.7.6 | 16 | 22.12.0 and 25.9.0, in the Phase 1 tests |
| Built-in `crypto` and `dns.promises.Resolver` | - | - | 22.12.0, 22.24.0, 25.9.0 |

`npm audit` reported no known vulnerabilities for the two new packages. Nothing else needs to be installed. Node 20 isn't supported, because the installed `helmet` 9 and `concurrently` 10 need Node 22.

**Remaining limitations**
- **Counters are kept in memory.** Rate limits reset on restart and apply to one server process.
- **Destination limits work by hostname.** Someone with many hostnames for one server can get around them. Counting by IP address was considered and rejected, because unrelated sites often share one. A busy shared host can also reach its limit because of other users.
- **The per-endpoint run limit can't be reached first**, because an endpoint has one owner and the user limit is also 10. It is kept for L471, and matters if the two values ever differ.
- **Hostnames stay readable in the database**, so a token in a subdomain isn't protected.
- **Payloads aren't encrypted.** The UI should say not to put real secrets in them.
- **Redaction can't catch everything**, such as a value that is hashed, reversed, split, encoded more than twice or shorter than 6 characters.
- **Timing may still hint** whether a hostname is private or nonexistent, even with identical messages.
- **One encryption key, no rotation.** Anyone with both the key and the database can read everything.
- **Own public address.** Behind a router, it must be added to `BLOCKED_TARGET_RANGES` by hand.
- **Checks inside the app don't replace outbound firewall rules.**

**Confirmed by the owner:** the limit of 20 new runs per minute per destination, always hiding the URL path, one shared reason for blocked and nonexistent destinations, and `HOST` defaulting to `127.0.0.1`.
