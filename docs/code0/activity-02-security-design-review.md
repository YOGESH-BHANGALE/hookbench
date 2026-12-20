# Code0 activity 02: security design review

| | |
|---|---|
| **Tool** | Frigga Code0 (CodeZero), VS Code, with its Security Reviewer agent |
| **Started** | 2026-12-19T23:01:12.303Z (UTC), from the session log |
| **Task** | Review the endpoint management design before Phase 2 |
| **Project state** | Phase 1 complete, commit `f69befa`; design revision 4 |
| **Files changed by Code0** | None |

## Exact prompt

> Review the proposed HookBench endpoint management architecture.
> 
> Focus on:
> 1. SSRF protection and safe URL validation.
> 2. DNS resolution and IP pinning.
> 3. Local mock receiver security.
> 4. AES-256-GCM secret encryption.
> 5. Sensitive custom header redaction.
> 6. Connection testing and rate limits.
> 
> Identify implementation risks and recommend test cases.
> 
> Do not modify project files.

## Outcome

- The Security Reviewer reported 12 findings. All 12 were genuine.
- The main review added 11 more points, which were also accepted.
- Code0 corrected its own earlier advice twice: how to stop the credential race, and when to ask for confirmation again.
- The findings led to design revision 5. Each one, with the check made on it, is in [DESIGN_DECISIONS.md](../DESIGN_DECISIONS.md#28-security-review-findings).

**How it was checked:** the claims were tested with scripts. That included reproducing the credential race on the Phase 1 model, and the `undici` 7 behaviour that the reviewer could not test. The project owner made the final decisions.

**My part:** I ran this review in Code0 before any endpoint code was written, and approved the security decisions that came out of it. The most important ones:

- Changing a URL removes the stored secret and header values, and needs a new confirmation.
- An outdated change to an endpoint is refused with 409.
- The complete URL is encrypted, because its path or query can contain a token.
- If a secret can't be decrypted, nothing is sent.
- Secrets are removed before a text is shortened, so no part of one is left at the cut.

The checks in this file were automated, with a separate AI coding assistant. I did not repeat them by hand.

## Screenshot

![Code0 reports four gaps in the endpoint design](screenshots/activity-02.png)

Taken from the original Code0 session in VS Code and cropped to the CodeZero panel.

## Original output

Everything below is Code0's output, copied unchanged from the session logs. There are three parts: the main review, the Security Reviewer's report, and Code0's update after reading that report.

---

<!-- Part 1: main review, 2026-12-19T23:05:11.775Z -->

# Endpoint management design review

**The approved design is sound, especially on SSRF, but settle four gaps before you build Phase 2.** They are a credential race, incomplete redaction, secrets reaching the server log, and undefined encryption key rules.

I reviewed `docs/DESIGN_DECISIONS.md` (rev 4) and the code at `ee5e88d`. Only the endpoint model exists so far. I changed no project files, and the existing 36 tests pass. "Tested" below means I reproduced the behaviour on Node 25.9.0.

I also asked the Security Reviewer agent for an independent pass, which is **still running**. I'll check its findings and add any that hold up.

## Settle before Phase 2

1. **New credentials can be paired with the wrong host (tested).** One request changes the origin and clears the credentials, while another saves a secret meant for the old origin. The endpoint ended up with the new URL, the old-origin secret and `credentialsRequired: false`.
   - **Fix:** include the URL you read in the update filter, and return 409 if nothing matches. With that filter, the bad write matched nothing.

2. **Redaction misses real cases (§7, line 321).**
   - Cutting the body at 8 KiB before redacting left 20 of a secret's 24 characters visible (tested). Redact first, and drop any partial match at the cut.
   - If `Bearer abc` is stored, a receiver that echoes only `abc` isn't caught (tested). JSON-escaped values are missed too.
   - Replacing an empty or one-character value garbles the whole preview (tested). Set a minimum length for body replacement.
   - Assertion `actual` values and response headers such as `Set-Cookie` aren't covered. Redact the first and allowlist the second.

3. **Error objects can put secrets in the server log.** An invalid header value appears in full in the error message, and an invalid-URL error contains the whole URL (both tested). `errors.js:28` logs the full error object.
   - **Fix:** validate both with Zod first, and wrap delivery errors so only a safe code is logged.

4. **Encryption rules are incomplete (§7, line 318).**
   - **Key format:** none is defined. A 64-character hex key with one typo silently decoded to 10 bytes (tested). Require exactly 32 decoded bytes at startup.
   - **Tag length:** Node accepted a 4-byte tag (tested). Set `authTagLength: 16`.
   - **Wrong or changed key:** the behaviour is undefined. Return a clear "re-enter credentials" error.

## Review by area

### 1. SSRF and URL validation
Normalisation works: `0x7f.1`, `127.1` and full-width digits all became `127.0.0.1`.

- **Medium:** `168.63.129.16`, Azure's internal platform address, isn't in `ipaddr.js` 2.5.0's special ranges, so it counts as public. Block it explicitly.
- **Medium:** saving an endpoint triggers a DNS lookup, but saves have no rate limit. Distinct "private address" and "not found" errors would also reveal internal hostnames. Use one generic message.
- **Low:** block HookBench's own public hostname, so it can't send requests to itself.

### 2. DNS and IP pinning
The design is right that pinning doesn't require `undici`; my first review was wrong on that. The separate IP-literal check is also necessary, because `lookup` was never called for one.

- **Medium:** Node calls `lookup` with `all: true` and expects an array. Returning a single address failed with `ERR_INVALID_IP_ADDRESS` (tested).
- **Medium:** the design doesn't name a resolver. `dns.lookup` can't be cancelled and uses Node's small shared thread pool, so slow DNS servers could stall other work. I'd use `dns.promises.Resolver`, which supports timeouts and cancellation. I didn't test this one.

### 3. Local mock receiver
One exact allowed origin is a good choice.

- **Medium:** `server.js:8` listens on all network interfaces. Anyone on your network could register and send requests to your allowed local origin. Bind to `127.0.0.1` in development.
- **Medium:** refuse an allowed origin that uses HookBench's own port or MongoDB's.
- **Medium:** `timingSafeEqual` throws if lengths differ (tested), so a malformed signature could crash the receiver. Check the length first.
- **Low:** cap `/slow` delays, body size and the number of event IDs `/flaky` remembers.

### 4. Secret encryption
- **Medium:** ciphertext isn't tied to its endpoint. Someone with database write access could copy another user's encrypted secret into their own endpoint and have HookBench use it. Bind it with additional authenticated data (AAD): endpoint ID, field and header name. Run snapshots still work because they store the endpoint ID.

### 5. Custom headers
Treating every value as sensitive is the right call.

- **Medium:** there are no limits on header count, name or value size, or URL length. The brief requires header size checks (line 600).
- **Medium:** also block `Expect`, which makes `fetch` fail, and `Content-Encoding`, which mislabels the body (both tested).
- **Medium:** URLs can hold tokens in the query or path, but `url` is stored in plain text. The design doesn't say whether endpoint responses mask it.

### 6. Connection test and rate limits
Sharing one delivery service is the right design.

- **Medium:** limits are per user only. Several accounts could target one host, so add a limit per destination that covers both tests and runs.
- **Medium:** cap concurrent tests across the server, since each can hold a request for 10 seconds.
- **Low:** key the limiter on the user ID after authentication, and count rejected requests too.

## Recommended tests
These are in addition to the tests the design already lists.

| Area | Test | Expected |
|---|---|---|
| Race | Change the origin while saving a secret | 409; no old secret on the new host |
| URL | `168.63.129.16`, `localhost.`, `127.1`, full-width digits | All blocked |
| DNS | Name resolving to several public addresses | Connects through the array-style lookup |
| DNS | Resolver never answers | Ends on time; other requests still work |
| Errors | Private and nonexistent hostnames | Same client message |
| Encryption | Key with a typo or wrong length | Server refuses to start |
| Encryption | 4-byte tag; ciphertext copied from another endpoint | Both fail to decrypt |
| Encryption | Key changed after saving | Clear error, no crash |
| Redaction | Secret across the 8 KiB cut; token without `Bearer` | Nothing leaks |
| Redaction | Assertion on a header that echoes the secret | Stored `actual` is masked |
| Logs | Header value with a line break; malformed URL with a token | 400; neither value is logged |
| Receiver | Missing, short and non-hex signatures | 401 each; receiver keeps running |
| Limits | Two users testing the same host | Shared destination limit returns 429 |

## Decisions for you
1. **When must users confirm authorisation again?** Section 7 (line 317) says when the origin changes, but section 8 (lines 346 and 374) says on any URL change. I'd use origin only, because a new path on the same host is the same destination.
2. **Should URLs be treated as secrets?** I'd mask the query string in responses and tell users to put tokens in headers. Encrypting the whole URL is safer but makes endpoints harder to recognise and edit.
3. **What should the destination limit be?** I'd start at 10 connection tests per minute per host, across all users, with a separate cap for runs.

---

<!-- Part 2: Security Reviewer report -->

# Endpoint management: security design review

**Overall risk: medium.** The SSRF and IP pinning core is sound. The main problems are credential handling when an endpoint is updated, redaction scope, and unspecified crypto parameters.

I'm Code-Zero, working as Security Reviewer. I read `main` at ee5e88d with a clean tree and changed nothing. I ran no code, so library claims come from source or documentation as marked. "DD" is `docs/DESIGN_DECISIONS.md`, "Brief" is `HOOKBENCH_ASSIGNMENT_AGENT_BRIEF.md`.

Each project has one owner, so most scenarios need a stolen session, a hostile or careless receiver, or access to the database or logs. Severities reflect that.

## High

### 1. Concurrent endpoint updates can pair old credentials with a new origin
- **Evidence:**
  - DD L314 and L325 claim that clearing credentials in the same write leaves "no moment" of mismatch.
  - That only holds if the old URL, read earlier, is still current at write time.
  - Suites have a version check (DD L169). Endpoints have none in the design or in `server/src/models/WebhookEndpoint.js:6-26`.
  - The save-time DNS check (DD L198-200) sits between the read and the write, which widens the window.
- **Scenario (stolen session):**
  1. Request B sends `headers:[{name:"Authorization"}]` with no value. It reads the stored ciphertext for origin X, as DD L312 allows.
  2. Request A changes the URL to the attacker's origin and clears the credentials.
  3. B then writes the old ciphertext back.
  4. The attacker confirms "needs no credentials" (DD L316), which unblocks the endpoint. The design doesn't say this also deletes stored values.
  5. A connection test sends X's token to the attacker.
- **Related risk:** `headers` and `encryptedSecret` are `select: false` (`WebhookEndpoint.js:12-13`). Code may load the endpoint, then fetch the credentials in a second query. A change in between pairs the old URL with new credentials in a run or connection test.
- **Fix:**
  - Add `version` to the endpoint. Filter every update on it, increment it, and return 409 on a mismatch.
  - Build run snapshots and connection tests from one query that returns the URL, flags and credentials together.
  - Make "needs none" also unset both credential fields.
- **Test:** Pause a valueless-header PATCH after its read, complete an origin change, then resume. Expect 409 and no stored credentials.
- **Status:** The missing version rule is confirmed. The race is inferred, not run.

### 2. "Keep the stored header value" contradicts "clear on origin change"
- **Evidence:** DD L312 says a header sent without a value keeps its stored one. DD L314 says an origin change removes all headers. DD L316 allows both in one request. No precedence is given.
- **Scenario:** An edit form normally resubmits the header list with the new URL: `{url:"https://new.example", headers:[{name:"Authorization"}]}`. Code that merges headers first sends the old token to the new host. This needs no race.
- **Fix:** State that when the origin changes, stored values are never reused, and any header without a value returns 400.
- **Test:** Send that request. Expect 400, with the endpoint unchanged.
- **Status:** The contradiction is confirmed.

## Medium

### 3. Redaction covers the response body but not response headers or assertion values
- **Evidence:**
  - DD L321 replaces echoed secrets only "in the response body".
  - The Brief asks for a "safe subset" of response headers (L110) and names `Set-Cookie` (L646). The design defines no subset.
  - `server/src/models/DeliveryAttempt.js:25` stores response headers. `server/src/models/TestCaseResult.js:16-18` stores raw `actual` values.
- **Scenario:** A receiver redirects to `Location: https://host/path/?token=abc`, echoes `Authorization` in a header, or sets a session cookie. A `header_equals` or `json_path_equals` assertion also copies an echoed token into `actual`. These go into permanent reports.
- **Fix:**
  - Store an allowlist of response headers, for example `content-type`, `content-length`, `retry-after`, `date`, and `location` without its query.
  - Evaluate assertions on raw data, then pass header values, `actual`, error text and the body through one redactor.
- **Test:** The receiver echoes the token in a header, in `Location` and in JSON, with assertions on each. The token appears nowhere in stored attempts or case results.
- **Status:** Confirmed.

### 4. Exact-match replacement misses common echoes
- **Evidence:** DD L321 says "replace any appearance". DD L207 cuts the body at 8 KiB. Neither covers order, partial matches or encodings.
- **Scenario:**
  - The stored value is `Bearer abc123` and the receiver returns `invalid token abc123`. The full value never matches, so the token is stored.
  - A token straddling the 8 KiB cut leaves its first part behind.
  - JSON-escaped, URL-encoded and decoded Basic forms also slip through.
- **Fix:**
  - Redact the full value, the part after an auth scheme, decoded Basic credentials, and the JSON- and URL-encoded forms.
  - On a truncated body, also remove any trailing text that is a prefix of a secret.
  - Skip body replacement for very short values such as `1`, which would corrupt the preview.
  - Document that other transformations can't be caught.
- **Test:** One case for each form above, including a token across byte 8192.
- **Status:** The gap is confirmed. How often receivers echo tokens is an assumption.

### 5. Unvalidated header values can put decrypted credentials in server logs
- **Evidence:**
  - DD L320 restricts header names only. No rule covers value characters, or header count and size, although Brief L600 asks for size limits.
  - undici's `Headers.append` throws `"<value>" is an invalid header value.` I confirmed this in undici 6.24.1 source (`headers.js:94-99`, `webidl.js:29-33`).
  - `server/src/middleware/errors.js:28` logs the whole error. DD L470 tells the worker to log errors too.
- **Scenario:** A user pastes a token with a line break inside it. It saves, then the connection test decrypts it, undici throws, and the plaintext token is logged.
- **Fix:**
  - At save, require valid token syntax for names and printable characters without CR, LF or NUL for values.
  - Set limits, for example 20 headers and 4 KB per value.
  - Have the delivery service convert every error to a fixed code, and never log the raw error or its `cause`.
- **Test:** Saving `"abc\ndef"` returns 400. Separately, inject such a value below validation and check that captured logs don't contain it.
- **Status:** Confirmed on undici 6. Version 7 isn't installed, so the same behaviour there is an assumption.

### 6. `ENCRYPTION_KEY` has no defined format
- **Evidence:** DD L322 and L758 say only that it is required. The nearest pattern, `JWT_SECRET` in `server/src/config/env.js:18`, checks only for 32 characters.
- **Scenario:** Copying that rule accepts a 32-character passphrase as a raw AES-256 key, or 32 hex characters worth only 128 bits. A leaked database could then be attacked offline by guessing the passphrase. `Buffer.from(x, 'hex')` also silently stops at the first bad character.
- **Fix:** Require exactly 64 hex characters (`/^[0-9a-f]{64}$/i`), decode to 32 bytes, check at startup, and document a `randomBytes(32)` command.
- **Test:** The server refuses to start with a missing, 32-character, 63-character or non-hex key.
- **Status:** The missing format is confirmed. A weak implementation is an assumption.

### 7. Ciphertexts aren't bound to their context, and tag length isn't fixed
- **Evidence:** DD L318 defines `v1:<iv>:<tag>:<ciphertext>` with no AAD, tag length or text encoding. The test at DD L333 passes even with these gaps.
- **Scenario (needs database write access, or a bug that mixes records):** Copying a victim's `encryptedSecret` or header value into the attacker's endpoint makes the server decrypt it and send it to the attacker. Separately, Node accepts GCM tags as short as 4 bytes when `authTagLength` isn't set, which makes forgery far easier.
- **Fix:**
  - Use AAD of `v1`, endpoint ID, field or lower-case header name, and URL origin. This also backs up finding 1.
  - Runs can copy ciphertext unchanged, because they store the endpoint ID and URL. Generate the endpoint `_id` before encrypting.
  - Set `authTagLength: 16`, require a 12-byte IV and a 16-byte tag, and fix the encoding as base64url.
- **Test:** Moving ciphertext to another endpoint, header name or origin fails to decrypt, and so does a tag cut to 4 bytes.
- **Status:** The omission is confirmed. The tag behaviour is from Node's documentation, not tested here.

### 8. Key rotation and decryption failure are undefined
- **Evidence:** DD L318 and L322 cover neither. `v1` identifies a format, not a key. DD L316 blocks only on `credentialsRequired`.
- **Scenario:** After a suspected leak the operator replaces the key and every stored value stops decrypting. If the code treats that as "no secret", it sends unsigned requests and produces misleading results. If it throws, every run fails without a clear reason, which discourages rotation.
- **Fix:**
  - On any decryption failure, send nothing. Runs end as `inconclusive` with reason `credentials_unreadable`, and connection tests return 409 `credentials_required`.
  - Document that changing the key means re-entering credentials. A second key for gradual rotation can wait.
- **Test:** Encrypt with key A and start with key B. The receiver gets zero requests and the stated result is returned.
- **Status:** Confirmed.

### 9. Saving an endpoint triggers DNS lookups with no limit or timeout
- **Evidence:** DD L198-200 resolves names on save. The 5-per-minute limit (DD L668) covers only the connection test. Section 14 sets no endpoint count, URL length, or save-time DNS timeout.
- **Scenario:**
  - A user submits many hostnames whose DNS server never answers. If `dns.lookup` is used, a few slow lookups fill Node's default four-thread pool and delay everyone's deliveries.
  - Different errors for "private address" and "not found" also let a user discover internal hostnames.
- **Fix:**
  - Limit endpoint creation and URL changes per user, for example 20 per minute, and cap endpoints per project and URL length.
  - Use a 3-second DNS deadline and a small cap on concurrent lookups.
  - At save time, return one message for both blocked and unresolvable names.
- **Test:** With an injected resolver that never answers, saving fails within the deadline and another user's lookup still succeeds. The 21st save in a minute returns 429.
- **Status:** The missing limits are confirmed. Thread pool exhaustion assumes `dns.lookup`.

### 10. The run rate limit that the design relies on doesn't exist
- **Evidence:** Brief L471 requires rate limits on run creation per user and per endpoint. DD L231 cites "rate limits" as the mitigation for port probing. Section 14 has only a cap of 5 queued runs (DD L571), which refills as runs finish.
- **Scenario:** A user keeps the queue full and sends up to 50 requests per run, continuously, at a third party's host. Several endpoints can target the same host, because limits never consider the destination. Five 120-second runs also hold the single worker (DD L425) for about 10 minutes.
- **Fix:**
  - Add a per-user limit on run creation that includes re-runs, for example 10 per minute, and a limit per destination hostname.
  - Key these and the connection-test limit on user ID after authentication. The existing limiter counts by IP (`server/src/middleware/rateLimits.js:4`).
- **Test:** With runs finishing instantly, the 11th creation in a minute returns 429. Two endpoints on one host share the destination limit.
- **Status:** Confirmed.

## Low

### 11. Query-string tokens are secret in reports but not elsewhere
- **Evidence:** DD L160 and L166 strip the query because it may hold tokens. DD L167 stores the full URL unencrypted, as do `WebhookEndpoint.js:10` and `server/src/models/TestRun.js:29`. The design doesn't say whether endpoint responses show the query, and DD L321 doesn't redact its values.
- **Scenario:** A database leak exposes `?token=...` although header tokens are encrypted. The token may also appear in endpoint lists or echoed bodies.
- **Fix:** Encrypt the full URL with the same helper, keep a query-free `displayUrl`, and add query values to the redactor. At minimum, omit the query from lists and logs, and tell users to put tokens in headers.
- **Test:** Create an endpoint with `?token=SENTINEL`. The value is absent from list responses, logs, attempts and the raw database record.
- **Status:** Confirmed.

### 12. "Unicast" doesn't always mean external
- **Evidence:** DD L204 treats any `unicast` address as public. Brief L466 also requires blocking cloud metadata destinations.
- **Scenario:** Azure's internal platform address `168.63.129.16` is in public address space. A host's own public address, or internal machines with global IPv6 addresses, would pass too. Requiring HTTPS limits the impact.
- **Fix:** Add a small explicit denylist: `168.63.129.16`, the server's own interface addresses, and an optional list of deployment ranges.
- **Test:** `https://168.63.129.16/` and a name resolving to an injected "own address" are both blocked.
- **Status:** The rule is confirmed. Exposure depends on where it is deployed.

## Two wording conflicts to settle
- **Re-confirming authorisation:** DD L317 requires it for a new destination, but L346 and L374 require it for any URL change. I suggest any URL change.
- **`credentialsRequired` on a second origin change:** DD L314 sets it "if there was anything to remove". A second change before credentials are entered must not reset it to false.

## Checked and found sound
- Connection-time pinning, the separate check for IP literals, manual redirects, a fresh `Agent` per attempt, and certificate checks.
- The mock receiver exception: exact origin, loopback IP only, empty by default, refused in production. I found no bypass.
- The connection test sharing the delivery service and returning no body or headers.
- Ownership rules, and `execution` being removed when a run ends.

**Settle findings 1, 2, 6 and 7 before any credentials are stored**, because they affect the endpoint schema or the ciphertext format.

---

<!-- Part 3: update after the report, 2026-12-19T23:06:10.879Z -->

# Security review update

The Security Reviewer has finished, and **my main conclusion stands: the SSRF and IP pinning design is sound, but credential handling needs fixing before Phase 2.** Its 12 findings held up against the design and code. Most match mine; below is what they add or change. No project files were changed.

## New findings

1. **High: the design contradicts itself on stored header values.** Line 312 says a header sent without a value keeps its stored one. Line 314 says an origin change removes all headers. An edit form could easily send both at once, so the old token could go to the new host without any race.
   - **Fix:** when the origin changes, never reuse stored values, and return 400 for any header without a value.

2. **Medium: the required run rate limit is missing.** The brief (line 471) asks for limits on run creation per user and per endpoint. Section 14 only caps queued runs at five, and that refills as runs finish. One user could send traffic to a host continuously and keep the single worker busy.
   - **Fix:** limit run creation per user and per endpoint, counting re-runs, as well as per destination.

3. **Medium: a second origin change could unblock an endpoint.** Line 314 sets `credentialsRequired` only "if there was anything to remove". After a first change there is nothing left to remove, so a simple implementation could reset it to false.
   - **Fix:** an origin change may set this flag but never clear it.

## Changes to my earlier advice

| Topic | I said | Now |
|---|---|---|
| Credential race | Include the old URL in the update filter | Add a `version` field to endpoints, as suites have. It also catches two people editing headers at once, and a URL changed away and back |
| Loading credentials | Not covered | Read the URL, flags and credentials in one query for runs and connection tests |
| Encryption binding (AAD) | Endpoint ID, field and header name | Also include the URL's origin, so a mismatched secret can't be decrypted even if another check fails |
| Wrong or changed key | Show a clear error | Also send nothing. Runs end as inconclusive with `credentials_unreadable`; connection tests return 409 |
| Confirming authorisation again | Only when the origin changes | On **any URL change**. On shared hosts, a different path can belong to someone else, and lines 346 and 374 already say this |

The reviewer hadn't run two behaviours that I had already tested: Node does accept 4-byte tags, and `undici` 7 does include the header value in its error (checked on Node's built-in 7.24.4).

## Additional tests

| Test | Expected |
|---|---|
| Change the origin and send a header without a value | 400; endpoint unchanged |
| Change the origin twice before entering credentials | Still blocked with `credentials_required` |
| Confirm "needs no credentials" | Any stored secret and headers are removed |
| Save from an outdated endpoint version | 409; nothing changes |
| Start with a different encryption key, then run | The receiver gets no requests |
| Create runs quickly, each finishing at once | 429 once the limit is reached |
| Two endpoints on the same host | They share one destination limit |

## Before you start Phase 2

Settle these first, because they affect the endpoint schema or the stored ciphertext format:
- the endpoint `version` field
- the rules for changing origin
- the encryption key format
- the AAD contents and the 16-byte tag

**Still your call:**
- **URL tokens:** I'd mask query strings in responses and tell users to put tokens in headers. The reviewer prefers encrypting the full URL and showing a version without the query. That is safer but takes more work.
- **Rate limits:** reasonable starting points are 10 new runs per minute per user, and 10 connection tests per minute per host.
