# HookBench QA and security report

**Date:** 2026-12-20
**Tested:** commit `8ba64ef` plus the Phase 6 changes listed below.
**How:** all checks here are automated. They don't replace the owner's manual check, which is still open (see [code0/ACTIVITY_LOG.md](code0/ACTIVITY_LOG.md)).

## Results

| Check | Result |
|---|---|
| Server tests, Node 25.9.0 | 216 of 216 passed, five times in a row |
| Server tests, Node 22.12.0 (the oldest supported version) | 216 of 216 passed, three times in a row |
| Client tests, both versions | 12 of 12 passed |
| Production build | Passed: JavaScript 300 kB (93 kB compressed), CSS 11 kB (3 kB compressed) |
| Fresh copy: `npm ci`, `npm run build`, `npm start` | Passed. Without `.env`, the server stops and names the missing settings |
| `npm audit` | 0 known vulnerabilities |
| Checks against a real, separate server process | 319 checks, 1 failed because of the test script itself. Corrected and repeated: 46 of 46 passed in that group |
| Browser (Edge): every link at 320, 375, 768 and 1280 pixels, light and dark | 24 of 24 passed after the fixes |
| Breaking each of the 18 new rules on purpose | The tests noticed all 18 |
| Breaking each of the 55 older rules for runs and redaction | The tests noticed all 55 |

Before Phase 6 there were 202 server tests. 14 were added and several existing ones extended.

## What was checked against the real server

| Area | Checks | What was tried |
|---|---|---|
| Authentication | 33 | Forged, expired, unsigned and altered tokens, query operators in the login, password storage |
| Authorisation | 51 | Every route without a login and as another user. Nothing was changed or sent |
| SSRF | 54 | Private, loopback, link-local and cloud metadata addresses in many spellings. All got the same general message |
| Encryption and redaction | 71 | Database contents, altered encrypted values, receivers that repeat secrets in bodies and headers |
| Webhooks | 46 | Signatures, duplicates, order, retries, timeouts, redirects, hostile receivers |
| Errors and validation | 44 | Wrong types, malformed JSON, unknown fields, limits of pages and ranges |
| Rate limits | 3 | Runs per user and per destination |
| Worker and crashes | 12 | Two server processes, one killed in the middle of a run, queued runs after a restart |
| Database outage | 4 | API answers while MongoDB is away, and recovery |
| Logs | 1 | No secret in any server log |

## Problems found and fixed

None of them could be used to read another user's data from outside.

| # | Severity | Problem | Fix |
|---|---|---|---|
| 1 | Low | A token whose user ID is an object, such as `{"$ne": null}`, logged in as some user. Making one needs the server's secret key | Only a plain ID is accepted, otherwise 401 |
| 2 | Medium | One damaged run left over from a crash kept all later runs from starting | It is closed without a complete report, and the others continue |
| 3 | Low | A secret that a receiver sent back encoded twice, such as JSON inside JSON, stayed readable in the report | Both layers are undone before searching |
| 4 | Low | API answers could be kept in the browser's cache | `Cache-Control: no-store` |
| 5 | Medium | The server didn't serve the built client, although the design required it | Added, with clear errors for a missing build, missing files and unknown API paths |
| 6 | Medium | With Helmet's default settings, the built app stayed empty when opened over plain HTTP under a name other than `localhost` | That one rule is off |
| 7 | Low | Behind a reverse proxy, all visitors shared one login limit | New setting `TRUSTED_PROXIES`, 0 by default |
| 8 | Low | On phones, the list of test suites made the page wider than the screen | One CSS line |
| 9 | Low | "Move up" and "Move down" were on separate lines on phones | Kept together |
| 10 | Low | The "Page not found" page had no main heading | Added |
| 11 | Low | Errors without a code were logged as "(undefined)" | Fixed |
| 12 | Tests | Two tests measured time in a way that failed on a busy computer, one of them in 1 of 4 runs | They now measure what matters. The limit for hostile text is still one second |

## Fixed after Phase 6

**An emptied number field showed "Invalid input: expected number, received string".** The value was refused correctly, only the wording was too technical. It was found during testing and left open for Code0 activity 5, which needs a real bug.

Code0 planned and implemented the fix: the rules now say what to enter, such as "Enter a whole number from 2 to 20". Details are in [code0/activity-05-debugging.md](code0/activity-05-debugging.md).

| Check after the fix | Result |
|---|---|
| New regression test | Failed before the fix, passed afterwards |
| Server tests | 217 of 217 passed |
| Client tests | 12 of 12 passed |
| Production build | Succeeded |
| Automated check in a real browser (Edge), temporary database | 5 of 5 fields passed |
| Automated check with the project's own `server/.env` and a permanent local database | Passed, see the final check below |

The results at the top of this report are from before this fix.

## Final check before submission

Done on 2026-12-20 with a new clone of the public repository and with the project's own `server/.env`. The first checks used a temporary MongoDB, the last one a local MongoDB with a permanent data folder.

**Two more problems were found and fixed.**

1. (`51ccbb6`) For a moment after a run had finished, its report said "Cancelled" and counted 0 results, until the last results were loaded. The stored data was always correct.
2. (`ee2d5ce`) Chrome filled a saved login from another local project into the URL and the signing secret of the endpoint form. It only happens in a browser with saved passwords, so the earlier checks with an empty profile couldn't show it.

| Check | Result |
|---|---|
| New clone: install, tests, build, start | Passed. 217 server and 12 client tests |
| Run report with delayed results | 2 of 4 checks failed before the fix, 4 of 4 passed afterwards |
| Complete flow in a browser (Edge), from registration to the dashboard, with a server restart | 23 of 23 passed |
| Complete flow in Chrome with the project's `server/.env` and the permanent local database | Passed, also after restarting the database and the server |
| Stored data and server log | No secret, password or URL path in plain text |
| Links and images in the documents | 55 links and 17 images work |
| All commits | No `.env` file, key or token |

## Known limitations

- A run that has started can't be cancelled, and each server process runs one at a time.
- Rate limits are kept in memory, so they reset on restart and apply to one process.
- Logging out removes the token from the browser only. A copied token works for up to one day.
- Registering with an existing email address says so.
- Values shorter than 6 characters, or changed in other ways than JSON and URL encoding, aren't hidden in reports. Payloads are stored as written.
- Very large or very precise JSON numbers lose digits when an assertion compares them.
- One encryption key, with no way to replace it without entering all secrets again.
- Over plain HTTP, browsers log a harmless notice about the `Cross-Origin-Opener-Policy` header. A public installation needs HTTPS.
- Not tested: the GitHub Actions file, because the repository has no remote yet; MongoDB Atlas; browsers other than Edge; a normal shutdown signal, which Windows can't send to a process.

More background is in sections 28 and 29 of [DESIGN_DECISIONS.md](DESIGN_DECISIONS.md).
