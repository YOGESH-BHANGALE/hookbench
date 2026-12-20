# Code0 activity log

Only real Code0 activity is recorded here. A row is **complete** only when both the original output and the screenshot are present.

| # | Activity | Phase | Original output | Screenshot | Status |
|---|---|---|---|---|---|
| 1 | Architecture review | Before 1 | [Saved](activity-01-architecture-review.md) | PENDING: `screenshots/activity-01.png` | Done, screenshot missing |
| 2 | Security design review | Before 2 | [Saved](activity-02-security-design-review.md) | PENDING: `screenshots/activity-02.png` | Done, screenshot missing |
| 3 | Endpoint implementation security review | After 2 | [Saved](activity-03-endpoint-security-review.md) | PENDING: `screenshots/activity-03.png` | Done, screenshot missing |
| 4 | React component: test scenario builder | During 5 | PENDING | PENDING: `screenshots/activity-04.png` | Not started |
| 5 | Testing and debugging, using a real failure | During 4 or 6 | PENDING | PENDING: `screenshots/activity-05.png` | Not started |

## Results so far

| # | What Code0 found | What was rejected or changed | Result |
|---|---|---|---|
| 1 | 16 findings: 12 genuine, 4 needing clarification | `minimize: false` as a payload fix; the claim that IP pinning needs `undici`; an in-progress case status | Design revision 4, commit `ed18598` |
| 2 | 12 findings from the Security Reviewer, all genuine, and 11 more points | Filtering updates on the old URL, replaced by a version field | Design revision 5 |
| 3 | 8 findings (1 medium, 7 low) and 6 missing tests | Counting destinations by IP address; a stored counter for the endpoint limit | 7 bugs fixed, all 6 test gaps closed |
