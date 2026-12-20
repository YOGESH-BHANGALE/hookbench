# HookBench progress

Read this first when resuming in a new session. Design rules are in [DESIGN_DECISIONS.md](DESIGN_DECISIONS.md), and Code0 evidence is in [code0/ACTIVITY_LOG.md](code0/ACTIVITY_LOG.md).

**Now:** Phase 5, in progress.

| Phase | Work | Status | Commit |
|---|---|---|---|
| 0 | Workspace, health endpoint, CI file | Done | `b20f861` |
| 1 | Accounts, projects, validation, errors, models | Done | `ee5e88d` |
| 2 | Endpoints, URL safety, encryption, connection test, mock receiver | Done | `b633349` |
| - | **Code0 activity 3: endpoint security review** | Done, screenshot missing | `65ab66e` |
| 3 | Test suites and scenarios (API) | Done | `749a385` |
| 4 | Runs, worker, delivery, assertions, redaction, analytics API | Done | "feat: add run worker, delivery engine and analytics" |
| 5 | All React screens | In progress | |
| - | **Code0 activity 4: scenario builder component** | During Phase 5 | |
| 6 | Full QA, security checks, production serving | Not started | |
| - | **Code0 activity 5: a real bug or failing test** | During Phase 6 | |
| 7 | README, diagrams, screenshots, submission checklist | Not started | |

## Working rules

- For each phase: build, review, test, report, then commit.
- Never commit `.env` or secrets. Never push without the owner's permission.
- Pause at each Code0 activity until the owner provides the real output and screenshot. Never invent either.
- Never create a fake bug for activity 5.

## Waiting for the owner

- [ ] Screenshots for Code0 activities 1, 2 and 3
- [ ] "What I checked myself" notes in the three activity files
- [ ] Compare the plan with Frigga's original assignment email and deadline
- [ ] Decide whether `HOOKBENCH_ASSIGNMENT_AGENT_BRIEF.md` should be public
- [ ] MongoDB, or an Atlas address in `server/.env`
