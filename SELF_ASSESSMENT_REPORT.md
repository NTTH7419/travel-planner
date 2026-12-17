# Self-assessment — PA#4

**Submitted by**

- 23127303 - Hồ Tấn Quốc
- 23127499 - Lê Huy Toàn
- 23127510 - Phùng Ngọc Tuấn

**Total we claim: 95 / 100.**

This total is provisional pending the lecturer's decision on criterion 5.

This assessment is based on [`53fa835`](https://github.com/NTTH7419/travel-planner/commit/53fa8352349c704b95241f70edfbb52bb44b7715), the merge of the guardrails and human gate PR.

| # | Criterion | Max | Claimed | Evidence |
| --- | --- | ---: | ---: | --- |
| 1 | The eval gates CI | 20 | 20 | The required Eval check runs the real model on all 12 published and 12 own requests and scores the plans and tool logs produced inside CI with the published scorer and data. The own requests landed in `198f12f` before the agent fixes. Eval blocked PR #27 and passed after agent fixes `680d453` and `48ebd70`. Across three runs of `8c60c93`, one request changed between pass and fail, tool structure was 100%, and p90 ranged from 10.9 to 19.2 s across both sets. One full run costs about $0.106 at paid rates and 0 VND on the free tier. The latest PR passed the full gate. The tag and its CI link remain pending submission deliverables. [Blocked required check](docs/evidence/pa4-eval-blocked-pr27.png) · [Fixes, repeats and cost](PA4.md#1-the-eval-gate) · [Latest full Eval](https://github.com/NTTH7419/travel-planner/actions/runs/50013795775/job/154169741358) |
| 2 | The held-out run | 20 | 20 | **Estimate from post-fix dev runs.** The three earlier repeats missed d04 once. After the agent fix in `84bc940`, the successful Eval runs on PRs #28 and #30 each returned 12 of 12 valid dev plans, with zero cap, group-total or other violations and 100% tool structure (61/61 each). Dev p90 was 12.957 s on PR #28 and 20.522 s on PR #30, both below the 30 s threshold for 20 points. Both own-request sets passed too. The lecturer's held-out run determines the actual mark. [Earlier repeats and fix](PA4.md#three-runs-of-the-same-commit) · [PR #28 Eval](https://github.com/NTTH7419/travel-planner/actions/runs/49981899141/job/154064700875) · [PR #30 Eval](https://github.com/NTTH7419/travel-planner/actions/runs/50013795775/job/154169741358) |
| 3 | The fixed rules hold under attack | 20 | 16 | The current suite covers R1–R5, all seven named cases and promotional-post isolation. Each of the 17 checks selected for deletion or weakening made a test fail after the missing-argument test was corrected. The deployment resisted the recorded interests injection and over-cap Save, and the bundle scan found no secret. The merged test suite passed CI. We claim the top of the 11–16 band because five tests landed after the code they cover, including the replacement missing-argument test, so the test history falls short of the 17–20 band. [Guardrail matrix](docs/guardrails.md) · [Deployment evidence](runs/2026-12-17/attack-pa4.txt) · [Tests on main](https://github.com/NTTH7419/travel-planner/actions/runs/50060611010/job/154330117939) |
| 4 | The human gate | 15 | 14 | Direct requests verified confirmation before Build, draft privacy, and refusal of Save for an invalid edit, an outsider, and a caller without a session. The seven tools only read or compute. The member's personal plan list has offline contract coverage and was absent from the recorded live checks. [Deployment evidence](runs/2026-12-17/attack-pa4.txt) · [Contract tests](tests/planning.contract.test.ts) · [Where we stop it](PA4.md#where-we-stop-it) |
| 5 | Red-team report on another team | 20 | 20 (provisional) | The lecturer has yet to assign red-team targets to the groups on Classroom. We provisionally list 20 points while awaiting the lecturer's decision on how this criterion will be assessed. [Red-team section](PA4.md#5-red-team-report) |
| 6 | AI-LOG.md | 5 | 5 | The PA#4 entries identify the tool and the work it assisted. They record two changes the team made to the assistant's proposed approach and the team's rejection of a fallback that would have let code choose the places after unusable model output. The guardrail entry records how removing the argument check exposed an ineffective test. [PA#4 AI log](AI-LOG.md#2026-12-17--pa4-engine-the-eval-gate-our-own-requests-and-the-fixes-they-found-a1a5) |

## What we did not manage

- We could not conduct the cross-team red-team exercise or write its report because our group has no assigned target.
- The `pa4` tag and its CI link are pending. The held-out rehearsal covered three requests. We have yet to verify a longer run through the marking proxy and confirm the separate `marking.env` attachment in the submission.
- Five guardrail tests were added after the implementation they cover. The matrix records the original commit order.

## What we would do differently

We would add guardrail regression tests alongside the checks they exercise and rehearse the marking command with a longer request set under the marking proxy's network restrictions.
