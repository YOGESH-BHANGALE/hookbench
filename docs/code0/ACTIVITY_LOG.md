# Code0 activity log

Only real Code0 activity is recorded here. A row is **complete** only when both the original output and the screenshot are present.

| # | Activity | Phase | Original output | Screenshot | Status |
|---|---|---|---|---|---|
| 1 | Architecture review | Before 1 | [Saved](activity-01-architecture-review.md) | PENDING: `screenshots/activity-01.png` | Done, screenshot missing |
| 2 | Security design review | Before 2 | [Saved](activity-02-security-design-review.md) | PENDING: `screenshots/activity-02.png` | Done, screenshot missing |
| 3 | Endpoint implementation security review | After 2 | [Saved](activity-03-endpoint-security-review.md) | PENDING: `screenshots/activity-03.png` | Done, screenshot missing |
| 4 | React component: test scenario builder | During 5 | [Saved](activity-04-component-development.md) | PENDING: `screenshots/activity-04.png` | In progress: built, reviewed and verified automatically. Owner's own check and screenshot missing |
| 5 | Testing and debugging, using a real failure | During 4 or 6 | PENDING | PENDING: `screenshots/activity-05.png` | Not started |

## Results so far

| # | What Code0 found | What was rejected or changed | Result |
|---|---|---|---|
| 1 | 16 findings: 12 genuine, 4 needing clarification | `minimize: false` as a payload fix; the claim that IP pinning needs `undici`; an in-progress case status | Design revision 4, commit `ed18598` |
| 2 | 12 findings from the Security Reviewer, all genuine, and 11 more points | Filtering updates on the old URL, replaced by a version field | Design revision 5 |
| 3 | 8 findings (1 medium, 7 low) and 6 missing tests | Counting destinations by IP address; a stored counter for the endpoint limit | 7 bugs fixed, all 6 test gaps closed |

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
| Owner's own browser check | PENDING | PENDING |
| Code0 screenshot `screenshots/activity-04.png` | PENDING | PENDING |
