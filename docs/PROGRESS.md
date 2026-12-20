# HookBench progress

Read this first when resuming in a new session. Design rules are in [DESIGN_DECISIONS.md](DESIGN_DECISIONS.md), and Code0 evidence is in [code0/ACTIVITY_LOG.md](code0/ACTIVITY_LOG.md).

**Now:** the project is built, tested and documented. What is left can only be done by the owner, see [SUBMISSION_CHECKLIST.md](SUBMISSION_CHECKLIST.md).

Code0 activity 5 is in progress: Code0 has fixed the message for emptied number fields, and the fix is reviewed and verified automatically. The screenshot, a check with the owner's own database, and the owner's own check are missing.

All screens work. Code0 activity 4 is in progress: Code0 has built the scenario form (`client/src/components/ScenarioEditor.jsx`), and it is reviewed, corrected and verified automatically. The owner's own check and the screenshot are missing.

| Phase | Work | Status | Commit |
|---|---|---|---|
| 0 | Workspace, health endpoint, CI file | Done | `b20f861` |
| 1 | Accounts, projects, validation, errors, models | Done | `ee5e88d` |
| 2 | Endpoints, URL safety, encryption, connection test, mock receiver | Done | `b633349` |
| - | **Code0 activity 3: endpoint security review** | Done, screenshot missing | `65ab66e` |
| 3 | Test suites and scenarios (API) | Done | `749a385` |
| 4 | Runs, worker, delivery, assertions, redaction, analytics API | Done | `aeeb990` |
| 5 | All React screens | Built. Waiting for the activity 4 evidence | `5cdbb73`, "feat: complete the scenario form" |
| - | **Code0 activity 4: scenario builder component** | In progress: owner's check and screenshot missing | "feat: complete the scenario form" |
| 6 | Full QA, security checks, production serving | Done | "fix: complete Phase 6 QA and security audit" |
| - | **Code0 activity 5: a real bug or failing test** | In progress: fixed and verified automatically. Owner's check and screenshot missing | "fix: show clear messages for number fields" |
| 7 | README, API reference, diagrams, screenshots, submission checklist | Done | "docs: add README, API reference and submission checklist" |

## Working rules

- For each phase: build, review, test, report, then commit.
- Never commit `.env` or secrets. Never push without the owner's permission.
- Pause at each Code0 activity until the owner provides the real output and screenshot. Never invent either.
- Never create a fake bug for activity 5.

## Waiting for the owner

- [ ] Screenshots for Code0 activities 1 to 5
- [ ] "What I checked myself" notes in the five activity files
- [ ] Check of the activity 5 fix with the owner's own database
- [ ] Compare the plan with Frigga's original assignment email and deadline
- [ ] Decide whether `HOOKBENCH_ASSIGNMENT_AGENT_BRIEF.md` should be public
- [ ] MongoDB, or an Atlas address in `server/.env`
