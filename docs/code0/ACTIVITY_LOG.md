# Code0 activity log

Only real Code0 activity is recorded here. A row is **complete** only when both the original output and the screenshot are present.

| # | Activity | Phase | Original output | Screenshot | Status |
|---|---|---|---|---|---|
| 1 | Architecture review | Before 1 | [Saved](activity-01-architecture-review.md) | [Saved](screenshots/activity-01.png) | Complete |
| 2 | Security design review | Before 2 | [Saved](activity-02-security-design-review.md) | [Saved](screenshots/activity-02.png) | Complete |
| 3 | Endpoint implementation security review | After 2 | [Saved](activity-03-endpoint-security-review.md) | [Saved](screenshots/activity-03.png) | Complete |
| 4 | React component: test scenario builder | During 5 | [Saved](activity-04-component-development.md) | [Saved](screenshots/activity-04.png) | Complete. Built, reviewed, verified with automated checks and [used by the owner](activity-04-component-development.md#what-i-verified-myself) |
| 5 | Testing and debugging, using a real failure | After 6 | [Saved](activity-05-debugging.md) | [Saved](screenshots/activity-05.png) | Complete. Fixed, reviewed and verified with automated checks only |

## Results so far

| # | What Code0 found | What was rejected or changed | Result |
|---|---|---|---|
| 1 | 16 findings: 12 genuine, 4 needing clarification | `minimize: false` as a payload fix; the claim that IP pinning needs `undici`; an in-progress case status | Design revision 4, commit `7bd2811` |
| 2 | 12 findings from the Security Reviewer, all genuine, and 11 more points | Filtering updates on the old URL, replaced by a version field | Design revision 5 |
| 3 | 8 findings (1 medium, 7 low) and 6 missing tests | Counting destinations by IP address; a stored counter for the endpoint limit | 7 bugs fixed, all 6 test gaps closed |
| 5 | The rules for number fields had no message of their own, so the validation library's technical text was shown | Nothing | Clear messages for all number fields of the scenario form, 1 new test |

## Activity 4: who did what

**Original Code0 contribution**

- Changed only `client/src/components/ScenarioEditor.jsx`, with no new dependencies and no commit.
- Results that Code0 reported, and that were repeated on the unchanged file: client tests 7 of 7, production build passed, Code0's form check script 12 of 12.
- Code0 named three remaining problems and did not fix them. It said that it had not opened the form in a real browser.

**Later corrections, not by Code0**

Made after the review with a separate AI coding assistant:

1. Old error messages no longer appear beside the wrong scenario or row.
2. Typing a larger number of deliveries no longer replaces the status ranges already entered.
3. Keyboard focus is kept when an event or a scenario reaches the top or bottom.

These changed `ScenarioEditor.jsx`, `SuiteBuilder.jsx`, `scenarioDraft.js`, `ui.jsx` and `index.css`, and added 5 tests.

**Verification**

| Check | Code0's unchanged code | After the corrections |
|---|---|---|
| Client tests | 7 of 7 | 12 of 12 |
| Production build | Passed | Passed |
| Code0's form check script | 12 of 12 | 12 of 12 |
| Browser review script (Edge) | 11 passed, 8 failed | 19 of 19 |
| Server tests | Not run | 202 of 202 |
| Automated Browser Verification, [six checks](activity-04-component-development.md#automated-browser-verification) | Not run | 6 of 6 |
| Automated Browser Verification, [three checks with screenshots](activity-04-component-development.md#three-checks-repeated-with-screenshots) | Not run | 3 of 3 |
| [Check by hand by the owner](activity-04-component-development.md#what-i-verified-myself): change the suite, save, run | Not done | Passed. 2 of 2 scenarios |
| Code0 screenshot `screenshots/activity-04.png` | Saved | - |

## Activity 5: who did what

**Original Code0 contribution**

- Found the root cause, planned the fix and implemented it in three files, with a new regression test. No new dependencies and no commit.

**Later corrections, not by Code0**

- None. The code is as Code0 left it.

**Verification**

| Check | Before the fix | After the fix |
|---|---|---|
| The new regression test | Failed | Passed |
| Server tests | 216 of 216, without the new test | 217 of 217 |
| Client tests | 12 of 12 | 12 of 12 |
| Production build | Succeeded | Succeeded |
| [Automated Browser Verification](activity-05-debugging.md#automated-browser-verification), temporary database | Not run | 5 of 5 fields |
| Automated check with the project's own `server/.env` and a permanent local database | - | Passed |
| The bug's steps repeated in Chrome by a separate AI coding assistant | - | Passed: "Enter a whole number from 2 to 20", then 3 requests with 3 deliveries |
| Check by hand by the owner | - | Not done |
| Code0 screenshot `screenshots/activity-05.png` | - | Saved |

## Commit IDs in the original texts

The commit messages were edited after the activities. This changed every commit ID, but no file in any commit. The prompts and Code0's answers were left unchanged, so they still name the old IDs. The screenshots can show them too:

| In the original text | Commit now |
|---|---|
| `ee5e88d` | `f69befa` |
| `b633349` | `5876080` |
| `5cdbb73` | `99525b0` |
| `c2db6db` | `d725af8` |
