# Post-mortem: the eval gate failed for an hour because its model quota ran out

A real event in CI on Thursday, December 17, 2026, the day PA#4 was due. Times
are Vietnam time (UTC+7); GitHub shows the same times in UTC, 7 hours earlier.

## 1. Summary

The required `Eval` check runs our agent with the real model. The free tier of
the CI project's model key allows about 500 requests a day; nine runs had used
474 of them, and the next runs failed whatever they were testing. We read the
first failure late, spent two more runs on the empty quota, and moved CI to a
key from a new project. No pull request could merge from 10:39 to 12:17.

## 2. Impact

- **Who:** the three of us. Pull requests [#28](https://github.com/NTTH7419/travel-planner/pull/28)
  and [#29](https://github.com/NTTH7419/travel-planner/pull/29) could not
  merge, and any other would have been blocked too.
- **How long:** 98 minutes from the first failed run to the first green one,
  of which 71 with the empty quota. The last 27 were a second, separate
  failure (12:17 in the timeline).
- **Users:** none. The deployment uses a key from another Google project, and
  the free tier's limits are per project.
- **Wrong schedules seen by a group:** none. An `Eval` run saves nothing, and
  a run without a usable model answer ends as `interrupted`, with no plan.

## 3. Timeline

| Time (Dec 17) | What happened                                                                                                           | Evidence                                                                                                                                                                                                                                                                                                                                                              |
| ------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 00:26         | First `Eval` run on the CI project's key                                                                                | [run 49859198040](https://github.com/NTTH7419/travel-planner/actions/runs/49859198040)                                                                                                                                                                                                                                                                                |
| 08:44–09:38   | Four more runs: the fix, and three repeats of one commit for PA#4                                                       | [run 49953184256](https://github.com/NTTH7419/travel-planner/actions/runs/49953184256), [run 49954633288](https://github.com/NTTH7419/travel-planner/actions/runs/49954633288) attempts 1–3                                                                                                                                                                           |
| 10:10–10:33   | Four more runs in 24 minutes: two pull requests, and two pushes to `main` that tested merged code again                 | runs [49965332327](https://github.com/NTTH7419/travel-planner/actions/runs/49965332327) (`main`), [49965486865](https://github.com/NTTH7419/travel-planner/actions/runs/49965486865), [49966860028](https://github.com/NTTH7419/travel-planner/actions/runs/49966860028) (`main`), [49968057598](https://github.com/NTTH7419/travel-planner/actions/runs/49968057598) |
| 10:34         | The usage page shows 474 requests. We record it as the cost of 7 runs and do not compare it with the limit              | [screenshot](../evidence/pa4-ci-usage.png), commit [`7574b89`](https://github.com/NTTH7419/travel-planner/commit/7574b89)                                                                                                                                                                                                                                             |
| **10:39**     | **First sign:** the tenth run, on #29, starts; both request sets fail, 37 of 54 model calls with `429`. Nobody reads it | [run 49969397609](https://github.com/NTTH7419/travel-planner/actions/runs/49969397609), failed at 10:46; the `run-log.jsonl` files of its [artifact](https://github.com/NTTH7419/travel-planner/actions/runs/49969397609/artifacts/17077253298)                                                                                                                       |
| 10:44         | We push again to #29; its run waits in the same queue and cancels #28's                                                 | commit [`201bf27`](https://github.com/NTTH7419/travel-planner/commit/201bf27), [run 49970091467](https://github.com/NTTH7419/travel-planner/actions/runs/49970091467) attempt 1, cancelled at 10:45                                                                                                                                                                   |
| 10:51         | We cancel #29's run by hand and start #28's again                                                                       | [run 49970170072](https://github.com/NTTH7419/travel-planner/actions/runs/49970170072), cancelled at 10:51; run 49970091467 attempt 2                                                                                                                                                                                                                                 |
| 10:56         | #28's dev set fails: only d01, d02, d03 and d05 have plans. In the whole run 65 of 73 model calls fail with `429`       | run 49970091467 attempt 2, step _Score the dev plans_, and the `run-log.jsonl` files of its [artifact](https://github.com/NTTH7419/travel-planner/actions/runs/49970091467/artifacts/17079780572)                                                                                                                                                                     |
| 10:59         | We suspect the daily limit, and the key's rate-limit page confirms it                                                   | [PA4.md, "What one CI run costs"](../../PA4.md)                                                                                                                                                                                                                                                                                                                       |
| 11:03         | Fix committed: `Eval` no longer runs on pushes to `main`                                                                | commit [`b7d235e`](https://github.com/NTTH7419/travel-planner/commit/b7d235e)                                                                                                                                                                                                                                                                                         |
| 11:12         | #29 is closed and folded into #28, so one run covers both                                                               | [#29](https://github.com/NTTH7419/travel-planner/pull/29)                                                                                                                                                                                                                                                                                                             |
| 11:50         | A key from a new project is in place. The dev set passes 12 of 12: **the quota problem is over**                        | [run 49978791074](https://github.com/NTTH7419/travel-planner/actions/runs/49978791074)                                                                                                                                                                                                                                                                                |
| 11:54         | The same run fails for another reason: request o10 got three broken JSON answers                                        | run 49978791074, artifact `own/run-log.jsonl`                                                                                                                                                                                                                                                                                                                         |
| 12:13         | The run log now records why each model answer stopped                                                                   | commit [`94a4a40`](https://github.com/NTTH7419/travel-planner/commit/94a4a40)                                                                                                                                                                                                                                                                                         |
| **12:17**     | **Resolved:** both sets pass, and #28 merges a minute later                                                             | [run 49981899141](https://github.com/NTTH7419/travel-planner/actions/runs/49981899141), [#28](https://github.com/NTTH7419/travel-planner/pull/28)                                                                                                                                                                                                                     |

## 4. Detection

A person noticed, by reading a failed job's score. That was at 10:59, 20
minutes after the first failing run started, and one run too late: #29's
failure at 10:46 already showed it. The job said only which requests had no
plan, which looks the same for a bug, an overloaded provider and a spent quota.

**Would the PA#5 alert catch it today?** In CI, no: the alert watches the
deployment. In CI the job's own log now names a rate limit (section 7). On the
deployment, yes: with no quota every run ends as `interrupted`, which counts as
a miss, and the alert opens once under 90% of the week's runs are good. The
dashboard also shows model requests in the last 24 hours against the free 500.

## 5. Root cause

**Mechanism.** One `Eval` run makes about 53 model requests: 24 plans with 2
each, plus repeats of refused or failed ones. The free tier counts requests per Google project per day,
and a new day starts at midnight Pacific time, 15:00 here. All nine complete
runs fell between two of those, so they shared one allowance:
9 × 53 ≈ 474 requests, and a tenth run needs more than the 26 that were left.

**Evidence.** Every failed model call in the two red runs says "rate limited by
the model provider (429)": 102 of 127 calls, and no other error. The 25 calls
that still got an answer fit the 26 requests we had left. A `429` does not say
which limit was hit; the key's rate-limit page showed it was the daily one.

**Why did we use nine runs by mid-morning?**

- `Eval` ran on every event, so each merge paid twice: once on the pull request
  and once more on `main`, for the same code. That was 2 of the 9.
- `main` requires branches to be up to date, so each merge makes every other
  open pull request run again.
- Three were repeats PA#4 asks for, on the same day as everything else.

**Why did nobody see it coming?** We had the number. At 10:34 we read 474
requests off the usage page to work out a price, and never put it beside the
limit. We also divided by 7 runs, forgetting the two on `main`, and so told
ourselves a run cost 68 requests. We knew the per-minute limit and had paced
the agent for it; nobody had written down the per-day one.

**Why did it take two more runs?** The failure had no reason attached. The
adapter knows a `429` from a `503`, but that stayed inside the run log, in an
artifact someone has to download.

## 6. Fix

- **Fewer runs:** [`b7d235e`](https://github.com/NTTH7419/travel-planner/commit/b7d235e),
  merged in [#28](https://github.com/NTTH7419/travel-planner/pull/28), runs
  `Eval` on pull requests and submission tags only.
- **A fresh allowance:** a key from a new Google project in the CI secret.

**Checked:** the next push to `main` skipped `Eval`
([run 49982589676](https://github.com/NTTH7419/travel-planner/actions/runs/49982589676)),
as did the one after
([run 50060611010](https://github.com/NTTH7419/travel-planner/actions/runs/50060611010)).
Six runs that day used the new key, and none ended with every request failing.
Two of them, on the `pa4` tag, failed because Gemini answered `503` "high
demand"; the third attempt passed
([run 50069575466](https://github.com/NTTH7419/travel-planner/actions/runs/50069575466)).

## 7. Follow-up

| Action                                                                                                                                                                                                                                     | Owner       | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stop testing merged code twice                                                                                                                                                                                                             | Hồ Tấn Quốc | Done, [`b7d235e`](https://github.com/NTTH7419/travel-planner/commit/b7d235e)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Detection:** the agent command ends with its count of model calls, rate limited and failed otherwise, so a red `Eval` names a spent quota in its own log ([main.ts](../../src/agent/cli/main.ts), [test](../../tests/agent-cli.test.ts)) | Hồ Tấn Quốc | Done, [#33](https://github.com/NTTH7419/travel-planner/pull/33)                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Detection:** model requests in the last 24 hours against the free 500, on the dashboard                                                                                                                                                  | Hồ Tấn Quốc | Done, [#33](https://github.com/NTTH7419/travel-planner/pull/33)                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Correct the published cost of a run: 9 runs, not 7, so 53 requests and $0.082, not 68 and $0.106                                                                                                                                           | Hồ Tấn Quốc | Done in the [README](../../README.md#the-eval-gate-in-ci). `PA4.md` keeps the figures it was submitted with                                                                                                                                                                                                                                                                                                                                                                                                      |
| Keep a spare key in a third project, for the week of marking                                                                                                                                                                               | Hồ Tấn Quốc | Closed, not done: we accept the free tier's daily limit and change the key when it runs out. On 2026-12-24 `Eval` failed again on [#40](https://github.com/NTTH7419/travel-planner/pull/40), after eight green runs that day ([run 51588962135](https://github.com/NTTH7419/travel-planner/actions/runs/51588962135)), and passed with a key from a new project ([run 51595922112](https://github.com/NTTH7419/travel-planner/actions/runs/51595922112)). We take it for the same cause; we did not read its log |
