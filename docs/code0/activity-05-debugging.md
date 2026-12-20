# Code0 activity 05: debugging a number field message

| | |
|---|---|
| **Tool** | Frigga Code0 (CodeZero) |
| **Date** | 2026-12-20 |
| **Task** | Find and fix the cause of a technical error message in the test suite form |
| **Project state** | Commit `d725af8` |
| **Status** | **Complete.** The fix is built, reviewed and verified with automated checks only |
| **Files changed by Code0** | `server/src/validation/common.js`, `server/src/validation/suite.schemas.js`, `server/tests/suites.test.js` |

## The bug

It was found during the Phase 5 and 6 tests and left open for this activity (see "Fixed after Phase 6" in [QA_REPORT.md](../QA_REPORT.md)). It was not created for it.

1. Add a "Duplicate delivery" scenario to a test suite.
2. Empty "Number of deliveries" and save.

The API correctly answered 400, but the form showed "Invalid input: expected number, received string". That doesn't tell a user what to enter.

## Exact prompt

Copied from the Code0 session.

> Work on commit `c2db6db`. Debug a real bug in the HookBench test suite form.
>
> ## Bug reproduction
>
> 1. Open a project that has a webhook endpoint and create a new test suite.
> 2. Add a "Duplicate delivery" scenario.
> 3. Empty the field "Number of deliveries".
> 4. Save the suite.
>
> Actual result: The API returns 400 and the form displays this technical message below the field:
>
> "Invalid input: expected number, received string"
>
> Expected result: The user should see a clear, friendly validation message explaining what value is required.
>
> Other number fields in the scenario form may have the same problem. Check empty, too small, too large and decimal values for each relevant number field.
>
> ## Implementation instructions
>
> Follow this exact order:
>
> ### 1. Reproduce and investigate
> - Reproduce the original bug.
> - Trace the value from the React input through the request, Zod validation and back to the form.
> - Explain the actual root cause.
>
> ### 2. Write a regression test
> - Create a test that reproduces the original bug.
> - Run it before modifying the implementation.
> - Show the actual failing test output.
> - Do not proceed until the failure is verified.
>
> ### 3. Implement the smallest correct fix
> - Fix the root cause rather than hiding the error message.
> - Explain why you chose that location.
> - Mention any alternative implementation you considered.
> - Check other relevant number fields for similar problems.
>
> ### 4. Verify the fix
> Run the regression test again.
>
> Then run:
>
> `npm test`
>
> `npm run build`
>
> Show the actual results of every command.
>
> ## Mandatory constraints
>
> 1. The API must continue rejecting invalid values with HTTP 400 and the same error paths.
> 2. An empty scenario timeout must continue to mean "use the endpoint's timeout".
> 3. An empty number field must never silently become 0 or a default value.
> 4. Do not weaken or delete existing tests.
> 5. Do not add new dependencies.
> 6. Do not read or modify `.env` files.
> 7. Modify only files necessary to fix this issue.
> 8. Do not commit or push anything.
> 9. Do not fabricate test results.
>
> ## Final report
>
> Provide:
>
> - Original bug and root cause.
> - Regression test before the fix, including actual failing output.
> - Files modified.
> - Exact implementation changes.
> - Other number fields checked.
> - Actual test results after the fix.
> - Production build result.
> - Remaining limitations or uncertainties.
> - What was not tested.
>
> Finally, explain the fix in beginner-friendly language so I can understand and explain it during my Frigga Cloud interview.
>
> This is a genuine CodeZero development activity. Keep the actual implementation and evidence available for independent review.

## Code0's answer

Pasted by the project owner and saved unchanged.

```text
The bug is fixed: emptying "Number of deliveries" and saving now shows "Enter a whole number from 2 to 20". All tests and the production build pass. Nothing is committed, and I haven't checked it in a real browser.

Original bug and root cause
The empty field sends '', and the server correctly refuses it with a 400. But the number rule had no message of its own, so the validation library (Zod) used its default developer text, and the form showed that unchanged. Only the wording was wrong.

Regression test before the fix
I added the test "says which number is required when a number is wrong" and ran it before touching the implementation. 21 tests passed and 1 failed:

✖ says which number is required when a number is wrong
  AssertionError [ERR_ASSERTION]: duplicateCount: ""
  + actual - expected
  +   'Invalid input: expected number, received string'
  -   'Enter a whole number from 2 to 20'
I also reproduced the bug through the real form component, with the values sent over HTTP through the real validation code. 24 of the 25 field and value combinations had an unclear message. The other one, an empty timeout, is valid.

Files modified
File    Change
server/src/validation/common.js    New wholeNumber(min, max, unit) helper that builds the message from the same limits it checks; used for timeout and status
server/src/validation/suite.schemas.js    Uses the helper for deliveries, attempts and retry delays; clearer message for maximum response time
server/tests/suites.test.js    The regression test
Why there: the rule knows the limits, so its message belongs beside it. I considered three alternatives:

Checking in the form: this would duplicate every limit in the client.
Leaving out an empty count: the server would silently save its default of 2.
Replacing Zod's texts everywhere: this would also change unrelated messages.
Number fields checked
I tested each one with empty, too small, too large and decimal values:

Field    Message now
Number of deliveries    Enter a whole number from 2 to 20
Attempts (a dropdown, so tested through the API only)    Enter a whole number from 2 to 3
Lowest and highest status    Enter a whole number from 100 to 599
Timeout    Enter a whole number of milliseconds from 1000 to 10000
Retry delay    Enter a whole number of milliseconds from 0 to 5000
Maximum response time    Enter a whole number of milliseconds from 1 to 10000
Wrong values still get a 400 with the same error paths. An empty timeout is still accepted and means the endpoint's timeout, and no empty field became 0 or a default.

Results after the fix
Command    Result
Regression test file (npm test -w server -- tests/suites.test.js)    22 passed, 0 failed
Reproduction script    0 problems (24 before)
npm test    Server 217 passed, client 12 passed, 0 failed, 0 skipped
npm run build    Succeeded, 46 modules
Limitations and uncertainties
Zod version: the helper relies on Zod using one message for all the checks on a number, which I confirmed in version 4.6.7. If an update changes that, the regression test will fail.
Endpoint form: it shares the timeout and status rules, so its API messages changed too, and I didn't test those. It also turns an empty number into 0 before sending (EndpointEditor.jsx:113-114). The fields are marked as required, so the browser should block that first. I left it alone because it's a different form.
Docs: docs/QA_REPORT.md and docs/PROGRESS.md still list this bug as open.
Not tested
I didn't test in a real browser with a real database. To check by hand, repeat your four original steps and look for the new message under the field.

How to explain it in your interview
> "Think of the server as a guard at a door. The guard was right to refuse an empty value, but explained it in programmer language. I didn't change who gets in, only what the guard says.
>
> I followed the value from the form to the server and back, and found that the number rule had no message of its own. I wrote a test first and watched it fail, which proved it catches the bug. Then I added one small helper that creates both the rule and its message from the same limits, so they can't disagree.
>
> I didn't just remove the empty value from the request, because the server would have silently saved 2, which the user never chose."

Evidence for your review: the changes are uncommitted in your working tree. The plan (hookbench-number-messages.md) and reproduction script (number-fields-check.mjs) are in C:\Users\Yogesh\.code0\plans\.

4m 13s · 11k tokens · 30 tools
```

After this answer, [QA_REPORT.md](../QA_REPORT.md) and [PROGRESS.md](../PROGRESS.md) were updated. They no longer list the bug as open.

## Code0's plan

Copied from the plan file that Code0 saved on this computer, outside the repository. Only the home folder in one path was replaced.

> # Friendly messages for wrong numbers in the scenario form
>
> ## Context
>
> Emptying "Number of deliveries" and saving shows "Invalid input: expected number, received string". The person filling in the form cannot act on that.
>
> ## Root cause
>
> 1. `NumberField` (`ScenarioEditor.jsx`) passes on `''` for an empty field. This is intended: empty must not become 0.
> 2. `toRequest` (`scenarioDraft.js`) sends `duplicateCount: ''` unchanged. Only an empty `timeoutMs` is left out.
> 3. `z.number().int().min(2).max(20)` (`suite.schemas.js:131`) correctly refuses it, but **the rule has no message of its own**, so Zod's default developer text is used.
> 4. `validate.js` copies `issue.message` into the 400 response, and the form shows it below the field.
>
> The value handling and the 400 are right. Only the text is wrong, and it is missing where the rule is defined. The other number rules have the same gap: `timeoutMs` and `status` in `common.js`, `maxAttempts` and `retryDelaysMs` in `suite.schemas.js`.
>
> `max_latency` has messages, but they do not explain the limits. 0, 2.5 and 100000 all give "Enter a number of milliseconds".
>
> ## Approach
>
> **1. Reproduce.** A throwaway script outside the repository renders the real form, empties the field, sends the draft over HTTP through the real validation and error middleware, and prints the message shown below the field. It does this for every number field with an empty, too small, too large and decimal value.
>
> **2. Regression test first**, in `server/tests/suites.test.js`. It posts the same values to the real API and checks status 400, the error path and the message, and that nothing is stored. Run it and keep the failing output. The fix does not start until it fails for the expected reason.
>
> **3. Fix.** In `server/src/validation/common.js`, add one small helper, `wholeNumber(min, max, unit)`. It applies the same checks as now (number, whole, minimum, maximum) and gives all of them one message built from the same limits, so text and rule cannot drift apart. Use it for the five number rules above. Give `max_latency`, which is stored as text, the same kind of message.
>
> | Field | Message |
> |---|---|
> | Number of deliveries | Enter a whole number from 2 to 20 |
> | Attempts | Enter a whole number from 2 to 3 |
> | Lowest / highest status | Enter a whole number from 100 to 599 |
> | Timeout | Enter a whole number of milliseconds from 1000 to 10000 |
> | Delay before an attempt | Enter a whole number of milliseconds from 0 to 5000 |
> | Maximum response time | Enter a whole number of milliseconds from 1 to 10000 |
>
> **4. Verify.** Run the regression test, the script, `npm test` and `npm run build`.
>
> Files changed: `server/src/validation/common.js`, `server/src/validation/suite.schemas.js`, `server/tests/suites.test.js`. No client change.
>
> ## Why there, and the alternatives
>
> - **Check in the form before sending**: repeats every limit in the client, and other API users still get the technical text.
> - **Leave an empty count out of the request**: not acceptable. The API would fill in its default of 2 without telling the user.
> - **Replace Zod's default texts for the whole server**: smaller per field, but also changes unrelated messages, and is harder to find.
>
> ## Risks
>
> - The endpoint form uses the same timeout and status rules, so its API messages change too. That form shows seconds, which is why the timeout message names milliseconds.
> - The server start-up code loads `server/.env` by itself, also during `npm test`. The test setup overrides its values. I do not open or change that file.
> - `version` and `sequenceOrder` also lack messages, but are set by the app, not typed by a user. They stay as they are.
>
> Undo: restore the three files from git.
>
> ## Verification
>
> - `node <home folder>/.code0/plans/number-fields-check.mjs`: before the fix it shows the reported text, afterwards the messages above.
> - `npm test -w server -- tests/suites.test.js`: fails before the fix, passes afterwards.
> - `npm test` and `npm run build`: pass.
> - Not covered: a real browser with the real database. Steps to check by hand go in the final report.

## What Code0 changed

| File | Change |
|---|---|
| `common.js` | New helpers `wholeNumber(min, max, unit)` and `wholeNumberMessage(min, max, unit)`. Timeout and expected status use them |
| `suite.schemas.js` | Number of deliveries, attempts and retry delays use the same helper. The message for the maximum response time names its limits |
| `suites.test.js` | One new test: 29 wrong values in 7 fields. It checks the status, the error path and the message, and that nothing is saved |

Example: "Invalid input: expected number, received string" became "Enter a whole number from 2 to 20".

## Review of the code

Done on 2026-12-20, separately from Code0, by reading the complete diff and repeating the tests. No code was changed in this review.

| Check | Result |
|---|---|
| New test with the code before the fix, in a separate copy | Failed, as it should. Expected "Enter a whole number from 2 to 20", received "Invalid input: expected number, received string" |
| New test with the fix | Passed |
| Server tests | 217 of 217 passed (216 before) |
| Client tests | 12 of 12 passed |
| Production build | Succeeded |
| Old and new validation compared with 374 inputs, for suites and endpoints | The same values are accepted and refused, with the same error paths |
| Code0's own check script, kept outside the repository. It renders the form without a browser and sends its values through the real validation, without a database | 25 of 25 cases as expected |
| Other changes | None. No dependencies, `.env` files, existing tests or client files were changed |

The server tests use a temporary MongoDB that is started for them. They don't use the owner's database.

The plan matches the code. The root cause is explained correctly: the value and the 400 were right, only the rule had no message of its own.

Two effects to know about, neither of them a fault:

- Creating or changing an endpoint uses the same timeout and status rules, so the API's messages for them changed too. Code0's plan says so. The endpoint form asks for seconds, while the message names milliseconds. The browser checks the limits of that form before it is sent, so users should not normally see this message there.
- For a maximum response time of 100000, the API lists the same message twice. The form shows it once.

## Automated Browser Verification

Run on 2026-12-20 by a script in Microsoft Edge 159, with the real screens, the API and a temporary MongoDB. This was not manual testing by the project owner, and it did not use the owner's database.

| Field | Values typed | Message below the field | Result |
|---|---|---|---|
| Number of deliveries | empty, 1, 21, 2.5 | Enter a whole number from 2 to 20 | Passed |
| Lowest status | empty, 99 | Enter a whole number from 100 to 599 | Passed |
| Highest status | empty, 600 | Enter a whole number from 100 to 599 | Passed |
| Delay before attempt 2 | empty, 5001 | Enter a whole number of milliseconds from 0 to 5000 | Passed |
| Timeout in milliseconds | 999, 10001 | Enter a whole number of milliseconds from 1000 to 10000 | Passed |

Each of these was refused with 400, and the field kept what was typed. After the empty number of deliveries was changed to 3, the suite could be saved. An empty timeout could still be saved. The maximum response time was not part of this script.

## The bug's steps repeated in Chrome

Done on 2026-12-20 by a separate AI coding assistant that operated the browser, with the project's own `server/.env`, a permanent local database and the mock receiver. This was not manual testing by the project owner.

| Step | Result |
|---|---|
| Add a duplicate scenario, empty "Number of deliveries" and save | Not saved. "Enter a whole number from 2 to 20" appears at the field |
| Enter 3 and save | Saved |
| Run the suite | Passed. 3 requests with the same event, each answered with status 200 |

## Screenshot

![Code0 reports the new messages and the test results after the fix](screenshots/activity-05.png)

Taken from the original Code0 session in VS Code and cropped to the CodeZero panel.

## My part

I gave Code0 the bug with the steps to reproduce it, and set these rules:

- Show a failing test before changing the code.
- Fix the cause instead of hiding the message.
- Keep refusing wrong values with 400 and the same error paths. An empty field must never become 0 or a default value.
- Don't weaken or delete existing tests.

The checks in this file were automated, with a separate AI coding assistant. I did not repeat them by hand.
