# PA#5 — Task split for three people

Final build, running and observed, for AI Travel Planner. 100 points, 3% of the course. Due **Thursday, December 24, 2026, 22:00**. Marking window: December 25 to December 31, 22:00.

Sources: the Classroom notice, `PA#5 rubric — Final build and operations`, the brief (sections 3, 4 and 8), `Final project — milestones, features and rubrics`, and `PA#6 rubric` (it scores this same build). When this file and the rubric disagree, the rubric is right.

Each role builds its features end to end: contract, tests, API, screen. Who takes which role is not decided here.

| Role | Scope parts (brief section 4) | Rubric criteria led | Hands in |
| --- | --- | --- | --- |
| **A — Schedules** | 6 both modes, 7 editing together, 8 report a problem | 4 (15 points) | `docs/manual-vs-agent.md` |
| **B — Places and community** | 1 places, 2 accounts, 3 your places, 4 groups, 9 posts, 10 companions | Largest share of 2 | Walkthrough recording |
| **C — Operations** | 5 weather and holidays | 1 (10), 3 (20), 5 (20) | `PA5.md`, `ACCESS.md`, post-mortem, tag, zip |

Criterion 2 (25 points) is shared by all three. Criterion 6 (AI-LOG, 10 points) is shared too: each role logs its own work, and C assembles.

---

## 1. Rules for all roles

- Every change reaches `main` through a PR with green CI, reviewed by another role. Merge with a merge commit: no squash, no rebase, no force-push. To catch up, merge `main` into your branch.
- **Contract first.** Read `data/README.md`, then write or change `docs/contract/*.md` in its own commit, then the contract tests, then the code. Never change an existing test only to make it pass.
- What PA#3 and PA#4 marked must keep working: seven tools, two confirmations, the validator at every Save, 2 repair rounds / 12 calls / 90 seconds, nothing shared before Save.
- No key, name or email address in a logged prompt or any log line. **One leak caps criterion 3 at 4 of 20.**
- A resource the caller cannot see answers the same `404` as one that does not exist.
- `npm test` stays offline: no network, no database server, no real model.
- **Migrations:** the migrator refuses a file that sorts before one already applied. Do not reserve numbers. Take the next free number just before merging, merge one migration PR at a time, and apply it to production before the code that needs it.
- Shared files (`src/api.ts`, `src/deployed-app.ts`, `web/app/routes.ts`, `web/app/api.ts`, `package.json`, `README.md`, `AI-LOG.md`, `SELF_ASSESSMENT_REPORT.md`) change in small commits of their own.
- `web/app/routes/plan.tsx` and `src/plans/` belong to A. The only exception is C's recording call at Save (table below).

- **Scope cuts:** B reads the Facebook post *AI Travel Planner — questions for the product owners* (`#AWAD23KTPM1`). If a part of section 4 is cut, save the link for `PA5.md` and strike the part here. With no posted decision, all ten parts are required. The brief's "order for cutting" is only a suggestion. Nobody waits for this check.

### No role waits for another

Each role can start now, build, test, merge and deploy its own part with what is already on `main`. Where two parts meet, the seam below is fixed here, so both sides build to it separately.

| Seam | Fixed rule | Why nobody waits |
| --- | --- | --- |
| Events | Event shape: `at` (UTC), `level`, `service`, `type`, `runId` or null, `planId` or null, `payload` with no name, email or key | Each role writes its own events: A plan events, B match-score calls, C agent runs and the validator at Save. Each has its own table and migration |
| Trace page | URL `/runs/:runId/trace` | A links to the URL before the page exists. C builds the page from `planning_run_events`, already on `main` |
| Who opens traces and the dashboard | An allowlist of user ids in an environment variable, owned by C | C does not need B's account roles |
| Who reads problem reports | Members of the plan's group | A does not need B's account roles |
| Roles `business` and `admin` | Used only by posts and moderation | They stay inside B's part |
| Test accounts | The five PA#3 accounts are already on the deployment | A and C use them now. B adds the business and admin accounts |
| Code both A and C touch | `src/plans/planning.service.ts`: C adds only the call that records the validator run at Save | Small commit; whoever merges second merges `main` first |

**Joining the parts.** Small PRs, made when both sides are on `main`. They block nobody's own part:

- [ ] C adds A's plan events to the log search, so one id finds them.
- [ ] C adds B's match-score tokens and cost to model spend on the dashboard.
- [ ] A checks that the report's link opens C's trace page.

Only the submission needs everyone: the final cross-check, the tag, the recording and the zip (section 5).

---

## 2. Role A — Schedules (scope 6, 7, 8; criterion 4)

Folders: `src/plans/`, `src/planning/` (reuse only), a new `src/reports/`, `web/app/routes/plan.tsx`, the manual-mode screen, `docs/manual-vs-agent.md`.

### A1. Manual mode (F7)
- [ ] Change the contract: a plan can be created for a trip with no run and no proposal. Today `PlanV2.proposalId` is required and Save reads the run's identity from the proposal; a manual plan needs its own trusted participant snapshot.
- [ ] Screen: choose places from the same search, **drag and drop** stops to order them, set times, choose items for each member. Keep a keyboard or button way to move a stop.
- [ ] Save goes through the same Save v2 and `validatePlan`. Money comes from `computeCost`. No second write path.
- [ ] The manual plan is a private draft until Save, like the agent's.
- [ ] Contract tests: each validator rule refuses a manual plan too; another member gets `404` for the draft.

### A2. Editing together (F8)
- [ ] Change the contract: today only the owner can save. Allow any member of the group to edit a plan that is **already saved**. A draft stays owner-only and `404` to others.
- [ ] The client sends the `revision` it started from. The store compares it inside the same transaction as the update; a mismatch answers `409` with its own problem type and changes nothing.
- [ ] Screen on a conflict: say who changed the plan, keep the user's unsaved edits, show the current version, let the user choose. Never drop either side silently.
- [ ] Tests: two Saves from the same revision, one wins and one gets `409`; run it in the in-memory and PostgreSQL suites. An edit by a member is validated again (H3).
- [ ] Check Save's idempotency on the deployment: `savedKeys` lives in memory, so it is lost between Vercel instances. Pressing Save twice must still share one schedule.

### A3. Report a problem (F9)
- [ ] Any member who sees a saved plan reports a stop: closed, wrong price, too far, not a good fit, with an optional note.
- [ ] The report list, open to the plan's group, shows plan, stop, reason, time, and a **link to the log of that run** (`/runs/:runId/trace`). The report is also written as an event with that run's id, so it appears in the run's log.
- [ ] A manual plan has no run: link to its plan events instead.
- [ ] Tests: an outsider cannot report or read reports; the report carries the right run id.

### A4. Agent against manual mode: `docs/manual-vs-agent.md`
- [ ] Write A's own plan events on the server, in the shape of section 1, for: request opened (with the mode), Save refused (with the violation codes), Save accepted. Record the number of edits made before Save. **The time is request opened to Save, from these events, not a stopwatch.**
- [ ] Ten requests listed with id, dates, hours, starting point, budget and group. Say which come from the dev set. Use future dates on the deployment: a past trip is refused.
- [ ] Both modes for every request, on the deployment, by one named person. Say whether they had seen the request. **Alternate** which mode goes first.
- [ ] Per request: both times, violations blocked, number of edits, and the raw event lines of each run.
- [ ] Result: the median of agent time ÷ manual time, and whether it meets at most half. Report a miss as it is; it scores as well as a pass.
- [ ] At least one request where the agent lost, and why.
- [ ] An account can start 10 runs a day (`RUNS_PER_DAY`). Spread the runs over accounts or days so a retry is still possible.
- [ ] The markers repeat one request in both modes and look for it in our logs. Another member tries this from `PA5.md` alone.

---

## 3. Role B — Places and community (scope 1, 2, 3, 4, 9, 10)

Folders: `src/places/`, `src/profile/`, `src/groups/`, new `src/visits/`, `src/posts/`, `src/companions/`, and their screens.

### B1. Account roles
- [ ] Roles `member`, `business` and `admin`, stored in the database and checked by the API. No one can change their own role through the API.
- [ ] Seed marking accounts on the deployment: member 1, member 2 (same group), an outsider, a business account, an admin. Send them to C for `ACCESS.md`.

### B2. Check what exists (scope 1, 2, 4)
- [ ] **Photos:** the detail page needs photos, and the catalog import defines no photo assets. Check the deployment; if empty, import only openly licensed photos with author and licence, and keep the category placeholder for the rest.
- [ ] Detail page: description, photos, map, menu with prices. Credits for OpenStreetMap, Wikimedia and Open-Meteo.
- [ ] Sign in, set interests, reload: still there.
- [ ] Invite link opened by a second account; group total; each member sets only their own cap.

### B3. Your places (F2)
- [ ] Want-to-go list: add and remove a place.
- [ ] Check-in, and a map of the places visited. A check-in feeds `visitedPlaceIds`, which `get_profile` already reads.
- [ ] Reviews of 1 to 5 stars. **A review without a check-in is refused by the API** (P2), with its own problem type and a contract test.
- [ ] Reviews never reach the agent.

### B4. Posts (F10)
- [ ] Moment posts by members; likes and comments.
- [ ] Promotional posts by a business account only. They stay hidden from everyone but the author and admins until an admin approves them (P3). Test direct requests, not only the list.
- [ ] Promotional posts never influence the agent: `tests/agent-promotional-posts.test.ts` stays green, unchanged.

### B5. Travel companions (F10)
- [ ] Opt in and opt out. Only people who opted in appear, and only to others who opted in.
- [ ] An AI match score with a short reason. The model receives **interests only**: no name, email or numeric id. Check its answer against a schema, keep the score, and write tokens and cost as B's own events, in the shape of section 1. Define what the screen shows when the model is unavailable.
- [ ] Block (each disappears for the other) and report.
- [ ] Out of scope: private messages, chat, live location.

### B6. Walkthrough recording
- [ ] Write the script: every row of the criterion 2 table, plus one agent run for a group. One continuous recording, **at most 12 minutes**, on the public URL.
- [ ] Record it **after** `pa5` is tagged. See the note on the link in section 5.

---

## 4. Role C — Operations (scope 5; criteria 1, 3, 5; submission)

Folders: a new `src/observability/`, dashboard and trace screens, `.github/workflows/`, `scripts/check-deployment.ts`, `docs/postmortem/`, `PA5.md`.

### C1. Deployment (criterion 1)
- [ ] The version endpoint already exists: the deploy job writes the commit to `/revision.txt`. Name it in `PA5.md` and show the same hash in the page footer.
- [ ] Add `pa5` to the tag triggers in `ci.yml`.
- [ ] `PA5.md` says how to deploy, where the configuration of each environment lives, and how to go back to the previous release. **Rehearse the rollback once** and keep the output. Migrations are not undone by a rollback, so each must work with the previous release.
- [ ] **Keep `pa5` live.** Every push to `main` deploys, so nothing merges to `main` between the tag and the team's PA#6 slot. `OWNERS.md` (due December 27) goes on a branch, not on `main`.
- [ ] Check that the database, the host and the model quota survive the holiday week. Check the site every day.

### C2. Logs and traces (criterion 3)
- [ ] Build on `planning_run_events`, which already records every agent run on `main`. Add only what is missing, such as durations, tokens and the validator run at Save.
- [ ] Structured log lines: level, time, service, id. **One id finds every line of a run**, across the separate propose, build and Save requests.
- [ ] Trace page: each tool call as its own step (name, duration, structure correct or not), each model call (model, tokens or cost), each repair round, and the **final validator run at Save**.
- [ ] Recommended: our own pages over PostgreSQL, because the run events are already there. A hosted free tier is allowed if it is faster; check its retention covers December 31.
- [ ] Access: the allowlist of section 1, with a read-only account in `ACCESS.md`. An ordinary member cannot open another group's trace.
- [ ] A test that no name, email or key appears in any recorded line of a whole web run.

### C3. Dashboard, SLO and alert (criterion 3)
- [ ] Every metric the rubric lists: plans per hour; plan time p50 and p90; share of tool calls with the correct structure; repair rounds; violations the validator blocked; runs stopped by the 12-call or 90-second limit; model errors and timeouts; **model spend against our cap**.
- [ ] One SLO in `PA5.md`, for example 90% of plans returned within 60 seconds, with its window.
- [ ] An alert on that SLO which **has fired at least once**. Keep the notification; its time must match the logs. If it was triggered on purpose, say so.
- [ ] Something must check the SLO on a schedule. Test both cases: healthy data stays quiet, a breach fires.

### C4. Weather and holidays (scope 5)
- [ ] A request on a rainy afternoon: no outdoor stop in an hour above 60%. If the real forecast has no such hour, show the test and say so.
- [ ] A public holiday: January 1, 2027 is in the fixed table and close to the marking window. Check that the plan takes it into account and that the user can see it, not only that the tool returns it. Show it on the trip or proposal screen, not in A's `plan.tsx`.

### C5. Post-mortem: `docs/postmortem/<YYYY-MM-DD>-<slug>.md` (criterion 5)
- [ ] Pick a **real** event. Strong candidate: on December 17, 2026 the CI project ran out of free model quota in the middle of a run of PR #28 (run 49970091467, in `PA4.md` section 1). An invented incident scores 0.
- [ ] Seven sections: summary; impact (who, how many, how long, did a group ever see a wrong schedule); timeline with time zone; detection; root cause; fix; follow-up.
- [ ] **Every timeline entry points at evidence** (log line, commit, CI run, message), and the times match it.
- [ ] Root cause is a mechanism, past the first "why". The fix links a commit or PR and a check that it worked.
- [ ] Say whether today's alert would catch it. Each follow-up has an owner and a status; at least one is done and linked, and one changes detection.
- [ ] The person who handled the event reviews the timeline.

### C6. Submission
- [ ] `PA5.md`: public URL and version endpoint; deploy and rollback; each cut part with its link; observability link; SLO and alert; links to `docs/manual-vs-agent.md`, the post-mortem and the recording.
- [ ] `ACCESS.md`: accounts for each role, a second member of the same group, read-only access to observability. Add it to `.gitignore` **before** creating it. Made for marking, never a real password.
- [ ] `AI-LOG.md`: an entry for each part, with real Kept, Changed and Rejected lines as `AGENTS.md` defines them; at least one thing the assistant got wrong and the check or log line that caught it; the production model and the **measured** cost of one plan.
- [ ] `SELF_ASSESSMENT_REPORT.md`: one row per criterion with evidence, and *What we did not manage*. Stay within ±10 of the real mark.

---

## 5. Tag, recording and zip

The recording is made after the tag, but its link must be inside the tagged `PA5.md`. So:

1. Before tagging, B uploads a placeholder video to Google Drive, shared with anyone who has the link. C puts that link in `PA5.md`.
2. Merge, tag `pa5` on the commit the deployment runs, push the tag, and check that the version endpoint shows the same hash.
3. B records the walkthrough and uploads it as a **new version of the same Drive file**, so the link does not change. Check the link signed out.
4. Zip the repository with `.git` and `ACCESS.md` as `23127303-23127499-23127510_<total>.zip`. Leave out `.env`, `marking.env` and `node_modules`.
5. One member submits from a `@student.hcmus.edu.vn` account. Late by up to 2 hours loses 20%.

---

## 6. Risks

| Risk | Plan |
| --- | --- |
| Too many features for the time | Each role builds its required parts in the order listed. If something must slip, it is promotional posts, then the companion score, then editing together. Without a posted cut it still counts as missing: one or two missing parts lower criterion 2 to 15–21, three or four to 7–14 |
| Two migrations merge in the wrong order | One migration PR at a time, numbered just before merge |
| Model quota runs out during the 10 requests or the marking window | Check usage daily; keep CI and production on separate projects; keep CI runs few on the last day |
| The deployment is down when marked | Two tries on different days; down once caps criterion 1 at 4. The recording is the only fallback |
| A commit after `pa5` reaches production | Nothing merges to `main` after the tag |

---

## 7. Final check (all)

- [ ] `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` green on the tagged commit; `Eval` green on the tag.
- [ ] `node data/travel-eval/eval.mjs --data data --check-data` prints `PASS`.
- [ ] The version shown on the deployment equals `git rev-parse pa5^{commit}`.
- [ ] Another role has tried every row of the criterion 2 table on the deployment, with separate accounts, and reloaded to see the data is kept.
- [ ] `npm run check:bundle -- --url https://travelplanner-fit.vercel.app` finds no key.
- [ ] A new run, started by someone other than C, can be found by one id: logs, trace and dashboard.
- [ ] `git ls-files | grep -E 'ACCESS|marking|^\.env$'` prints nothing, and the zip contains `ACCESS.md`.
- [ ] Each member can explain their own part without the assistant: PA#6 gives 60 of 100 points for that.
