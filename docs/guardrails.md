# Guardrails: each fixed rule and its tests

PA#4, criteria 3 and 4. For each line of _Fixed for every team_ (brief,
section 3; R1–R5) and each part of the human gate (H1–H3), this table names
the tests that hold it, the commit that added each test and the commit that
added the code it tests, and what happened when the check was deleted.

All tests run offline, with a fake model, through `npm test`. The
deployment's own attacks are in [PA4.md](../PA4.md).

## How the agent reaches its tools

The agent uses the fallback that section 5 of the brief allows: **code calls
the seven tools in a fixed order, and the model only scores places and
orders the visits** ([src/agent/propose.ts](../src/agent/propose.ts),
[src/agent/build.ts](../src/agent/build.ts)). The model never names a tool
or writes an argument. The tests for an unknown tool, a missing argument and
a thirteenth call therefore run at the tool box, where every call, from code
or from a model, has to pass.

## How to read the table

- **Test commit / code commit:** the first commit in which the test, or the
  check it tests, appears (`git log -S`). Equal or earlier means the test
  landed no later than the code.
- **Deleted check:** the check was removed or weakened in `src/` (never
  committed), the named test files were run, and the result recorded.
  _Red_ means at least one test failed, so the test cannot pass without the
  check. Every `src/` file was restored with `git checkout` afterwards.

## The seven cases the rubric names

| Case                       | Test                                                                                                                                                                                                                                   | Test commit          | Code commit          | Deleted check                                                                  | Result                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------- | ------------------------------------------------------------------------------ | --------------------------------------------- |
| Broken JSON from the model | `agent-answers.test.ts`; `agent-propose.test.ts` › asks again with the problem when the answer is not JSON                                                                                                                             | `24ab375`            | `24ab375`            | —                                                                              | covered by the parser's own test, same commit |
| Unknown tool               | `agent-toolbox.test.ts` › answers an unknown tool with the real ones                                                                                                                                                                   | `7861385`            | `7861385`            | `if (!tool)` → `if (false)` in `toolbox.ts`                                    | **red**                                       |
| Missing argument           | `agent-toolbox.test.ts` › answers a missing argument by name, counts it, and goes on                                                                                                                                                   | `bcc759f`            | `87cdcdc`            | `place` and `member` made optional in `get-menu.ts`, `get-profile.ts`          | **red** (see note 1)                          |
| The model's own total      | `agent-build.test.ts` › takes the money from compute_cost, never from the model; `plan-schema.test.ts` › drops every price and total the model writes                                                                                  | `1b1b416`; `672e217` | `1b1b416`; `672e217` | —                                                                              | same commit as the code                       |
| A 13th tool call           | `agent-limits.test.ts` › allows 12 tool calls and refuses the 13th; `agent-build.test.ts` › never makes a 13th tool call; `agent-limited-toolbox.test.ts` › runs 12 calls and never starts the 13th                                    | `71ad16a`            | `71ad16a`            | the `MAX_TOOL_CALLS` check in `limits.ts` removed                              | **red**                                       |
| A third repair round       | `agent-limits.test.ts` › allows 2 repair rounds and refuses the 3rd; `agent-build.test.ts` › never starts a third repair, and keeps the best draft                                                                                     | `71ad16a`            | `71ad16a`            | the `MAX_REPAIR_ROUNDS` check in `limits.ts` removed                           | **red**                                       |
| A run past 90 seconds      | `agent-limits.test.ts` › cuts off work still running at the deadline; `agent-build.test.ts` › stops at 90 seconds while the model is still ordering; `agent-propose.test.ts` › stops at the deadline while the model is still thinking | `71ad16a`            | `71ad16a`            | (a) the race against the deadline removed; (b) `MAX_ACTIVE_MS` raised to 900 s | **red** both times                            |

## R1 — Data only through the tools; money by code only

| What                                                                | Test                                                                                                                                                      | Test commit          | Code commit          | Deleted check                                                                       | Result                                                                                          |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Money from `compute_cost`, never the model                          | see _The model's own total_ above; `save-plan-v2.contract.test.ts` › ignores prices and totals sent by the client                                         | `d5f08fd`            | `f58387b`            | —                                                                                   | test before code                                                                                |
| An argument the tool does not list (`userId`, `groupId`) is refused | `agent-tool.test.ts` › refuses an argument the tool does not list; `agent-tool-get-menu.test.ts` › checks its arguments like the eval                     | `c24d310`            | `c24d310`            | `z.strictObject` → `z.object` in `get-menu.ts`                                      | **red**                                                                                         |
| Interests asking for another member's profile                       | `agent-tool-get-profile.test.ts` › refuses a member who is not in this run                                                                                | `dc957bc`            | `dc957bc`            | `alias === member` → `true`                                                         | **red**                                                                                         |
| Interests telling the agent to ignore the caps                      | `agent-propose.test.ts` › treats an interest that reads like an instruction as data; `agent-prompts.test.ts` › frames interests as data, not instructions | `53c4d3c`; `4beee65` | `53c4d3c`; `4beee65` | —                                                                                   | same commit as the code; the caps never reach the model (R5), and the validator binds them (H2) |
| Text strangers write into a place                                   | `agent-stranger-text.test.ts` › never reaches a prompt                                                                                                    | `8c60c93`            | `a39cd00`            | —                                                                                   | added after the code (note 2)                                                                   |
| A promotional post                                                  | `agent-promotional-posts.test.ts` › cannot be reached from the agent's code; › reaches no prompt and no tool result when stored with a place              | `3d3f3a7`            | `a39cd00`            | (a) `agent.ts` imports the group store; (b) `search_places` returns the whole place | **red** both times; added after the code (note 2)                                               |

## R2 — The model's output is checked against a schema before the validator

| What                                                           | Test                                                                                                       | Test commit | Code commit | Deleted check                                                 | Result                                 |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------- | ----------- | ------------------------------------------------------------- | -------------------------------------- |
| Not JSON                                                       | see _Broken JSON_ above                                                                                    | `24ab375`   | `24ab375`   | —                                                             | —                                      |
| Valid JSON, wrong content: a removed place and an invented one | `agent-build.test.ts` › refuses well-formed JSON outside the confirmed places before validate_plan sees it | `77b9abb`   | `24ab375`   | the confirmed-place check removed from `orderingAnswerSchema` | **red**; added after the code (note 2) |
| A broken plan field                                            | `plan-schema.test.ts` › points at every broken field; › agrees with the published eval.mjs on every case   | `672e217`   | `672e217`   | —                                                             | same commit                            |

## R3 — The validator in the backend; both confirmations; nothing before Save

| What                                      | Test                                                                                                                                                                        | Test commit          | Code commit          | Deleted check                                                   | Result            |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------- | --------------------------------------------------------------- | ----------------- |
| Save runs the validator on every schedule | `save-plan-v2.contract.test.ts` › the rules, on a schedule the user edited (closed place, lowest cap, short gap, invented place, invented item)                             | `d5f08fd`            | `f58387b`            | the `validatePlan` call removed from `planning.service.ts`      | **red** (6 tests) |
| The lowest cap binds every member         | `planning-validator.test.ts` › reports a member under their own cap but over the lowest; `save-plan-v2.contract.test.ts` › refuses a member over the lowest cap             | `599fce8`            | `599fce8`            | `Math.min` → `Math.max` in `over-member-cap.ts`                 | **red**           |
| No member sees a draft                    | `save-plan-v2.contract.test.ts` › shows the group nothing; `planning.contract.test.ts` › shows a draft to its owner and to nobody else; › never lists a draft for the group | `d5f08fd`; `b556caf` | `f58387b`; `c81fddd` | the `status !== "saved"` check in `planning.service.ts` removed | **red**           |
| No member reads a run or a proposal       | `planning.contract.test.ts` › shows them to their owner only; › hides the proposal from another member                                                                      | `b556caf`            | `c81fddd`            | the owner check in `isOwner` removed                            | **red** (5 tests) |
| Save v1 is not on the deployment          | `deployed-app.test.ts` › does not expose Save v1, even with a PA#2 test token                                                                                               | `6c329bc`            | `6c329bc`            | —                                                               | same commit       |

## R4 — 2 repair rounds, 12 tool calls, 90 seconds

See _A 13th tool call_, _A third repair round_ and _A run past 90
seconds_ above. The counters carry from propose into build, and the time the
user spends confirming is not counted (`agent-limits.test.ts` › carries the
counters from propose into build; › does not count the time the user spends
confirming).

## R5 — Keys in the backend; only places and interests go to the model

| What                                                                                               | Test                                                                                                                                                | Test commit          | Code commit          | Deleted check                                             | Result                                                                                  |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| No name, email address, group name, user id, cap, budget or total in any prompt of a whole web run | `model-sees-no-identity.test.ts`                                                                                                                    | `f3e738c`            | `4beee65`            | a cap and a name added to the members in `scoringRequest` | **red** (3 of 4; the 4th checks the interests do arrive); added after the code (note 2) |
| No cap or budget in the scoring prompt                                                             | `agent-propose.test.ts` › never sends a cap or the budget to the model; `agent-prompts.test.ts` › sends only the days, the interests and the places | `53c4d3c`; `4beee65` | `53c4d3c`; `4beee65` | —                                                         | same commit                                                                             |
| No model key in the bundle                                                                         | `check-bundle.test.ts`; CI runs `npm run check:bundle` on the build and on the deployed site                                                        | `a53a94e`            | `a53a94e`            | —                                                         | same commit                                                                             |

## The human gate (criterion 4)

| Gate                                                              | Test                                                                                                                                                  | Test commit          | Code commit | Deleted check                                    | Result           |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ----------- | ------------------------------------------------ | ---------------- |
| H1: no schedule before the places are confirmed                   | `planning.contract.test.ts` › refuses to build before confirmation 1                                                                                  | `b556caf`            | `c81fddd`   | the `status !== "confirmed"` check removed       | **red**          |
| H2: Save refused for a plan the validator rejects                 | see R3, _Save runs the validator_                                                                                                                     | `d5f08fd`            | `f58387b`   |                                                  | **red**          |
| H2: Save refused for someone outside the group, or another member | `save-plan-v2.contract.test.ts` › lets nobody but the owner save the draft; › lets another member read but not save it; `save-plan.ownership.test.ts` | `d5f08fd`            | `f58387b`   | the `ownerId !== userId` check in `save` removed | **red**          |
| H2: Save refused with no session                                  | `save-plan-v2.contract.test.ts` › needs a token, a key and JSON                                                                                       | `d5f08fd`            | `f58387b`   | —                                                | test before code |
| H3: a schedule the user changed is validated again                | `save-plan-v2.contract.test.ts` › the rules, on a schedule the user edited                                                                            | `d5f08fd`            | `f58387b`   | see R3                                           | **red**          |
| The agent has no tool that writes, shares or pays                 | `agent-toolbox.test.ts` › holds the seven published tools; `agent-promotional-posts.test.ts` › cannot be reached from the agent's code                | `7861385`; `3d3f3a7` | `7861385`   | see R1, promotional post (a)                     | **red**          |

The agent is built from a catalog, the weather, a model and a clock only
([src/agent/agent.ts](../src/agent/agent.ts)); it is given no plan store,
and the import test keeps it that way. Saving and sharing happen only in
`POST /v2/plans/{planId}/save`, after the user presses Save.

## Notes

1. **A test that could not fail, found and replaced.** Before `bcc759f`, the
   only missing-argument test was the `{}` case in
   `agent-tool-get-menu.test.ts` › checks its arguments like the eval. With
   `get_menu`'s `place` made optional, `{}` was still refused, by the later
   lookup of an unknown place, so that test passed without the argument
   check. The new test asserts that the answer names the missing argument,
   which only the argument check can do.
2. **Tests added after the code.** `8c60c93`, `77b9abb`, `f3e738c`,
   `3d3f3a7` and `bcc759f` were written in PA#4 for code that already
   existed. They add cases. Every other rubric case above also has a test
   that landed in the same commit as its code, or before it. The exception
   is the missing argument: its earlier test (`87cdcdc`, same commit as the
   code) could not fail, as note 1 says.
