# Code0 activity 03: endpoint implementation security review

| | |
|---|---|
| **Tool** | Frigga Code0 (CodeZero), VS Code, working as its Security Reviewer agent |
| **Started** | 2026-12-19T23:46:49.174Z (UTC), from the session log |
| **Finished** | 2026-12-19T23:58:25.693Z (UTC) |
| **Task** | Review the finished Phase 2 code, not the design |
| **Project state** | Commit `b633349`, 105 tests passing |
| **Files changed by Code0** | None |

## Exact prompt

> Review the implemented endpoint management code in this project for security problems.
> 
> This is a CODE REVIEW of commit `b633349`, NOT a design review.
> 
> Read these files:
> 
> - server/src/utils/safeUrl.js
> - server/src/services/endpoint.service.js
> - server/src/services/encryption.service.js
> - server/src/services/delivery.service.js
> - server/src/services/access.service.js
> - server/src/routes/endpoint.routes.js
> - server/src/middleware/rateLimits.js
> - server/src/middleware/errors.js
> - server/src/validation/endpoint.schemas.js
> - server/src/config/env.js
> - server/scripts/mock-receiver.js
> - server/tests/endpoints.test.js
> - server/tests/safeUrl.test.js
> - server/tests/delivery.test.js
> - server/tests/encryption.test.js
> 
> Compare the actual implementation with sections 4, 5, 7, 17, 25, 26 and 27 of `docs/DESIGN_DECISIONS.md`.
> 
> Check for:
> 
> 1. Ways to bypass SSRF checks, including the DNS fallback in resolveHostname.
> 2. Ways to send old credentials to a new URL or access another user's endpoint.
> 3. Encryption and AES-256-GCM implementation mistakes.
> 4. Secrets that could leak into API responses, logs or error messages.
> 5. Ways to bypass user, endpoint or destination rate limits.
> 6. Important security and edge cases missing from automated tests.
> 
> For every finding provide:
> 
> - Severity: Critical / High / Medium / Low.
> - Exact file and line number.
> - Concrete reproduction scenario.
> - Whether the issue is confirmed or only suspected.
> - Suggested fix.
> - Recommended regression test.
> 
> Also identify good security practices already implemented.
> 
> Important instructions:
> 
> - Inspect the actual committed implementation, not just the design document.
> - Do not blindly trust existing test results.
> - Do not invent vulnerabilities.
> - Do not modify, create, delete or overwrite any project files.
> - Do not run destructive commands.
> - Do not expose actual credentials or secrets in your report.
> - Clearly distinguish confirmed vulnerabilities from theoretical concerns.
> 
> Provide a structured security audit report with an executive summary and prioritised findings.

## Outcome

Code0 found no critical or high problems, 1 medium and 7 low. Each one was checked against the code before anything was changed. Seven were reproduced as bugs and fixed. The other was already a documented limitation.

| # | Finding | Check | Result |
|---|---|---|---|
| 1 | One user can take every connection test place | Reproduced: a second user got 429 | Fixed: at most 2 at once per user, also for URL checks |
| 2 | A signature header named `__proto__` sends unsigned requests | Reproduced: no signature arrived | Fixed: headers are built as a list, and the name is refused |
| 3 | System DNS lookups escape the limit | Reproduced: 30 were still running | Fixed: at most 10 unfinished, and one per hostname |
| 4 | Several hostnames for one server avoid the destination limit | Known limitation | **Not changed**, see below |
| 5 | Some blocked ranges are silently ignored | Reproduced | Fixed: converted to IPv4, or refused at startup |
| 6 | The 50-endpoint limit can be exceeded | Reproduced: 59 endpoints | Fixed with a second count after saving. Also applied to projects, which had the same problem |
| 7 | One request can crash the mock receiver | Reproduced: exit code 1 | Fixed: answers 400 |
| 8 | Some saved URLs can never be used | Reproduced: 522 characters became 3,022 | Fixed: length is checked after encoding |

**Two theoretical concerns were also fixed:** errors raised after a response has started no longer reach Express's own logging, and a DNS answer that arrives after the timeout no longer opens a connection. The third, redacting responses before storing them, is part of Phase 4.

**Test gaps:** all six were closed. Tests now also force a failure at five different steps and check that no secret is logged or returned, and CI can no longer skip the certificate test. Breaking each fix on purpose made a test fail.

**What was not accepted**
- **Finding 4, counting by IP address.** Many unrelated sites share one address behind services such as Cloudflare, so strangers would use up each other's limit. The limit per user still applies.
- **Finding 6, an atomic counter on the project.** It would have to stay correct through every delete and crash. Counting again after saving never exceeds the limit either. Its cost is that a burst right at the limit may be refused and need another try, so the result can be below 50 rather than exactly 50.

**My part:** I had Code0 review the finished code at commit `b633349`, after it had reviewed only the design in activity 2. This second review found 7 real bugs that the passing tests had missed.

The checks in this file were automated, with a separate AI coding assistant. I did not repeat them by hand.

## Screenshot

![Code0 reports 8 findings in the endpoint code](screenshots/activity-03.png)

Taken from the original Code0 session in VS Code and cropped to the CodeZero panel.

## Original output

Everything below is Code0's answer, copied unchanged from the session log.

---

# Security audit: endpoint management at `b633349`

## Executive summary

**Overall risk: low. I found no critical or high vulnerabilities.** I found no way to reach a private address, send old credentials to a new URL, or access another user's endpoint.

| Severity | Count | Summary |
|---|---|---|
| Critical / High | 0 | - |
| Medium | 1 | One user can block connection tests for everyone |
| Low | 7 | One sends unsigned requests; the rest affect limits, configuration and the demo receiver |

**How I checked:**
- I read the code, sections 4, 5, 7, 17 and 25–27 of the design, and the supporting files.
- All 105 existing tests pass.
- I attacked the app locally, using an in-memory database.
- I disabled protections in memory to see whether the tests noticed.

I tested only on Node 25.9.0, and the project files are unchanged.

## Findings

### 1. Medium: one user can block connection tests for everyone
- **Where:** `endpoint.service.js:23` and `:282`; `endpoint.routes.js:17`
- **Status:** Confirmed
- **Reproduction:** User A started five tests at once against a slow receiver, which the 5-per-minute limit allows. User B's first test got 429. The slots stayed full for 9.5 seconds. About seven accounts taking turns could block the feature continuously.
- **Fix:** allow one or two running tests per user, within the global limit of five. The 10 URL-check slots (`:22`) have the same weakness.
- **Regression test:** A starts five slow tests; B's test still succeeds.

### 2. Low: a signature header named `__proto__` sends unsigned requests
- **Where:** `delivery.service.js:30-41`; allowed by `endpoint.schemas.js:34`
- **Status:** Confirmed
- **Reproduction:** I saved an endpoint with a secret and `signatureHeader: "__proto__"`. The API reported `hasSecret: true`, but the request arrived with no signature. JavaScript ignores that assignment on a normal object. From the code, a custom header with this name is dropped the same way.
- **Impact:** users can only do this to their own endpoint, but section 7 says never to send unsigned when a secret exists.
- **Fix:** build headers with `Object.create(null)` or a list of pairs, and reject the name.
- **Regression test:** the name is rejected as both a signature and a custom header.

### 3. Low: the system DNS fallback escapes the concurrency limit
- **Where:** `safeUrl.js:39-44` and `:53-56`
- **Status:** The escape is confirmed with a simulated stuck lookup. The slowdown for other users is suspected.
- **Reproduction:** three rounds of 10 lookups all returned on time, but 30 system lookups were still running. The slot is released at the timeout, while the lookup continues.
- **Scope:** this is **not an SSRF bypass**, because fallback answers get the same address checks. It matters only when the fallback is active. That is likely on this machine, where Node's resolver points to loopback. Section 4 accepts that these lookups can't be cancelled.
- **Fix:** cap outstanding system lookups separately and release each place only when the lookup finishes. Use Node 22 for deployment.
- **Regression test:** with lookups that never finish, the number outstanding never exceeds the cap.

### 4. Low: several hostnames for one server avoid the destination limit
- **Where:** `rateLimits.js:37`
- **Status:** Confirmed, and already listed as a limitation in the design
- **Reproduction:** after one hostname reached its limit, a second hostname with the same IP address was still accepted. Each account is still limited to 5 tests per minute.
- **Fix:** also count by resolved IP address. This matters more in Phase 4, when one run can send 50 requests.
- **Regression test:** two names for one address share a limit.

### 5. Low: some blocked ranges are silently ignored
- **Where:** `env.js:20-27`; `safeUrl.js:73-75`
- **Status:** Confirmed
- **Reproduction:** blocking `::ffff:93.184.215.14/128` still allowed `93.184.215.14`. Targets are converted to IPv4, but configured ranges aren't.
- **Fix:** convert these ranges to IPv4, or refuse to start.
- **Regression test:** the mapped form blocks the IPv4 address or stops startup.

### 6. Low: the 50-endpoint limit can be exceeded
- **Where:** `endpoint.service.js:94`
- **Status:** Confirmed
- **Reproduction:** with 49 endpoints stored, 10 simultaneous creates all succeeded, leaving 59. The save limit keeps the overshoot small.
- **Fix:** use an atomic counter on the project.
- **Regression test:** the same burst ends with exactly 50.

### 7. Low: one request can crash the mock receiver
- **Where:** `mock-receiver.js:48`
- **Status:** Confirmed
- **Reproduction:** a POST to `http://127.0.0.1:4000//` throws `Invalid URL`, and the process exits with code 1. It listens only on loopback, so this affects local demos.
- **Fix:** catch the error and return 400.
- **Regression test:** POST to `//` returns 400, and the next request works.

### 8. Low: some saved URLs can never be used
- **Where:** `safeUrl.js:103`
- **Status:** Confirmed; a reliability bug, not an attack
- **Reproduction:** a 520-character URL with accented letters grew to 3,020 characters once encoded. It saved, but every test then failed as `DESTINATION_UNAVAILABLE`.
- **Fix:** check the length of `url.href` after parsing.
- **Regression test:** that URL is rejected on save.

## Theoretical concerns
- **Error logging:** if a response has already started, `errors.js:35` passes the error to Express, which can log its full text. No current route streams a response, so I couldn't trigger it.
- **Late DNS answers:** if DNS answers after a timeout, a connection to the checked address still opens briefly. No webhook was sent.
- **Raw responses:** `sendRequest` returns unredacted headers and body. The connection test discards them, but Phase 4 must redact them before storing anything.

## Gaps in the tests
I disabled 20 protections or behaviours one at a time. The tests caught 13. One survivor, the tag-length check, is harmless because a second check covers it. The other six are real gaps:

| Not covered | Test to add |
|---|---|
| Blocking HookBench's real network addresses | Use the default policy against this machine's addresses |
| `BLOCKED_TARGET_RANGES` reaching the URL policy | Set a valid range and check it is blocked |
| Two ports sharing a destination limit (required by section 27) | Test one host on two ports |
| The cap of 10 simultaneous URL checks | The 11th returns 429 |
| The overall time limit on connection tests | Delay the database check; the total stays under 10 seconds |
| URL change during a connection test (required by section 25) | The receiver gets the old pair or the new pair, never a mix |

I tested the two-port and URL-change cases directly, and the current code handles both correctly. Section 26 also asks for log checks on a failure at each step, but only one step is tested. The certificate test is skipped without a visible failure if `openssl` is missing.

## Good practices already in place
- **SSRF:** addresses are checked at save and again at connection, the socket uses only checked addresses, and redirects aren't followed. `localhost` and all six of this machine's addresses were blocked.
- **Credentials:** the version filter stops stale updates, and URL changes clear credentials in the same write.
- **Ownership:** it is part of each database query, and other users' records look the same as missing ones.
- **Encryption:** AES-256-GCM uses random IVs, full-length tags and a strict key format. Values are bound to their endpoint, field and origin, and nothing is sent if decryption fails.
- **Leaks:** responses list allowed fields only, and logs omit error messages. Seven malformed or unreachable database addresses didn't expose the password.
- **Dependencies and secrets:** `npm audit` found no known vulnerabilities. I found no committed secrets; the one match is a fake test value.

## Recommended order
1. Fix findings 1 and 2, and add the six missing tests.
2. Fix findings 5, 7 and 8, which are small changes.
3. Settle findings 3, 4 and 6 before Phase 4 adds test runs.

**Overall risk: low. The core protections held up, and finding 1 is the main one to fix.**
