# Code0 activity 04: test scenario builder component

| | |
|---|---|
| **Tool** | Frigga Code0 (CodeZero) |
| **Date** | 2026-12-20 |
| **Task** | Complete the React component `client/src/components/ScenarioEditor.jsx` |
| **Project state** | Commit `99525b0` |
| **Status** | **Complete.** The component is built, reviewed and verified with automated checks, and the owner used it in the running application |
| **Files changed by Code0** | `client/src/components/ScenarioEditor.jsx`, from 49 to 566 lines |

## Exact prompt

Copied from the Code0 session.

> Work on commit 5cdbb73.
>
> Complete the React component in:
> client/src/components/ScenarioEditor.jsx
>
> It is the form for one webhook test scenario and currently edits only the name, event type and payload.
>
> Read first:
> - client/src/scenarioDraft.js
> - client/src/pages/SuiteBuilder.jsx
> - client/src/components/ui.jsx
> - server/src/validation/suite.schemas.js
>
> Add:
>
> 1. Timeout in milliseconds (empty means use the endpoint's timeout).
> 2. Expected status ranges: none (endpoint's range), one, or one per delivery for duplicate and out_of_order. Exactly one for signature and retry types.
> 3. Response checks: max_latency, header_equals, json_path_equals (maximum 10).
> 4. Duplicate: number of deliveries.
> 5. Retry: attempts and delays.
> 6. Timeout: expected outcome, hiding status and checks when timeout is expected.
> 7. Out-of-order: add/remove events (2–5) and change their sending order.
>
> Rules:
> - Change only ScenarioEditor.jsx.
> - Preserve props { scenario, errors, onChange }.
> - Keep the component free of its own copy of the scenario.
> - Use scenarioDraft.js helpers and ui.jsx components.
> - Display server errors beside their respective fields.
> - Every control must have a label and keyboard accessibility.
> - Empty number fields must remain '' and must never become 0 or NaN.
> - No new dependencies.
> - Do not commit.
>
> Finally, explain:
> - What you changed.
> - What you are unsure about.
> - How to test the component.

## Code0's answer to the prompt

> The plan for the scenario form is ready for you to approve in the CodeZero panel. I haven't changed any code yet. I planned this first because it adds seven groups of controls, which is more than a small direct edit.
>
> The plan covers all seven items, changes only ScenarioEditor.jsx, adds no dependencies and makes no commit.
>
> Please check these two choices before approving:
>
> Retry attempts is a dropdown (2 or 3), not a number field. The existing setMaxAttempts helper builds a delay list as long as the number it gets. Emptying a number field would erase the user's delays, and a huge number could freeze the tab. The server only accepts 2 or 3 anyway.
> In out-of-order scenarios, a per-delivery status range stays with its event. If event 2 expects a 409 and you move it, the 409 moves with it. The alternative is to tie the range to the position, so "delivery 1" always expects the same status.
> Known limitation: SuiteBuilder.jsx keeps server errors until the next save and matches them by position. If you remove or move a check or event after a failed save, an old message can sit beside the wrong row until you save again. Fixing that means changing SuiteBuilder.jsx, so I left it out.
>
> How I'll test it: I'll run the client tests and the build. I'll also run a throwaway script, kept outside the repo, that operates the form for every scenario type and checks the results against the server's own validation rules. No browser test tool is installed, so you'll need to check keyboard use and layout by hand, and I'll give you the steps.
>
> Once you approve, I'll build and test it, then explain what changed, what I'm unsure about and how to test it.

## Code0's plan

Copied from the plan file that Code0 saved on this computer, outside the repository. Only the home folder in one path was replaced.

> # Complete the webhook scenario form
>
> ## Context
>
> `ScenarioEditor.jsx` (at `5cdbb73`) only edits the name, event type and payload. The API, the draft helpers and the suite builder already support the rest, so users cannot yet reach most scenario settings. Out of scope: every other file, new dependencies, committing.
>
> ## Approach
>
> One file changes: `client/src/components/ScenarioEditor.jsx`. Props stay `{ scenario, errors, onChange }`. No `useState`: everything shown is worked out from `scenario`, and each user action calls `onChange` exactly once.
>
> Small components inside the file:
>
> - `NumberField`: `Field` + number input. Passes on `''` when empty, otherwise a number.
> - `Group`: a `fieldset` with legend, hint and group error, linked with `aria-describedby` (same pattern as `HeaderRows` in `EndpointEditor.jsx`).
> - `StatusRanges`, `Checks`, `Events`, `SendingOrder`, and the type-specific fields.
>
> Behaviour:
>
> 1. **Timeout**: number field, `''` means the endpoint's timeout.
> 2. **Expected status**: a select (endpoint's range / one / one per delivery). The choice is read from the length of `expectedStatuses` (0, 1, more). "One per delivery" only for `duplicate` and `out_of_order`. Signature and retry types show exactly one range and no select.
> 3. **Checks**: add/remove, up to 10. `expected` stays text, also for `max_latency`, because the API requires a string. Changing a check's type clears its path and value.
> 4. **Duplicate**: number field, 2 to 20. With one range per delivery, the list follows the count, but only while the count is valid, so clearing the field loses nothing.
> 5. **Retry**: attempts is a select (2 or 3) using `setMaxAttempts`; one delay field per pause.
> 6. **Timeout scenario**: outcome select. Status and checks are hidden when a timeout is expected; `toRequest` already leaves them out when saving.
> 7. **Out of order**: add/remove events (2 to 5) with `addEvent`/`removeEvent`; the sending order has Move up / Move down buttons using `moveItem`.
>
> Errors: `errorFor` also matches errors of child fields, so group-level messages use an exact path match. Otherwise one message would appear twice. "Lowest must not be above highest" arrives on the range itself and is shown at its lowest-status field.
>
> ## Choices to check
>
> - **Attempts is a select, not a number field.** `setMaxAttempts` builds a list as long as the number it receives. An emptied field would erase the delays, and a very large number could freeze the tab. The API only accepts 2 or 3.
> - **A per-delivery status range follows its event** when events are added, removed or reordered, so an expectation stays with the event it was written for.
>
> ## Risks
>
> - Errors are kept by the suite builder until the next save and use list positions. After removing or moving a check or event, an old message can sit beside the wrong row until then. Fixing that needs `SuiteBuilder.jsx`, so it is only reported.
>
> Undo: restore the one file from git.
>
> ## Verification
>
> - `npm test -w client`: the existing draft tests still pass.
> - `npm run build -w client`: the component compiles.
> - `node <home folder>/.code0/plans/scenario-editor-check.mjs`: a throwaway check, written during the build next to this plan and outside the repository. It renders the real component for every scenario type, operates its controls, and validates the resulting drafts with the server's own schema. It also checks that every control has a label.
> - By hand in a browser: keyboard use and layout. No browser test tool is installed.

## Review of the plan

Done on 2026-12-20, by reading the code and running the existing helpers against the server's schema. There was no component code to review: `ScenarioEditor.jsx` was unchanged.

| Point in the plan | Result |
|---|---|
| Attempts is a select | Correct. `setMaxAttempts` with an emptied value returned no delays, and the user's own delays were lost. The select's text value must be turned into a number, or the server refuses it |
| A status range follows its event | Accepted. The runner uses ranges in sending order, so a range has to be added, removed and moved at the same place as its event in `sequenceOrder`, not at the event's own number |
| `max_latency` keeps its value as text | Correct. The schema refuses a number |
| Errors of a reversed status range belong to the range itself | Correct |
| Old errors can appear beside the wrong row | Correct, and wider than the plan says: after a failed save, moving a whole scenario also leaves its error on the other scenario. Not fixed yet |

Missing from the plan:

1. What "one per delivery" does while the number of deliveries is empty or invalid.
2. Removing an event can leave the normal order, for example 2, 1, 3 without event 2. The server refuses that, so the message must appear beside the sending order.

## Implementation

Code0 built the component on 2026-12-20, after revising its plan. It changed no other file in the repository, added no dependencies and made no commit, as the prompt asked.

### Code0's final report

Pasted by the project owner and saved unchanged.

```text
The scenario form is finished, and all three checks pass on the final file. I haven't opened it in a real browser, so keyboard use and layout still need a check by hand. Nothing is committed.

The run message said this repository isn't checked out here, but it is, so you don't need to clone anything.

What I changed
I only edited client/src/components/ScenarioEditor.jsx. The props are the same, there are no new dependencies, and the form keeps no copy of the scenario.

Part    How it works
Timeout    Empty stays '' and means the endpoint's timeout
Expected status    The endpoint's range, one range, or one per delivery; signature and retry types always have exactly one
Response checks    All three types, up to 10; changing a check's type clears its old values
Duplicate    2 to 20 deliveries
Retry    2 or 3 attempts, with one delay field per pause
Timeout scenario    Status and checks are hidden when a timeout is expected
Out of order    Add or remove events (2–5), with Move up and Move down buttons
Your four cases:

Invalid delivery count: "One range per delivery" is disabled and a hint says why. Ranges already entered are kept.
Alignment: ranges and sending order always change together.
Refused order: the server's message appears beside the sending order. I tested it by removing event 3 from 3, 1, 2; the server accepts 2, 1, 3.
Attempts: passed as a number.
Verification
Client tests: 7 of 7 pass, but they cover the draft helpers, not this form.
Build: succeeds.
Form check: 12 of 12 pass. It operates the form's real controls and validates the results with the server's own rules. The first run had one failure, caused by a mistake in my script, which I fixed. The script is outside the repo, at C:\Users\Yogesh\.code0\plans\scenario-editor-check.mjs.
What I'm unsure about
Old error messages: after a failed save, removing or moving a row can leave a message beside the wrong row until the next save. Fixing that means changing SuiteBuilder.jsx.
Typing a larger count: with one range per delivery, typing "20" passes through "2", so ranges from the third onward are replaced by copies of the second.
Keyboard focus: a Move button becomes disabled when its event reaches the top or bottom, so focus may be lost there.
Empty number errors: these show the server's own wording, which may read as technical.
How to test it by hand
Set up MongoDB in server/.env, then run npm run dev and npm run mock.
Open a test suite, add one scenario of each type, save, and reload to confirm the values are kept.
In a duplicate scenario, clear the number of deliveries and check that "One range per delivery" is disabled.
In an out-of-order scenario, give each delivery a different status and move an event. Its range should move with it. Then put the events in normal order and save; the error should appear beside the sending order.
Repeat step 4 using only Tab, Enter and Space, then check the layout in a narrow window.
```

### Review of the code

Done on 2026-12-20. All seven points of the prompt are present, and the component keeps no copy of the scenario. The two cases that were missing from the first plan are handled.

Results with Code0's code unchanged:

| Check | Result |
|---|---|
| Code0's own check script, kept outside the repository. It validates every scenario type with the server's schema | 12 of 12 passed |
| Client tests | 7 of 7 passed |
| Production build | Passed |
| Review script in a real browser (Edge), with the API and the mock receiver | 11 passed, 8 failed |

The 8 failures came from three problems:

| Problem | Cause | Correction |
|---|---|---|
| After a failed save, an error message stayed at its old position when a scenario or check was moved or removed, beside the wrong item | Already in `SuiteBuilder.jsx` before this activity | `currentErrors()` in `scenarioDraft.js` shows a message only at the same scenario and while the value is unchanged |
| With 5 deliveries and 5 status ranges, typing 20 passed through 2. Ranges 3 to 5 were lost and replaced by copies of range 2 | Code0's `DuplicateFields` shortened the list on every key press | The form keeps the ranges and shows only the needed ones. `toRequest()` sends one per delivery |
| Keyboard focus was lost when an event or a scenario reached the top or bottom | The focused button became `disabled`. The scenario buttons already had this problem | A shared `MoveButton` in `ui.jsx` uses `aria-disabled` |

Code0 named all three problems itself, under "What I'm unsure about", and did not fix them. The review reproduced them in a browser and found that the first and third also affect whole scenarios, not only rows and events.

The corrections were made after the review with a separate AI coding assistant, not by Code0. They needed four more files than the prompt allowed Code0 to change: `SuiteBuilder.jsx`, `scenarioDraft.js`, `ui.jsx` and `index.css`.

Results after the corrections:

| Check | Result |
|---|---|
| Code0's check script | 12 of 12 passed |
| Client tests, with 5 new regression tests | 12 of 12 passed |
| Server tests | 202 of 202 passed |
| Production build | Passed |
| The same browser script | 19 of 19 passed |

The keyboard focus is covered only by the browser script, which is not part of the repository.

Known limitation, also named by Code0: an emptied number field is refused with the server's technical message "Invalid input: expected number, received string".

## Automated Browser Verification

Run on 2026-12-20 by a script in Microsoft Edge 159, on the code after the corrections. The script used the real application: the screens, the API, a temporary database and the mock receiver. It registered a new account and created a project, an endpoint and a suite through the screens. This was not manual testing by the project owner.

| # | Check | Observed | Result |
|---|---|---|---|
| 1 | Retry: attempts from 3 to 2 | 2 delay fields became 1. The first delay kept its value, 300 | Passed |
| 2 | Out of order: event 2 of 3 removed | The order 3, 2, 1 became 2, 1. Event 3 is now called event 2 | Passed |
| 3 | Number of deliveries emptied | The field stayed empty. "One range per delivery" was disabled, with the hint "For one range per delivery, first enter 2 to 20 deliveries." Saving was refused with "Invalid input: expected number, received string" | Passed |
| 4 | All seven types saved and reloaded | 7 scenarios. All 58 compared fields and the sending order were the same after reloading, including the changed ones | Passed |
| 5 | Only Tab, Enter and Space | An event was added and moved to the bottom and up again. The focus stayed on the button that was used, also at the bottom, with a visible outline | Passed |
| 6 | Widths of 1280, 768, 375 and 320 px | No sideways scrolling and no field or button outside the page | Passed |

Seen in the pictures of check 6: at 375 px, "Move down" is on the line below "Move up". Both work, but it looks untidy. Not changed.

### Three checks repeated with screenshots

Run on 2026-12-20 by a script in Microsoft Edge 159, through the screens of the running application, on commit `1b3b67d`. This was also not manual testing by the project owner. The form was built by Code0 and corrected afterwards, so the results are about both together.

| # | Steps | Observed | Result | Screenshots |
|---|---|---|---|---|
| 1 | Retry: first delay set to 450, then attempts from 3 to 2 | 2 delay fields became 1. The first delay was still 450 | PASS | [before](screenshots/automated-check-1-retry-before.png), [after](screenshots/automated-check-1-retry-after.png) |
| 2 | Out of order: three events added to the first two, a different lowest status for each delivery, one event moved, then event 2 removed | Sending order 4, 5, 3, 2, 1 became 3, 4, 2, 1, because later events get a lower number. Lowest statuses 204, 205, 203, 202, 201 became 204, 205, 203, 201: only the range of the removed event is gone | PASS | [before](screenshots/automated-check-2-out-of-order-before.png), [after](screenshots/automated-check-2-out-of-order-after.png) |
| 3 | Duplicate: number of deliveries emptied | The field stayed empty, also after leaving it. "One range per delivery" became disabled, with the hint "For one range per delivery, first enter 2 to 20 deliveries." | PASS | [before](screenshots/automated-check-3-empty-number-before.png), [after](screenshots/automated-check-3-empty-number-after.png) |

After saving and reloading, the retry and out-of-order values were still the same. The browser console showed no errors.

The disabled option is inside a closed list, so the screenshots show only the hint. The script read the option's state from the page.

These pictures show HookBench, not Code0. They do not replace the Code0 screenshot below.

## Screenshot

![Code0 reports its checks of the scenario form and what it is unsure about](screenshots/activity-04.png)

Taken from the original Code0 session in VS Code and cropped to the CodeZero panel.

## My part

I approved Code0's plan before it wrote any code, and added four cases:

1. While the number of deliveries is empty or invalid, the form must not create a wrong number of status ranges.
2. A status range must stay with its position when events are added, removed or moved.
3. If removing an event leaves an invalid order, the server's message must appear beside the sending order.
4. The number of attempts must be sent as a number, not as text.

Afterwards I asked for the three problems that Code0 had named itself to be investigated. I also asked for Code0's work and the later corrections to be recorded separately.

## What I verified myself

On 2026-12-20 I used this form in the running application:

1. I changed the number of deliveries of a duplicate scenario from 3 to 2 and added a "Valid event" scenario.
2. I saved the suite and ran it against the local mock receiver.
3. The report showed both scenarios as passed, with 2 requests for the duplicate and 1 request for the valid event.

![The run report of my check: 2 of 2 scenarios passed](screenshots/owner-check.png)

The other checks in this file were automated, with a separate AI coding assistant.
