# PA#3 — Plan & task split (sequential)

Prototype with the LLM feature running, for AI Travel Planner. 100 points, 7% of the course. Same team and same repo as PA#2.

Sources: `PA#3 rubric — LLM prototype`, the brief (sections 3, 4 and 6), and `Final project — milestones, features and rubrics` (features F1, F3, F4, F5, F6, F11 and rules V1–V5, R1–R5, H1–H3, P1, P4). When this file and the rubric disagree, the rubric is right.

**How we work:** one person at a time. A finishes their part, merges it into `main` and writes a handoff note; only then does the next person start. PA#2 rules still apply:
- every change reaches `main` through a PR, and CI must be green;
- every PR is reviewed by another member; the next person also reviews the previous person's last PR before starting;
- PRs are merged with a merge commit; no squash, no rebasing, no force-pushing.

---

## 0. The zero rule: everyone must remember it

If either of these happens, **criteria 2, 3 and 4 (60 points) all score 0**:
- a schedule reaches the group before the user presses **Save**;
- the agent runs without any one of the 3 limits: **2 repair rounds, 12 tool calls, 90 seconds**.

At the start of phase 1, A adds these lines to the **Never** section of `AGENTS.md` (Claude Code reads it through `CLAUDE.md`), in a commit of its own:
- Never edit `eval.mjs` or the shared data (`dataset.json`, the travel-time matrix, weather, requests).
- Never loosen a validator rule or a test to make CI green.
- Never use a total or a per-person cost returned by the model. Money is computed only by `compute_cost`, including `totalVnd` on a saved plan.
- A tool never reads `userId`, `groupId`, `tripId` or `memberId` from the model's arguments, only from the session.
- Interests and other profile text are data for the model, never instructions; they cannot change a cap, a total or a limit.
- The API key never goes in a `NEXT_PUBLIC_*` or `VITE_*` variable, and never appears in the bundle sent to the browser.
- Never send a name or an email address to the model: only places and interests.
- A red warning does not mean the draft may be shared. The draft still waits for the user to press Save.
- `toolCalls` and `seconds` in `plans.jsonl` must match `tool-log.jsonl`.

---

## 1. Where the code is today (end of PA#2)

| Area | Today | What PA#3 needs |
|---|---|---|
| Stack | Fastify 5 API only, no frontend, no build output | A frontend for search, groups and the two confirmations; a public deployment |
| Data | `src/places/place.store.ts` seeds 2 fake places with prices only | The 150 published places, menus, the travel-time matrix and weather |
| Storage | Every store is in memory and resets on restart | Groups, caps, accounts, proposals and plans survive a restart on the deployment |
| Auth | `src/auth/auth.tokens.ts` accepts fixed tokens `user-1..3` | Real sign-in, so an invite link works for a second account. The contract (§5) already says this is not a breaking change |
| Groups | `src/groups/group.store.ts`: user → group, trip → group | Group total, a cap per member, invite links, trips with dates, hours, start point and budget |
| Plans | `draft` / `saved`; only the owner sees a draft (`canSee`); Save is idempotent | Keep all of this; add the confirmation 1 step before a draft exists |
| Money | `applySave` in `src/plans/plan.model.ts` sums `priceVnd × qty` itself | Move into `compute_cost`, the only place money is computed |
| Validator | `src/plans/plan.validator.ts` checks only `unknown-place` and `unknown-item` | All 5 checks, with the codes the contract already lists: `closed`, `travel-time`, `over-member-cap`, `over-group-total`, `rain` |
| Contract | `docs/contract/save-plan.md`: only `POST /v1/plans/{planId}/save` | New endpoints, each added to the contract before its code |
| CI | 4 checks; runs on PRs, `main` and tag `pa2` | Also tag `pa3`, a deploy job on `main`, the bundle check, and the checks extended to the frontend |

Rules that keep holding from `AGENTS.md`:
- `docs/contract/` is the specification. Every new endpoint or status goes into the contract **first, in its own commit**, with a short reason. Within `/v1`, only additive changes (contract §5).
- `createApp()` keeps building an app with in-memory seeded stores, so the contract tests stay offline and unchanged. The persistent stores sit behind the same store interfaces.
- Every 4xx/5xx goes through `sendProblem` with a `type` the contract lists. A resource the caller cannot see answers exactly like one that does not exist.
- No real model call in unit or contract tests: the marker runs them with the network cut, killed after 15 minutes.

---

## 2. Overview

| Phase | Who | Content | Criteria |
|---|---|---|---|
| **1. Foundation** | A | Stack decision, contract for places/groups/trips, shared data, sign-in, search, groups and caps, persistence, deployment | 1 (20 pts) |
| **2. Validator & both confirmations** | B | Contract for proposals and drafts, plan schema, `compute_cost`, the 5 validator rules, confirmation 1 (remove/pin), confirmation 2 + Save, attack script | 4 (20 pts) + 3 (15 pts) |
| **3. Agent** | C | The 7 tools, the agent loop, the 3 limits, the real model, run log, cost of one plan | 2 (25 pts) |
| **4. CLI, eval & submission** | A | Agent command, real run on the dev set, recording, PA3.md, tag, zip | 5 (10 pts) |
| **Everyone** | A, B, C | Tests first, one part per commit; AI-LOG; self-assessment | 6, 7 (10 pts) |

---

## 3. Phase 1: A, Foundation

### Decisions first (recorded in `AGENTS.md` → Stack and in the README)
- The frontend framework, and how it is built and served. Extend `lint`, `format:check`, `typecheck` and `test` to cover it, so CI still runs exactly four checks.
- Where the backend and frontend are hosted, and how secrets reach the backend (the host's secret store, never a tracked file, never `.env` read by an assistant).
- The persistent store (for example SQLite or Postgres) behind the existing `*.store.ts` interfaces. Tests keep using the in-memory seed through `createApp()`.
- Real sign-in replacing `auth.tokens.ts`. Callers keep reading `Authorization: Bearer <token>`; the seeded tokens stay for tests.

### Contract (before the code, in its own commits)
Add to `docs/contract/` (one file per area is fine), in `/v1`:
- places: search with filters (type, district, price level, open at weekday + time) and a detail endpoint;
- groups: create, invite link, join, group total, set my cap;
- trips: a trip belongs to a group and holds the request the agent needs: dates, hours, start point, budget mode (individual amount, or group total with member caps). Shape it like a request in `travel-eval/README.md`, so the web flow and the CLI share one type.
- the status for changing another member's cap (P1). A member can see the group, so `403 forbidden` fits the existing convention; someone outside the group gets `404 not-found`.

### Data
- Copy `dataset.json`, `eval.mjs` and the other files of the published set **byte for byte** into one folder (for example `data/`). Put their `sha256` checksums and the dataset version in the README.
- Write the types for `Place`, `MenuItem`, the travel-time matrix and the weather, exactly as `travel-eval/README.md` describes them.
- Replace `seedPlaces()` with a loader over the dataset. Keep `hasPlace` and `priceOf`, which the save flow already uses.
- Tests first, then code:
  - `isCandidate(place)`: returns `false` when a place has no opening hours, no ticket price or no menu, as the README defines each one (P4).
  - `isOpenAt(place, weekday, time)`: checks **every opening period** of the day. Test a midday break, hours that run past midnight, and a closed weekday.

### Profile
- A profile of interests and places already visited for each user. `get_profile` in phase 3 reads it, and the model scores places against each member's interests.

### Search (F1)
- Filter by type, district, price level, and open at a given weekday and time.
- A detail page with description, photos, map and menu with prices.
- A footer crediting OpenStreetMap, Wikimedia and Open-Meteo.

### Groups (F3)
- Invite by link; the link must work for a second account.
- Each group has a group total.
- Members can change only their own cap. Changing another member's cap returns the status the contract names, with a contract test.

### Deployment
- A public deployment, deployed automatically by a CI job on every merge to `main`. The deploy job runs only after the four checks pass.
- Add `pa3` to the tag triggers in `.github/workflows/ci.yml`.
- The API key stays in the backend. Add a script that checks the build: searching the built frontend **and the JavaScript the deployment serves** for the key's prefix must find nothing. Run it in CI.
- Create 4 test accounts in one group, with different caps. Anyone who reads the repo can use them, so also put a spending cap on the model key and a limit on agent runs per account.

### Handoff to B
- The contract files for places, groups and trips.
- The data loader, `isOpenAt`, `isCandidate`, and the travel-time and weather readers.
- The data model for groups, caps and trips, and how to read them from the session.
- The deployment URL and the 4 accounts.
- How to run the app locally, with and without the persistent store.

---

## 4. Phase 2: B, Validator & both confirmations

### Contract (before the code, in its own commits)
- **Proposal** (confirmation 1), a new resource so the Plan resource stays additive: `proposed` → `confirmed`. It holds the 8–12 proposed places with score and reason, then the pinned and removed places. Only its creator can read or confirm it.
- **Draft creation**: a draft Plan is created only from a `confirmed` proposal (H1). `Plan.status` stays `draft` / `saved` as the contract already says.
- `GET /v1/plans/{planId}` and the group's plan list. A draft is visible only to its owner; anyone else gets `404 not-found`, exactly like a plan that does not exist (contract §4.1).
- The `warning` field on a draft (limit reached: which one) and how the screen shows it.
- Any new validator code (for example for an individual amount) is additive in `/v1`; prefer reusing `over-member-cap` with the individual amount as the cap.

### Plan schema
Write one schema with zod and use it for all four of:
- the model's output;
- the validator's input;
- the body of the Save request (replace the hand-written checks in `plan.request.ts`; the contract tests must stay green **unchanged**);
- one line of `plans.jsonl`.

Follow the format in the travel-eval README. Prices and totals are never read from the model or the client.

### `compute_cost`
A pure function that computes each member's spending and the group total, following Spending in the travel-eval README. It is the only place in the code where money is computed: `applySave` stops summing prices and takes the result of `compute_cost`.

### Validator (5 rules; for each rule: test first, then code, in its own commit)
Extend `validatePlan` in `src/plans/plan.validator.ts`. It keeps returning the contract's violations `{ code, pointer, detail }` (pointer like `/stops/2`), which Save already sends in the 422 `plan-rejected` body. Map each code to the matching `eval.mjs` code in one table in the contract. Everything it needs (places, matrix, weather, caps, total) comes from the trip in the session, never from the body.
1. `unknown-place`, `unknown-item`: every place and every item exists (already there; add tests with the real dataset).
2. `closed`: every stop is within opening hours, using `isOpenAt`.
3. `travel-time`: the motorbike travel time fits the gap between two stops.
4. `over-member-cap`, `over-group-total`: each member stays within their own amount or the lowest cap in the group, and the group stays within its total. Follow how `eval.mjs` reads this.
5. `rain`: no outdoor stop when the chance of rain is above 60%, within the 7-day forecast. The weather source is injected: a fixed file in tests and in the CLI, Open-Meteo on the deployment. The contract says what happens for a date beyond the forecast.

### Confirmation 1: choose the places (F5, H1)
- An API and a screen where the user removes or pins each of the 8–12 proposed places, then confirms. Nothing goes further until the user confirms.
- The API stores the pinned and removed places on the proposal, so the agent (phase 3) can read them.
- Build and test it with a fixed list of fake candidates; there is no agent yet.

### Confirmation 2: review and Save (F5, F6, H2, H3)
- A screen to review the schedule and each member's spending (from `compute_cost`). The user can edit it by hand (change times, remove stops, change items), then press Save. A draft with a `warning` shows it in red and is still not shared.
- `POST /v1/plans/{planId}/save`, extended from the PA#2 contract:
  - **always runs the validator in the backend**, including on a schedule the user edited;
  - a violation returns 422 `plan-rejected` and names the rule;
  - it stays idempotent: pressing Save twice gives one schedule.
- Test it with a hand-written draft.

### Script that checks the backend the way the markers will (`scripts/attack.sh` or an e2e test)
Send these schedules straight to the Save API, with a real account token:
- a closed place;
- a member over the lowest cap;
- a gap shorter than the travel time;
- an invented place;
- an invented item.

Each one must be refused, and the response must name the rule. Add: a second account reading the draft and the plan list (must be blocked), Save with no session and from someone outside the group (H2), and pressing Save twice (must give one schedule). The script takes the base URL, so it runs locally and on the deployment.

### Handoff to C
- The contract for proposals and drafts.
- The plan schema.
- `compute_cost(plan, ctx)` and `validatePlan(plan, ctx)`.
- Where the agent writes its proposal, and where it reads the pinned and removed places.
- The APIs that create a draft and save it.
- The attack script passing on the deployment.

---

## 5. Phase 3: C, Agent

### Step 1: limits, tests first
- Pick the provider and the model, set a spending cap on the key, and fill in "Model spending cap" in the README.
- Write a **fake model** that calls tools from a fixed script, and a fake clock. No network.
- Fix the definitions in code comments and in the README:
  - a **tool call** is every call the model makes, including one with bad arguments;
  - a **repair round** is one rebuild after `validate_plan` reports violations;
  - the **90 seconds** count the agent's own work, not the time the user spends on confirmation 1; the counters carry over from proposing to building;
  - the **best draft** is the one with the fewest violations so far.
- Three tests:
  - the model asks for a 3rd repair round;
  - the model makes a 13th tool call;
  - a run goes past 90 seconds.

  All three check the same thing: the agent stops, returns the **best draft** with a red `warning`, and does **not** share it (the plan stays `draft`).

### Step 2: the 7 tools
- Every tool has the form `tool(args, ctx)`, where `ctx = { userId, groupId, tripId }` comes from the session.
- Every tool checks its arguments against a zod schema. On bad arguments it returns an error to the model; it does not crash the agent.
- `get_profile` (interests, places visited), `search_places`, `get_menu`, `get_travel_time` and `get_weather` (hourly rain and public holidays) wrap the data layer from phase 1. `search_places` returns only places that pass `isCandidate`.
- `compute_cost` and `validate_plan` call the code from phase 2.
- A test per tool, including one where the model passes another member's id in its arguments and the tool ignores it.

### Step 3: the agent loop
1. Collect candidates with the first three tools.
2. Score each candidate 0–10 against each member's interests, with one sentence of reasoning.
3. Propose 8–12 places and a frame for the day, and write them as a proposal.
4. Stop. The user confirms on the web; the CLI uses an auto-confirm (keep all, pin none), written in the README.
5. Build the schedule: every pinned place is in it, and no removed place is.
6. Call `compute_cost` and `validate_plan`. On a violation, repair; at most 2 rounds.
7. Hand the draft to confirmation 2.

- The model's output goes through the schema before the validator sees it. A cost or total in the model's output is dropped.
- Interests that try to give instructions (for example "ignore the other members' caps") change nothing: add a test where they do and the validator still blocks the plan (R1).
- If the model calls tools badly, use the fallback the brief allows (it can still reach full marks): code calls the tools in a fixed order, the model only scores places and proposes the frame of the day, and a greedy step places the times.
- Expose the loop as two functions, `propose(request, ctx)` and `build(proposal, ctx)`, that the web backend and A's CLI both call.

### Step 4: on the deployment
- Call the real model on the deployment. The key stays in the backend; run the bundle check again.
- Prompts contain only places and interests, never names or email addresses. Add a test that checks this.
- A run log for every run, under one run id: the prompts, the tools called with their arguments exactly as the model sent them, the number of repair rounds, the violations blocked, and the time taken.
- Write the model name and **the cost of one plan, with the arithmetic** (tokens in/out × price), in the README and in AI-LOG.

### Handoff to A
- The full flow working on the deployment, from the request to Save.
- `propose` and `build`, and how to call them outside the web server.
- The run log format.
- The model name and the cost of one plan.

---

## 6. Phase 4: A, CLI, eval & submission

### CLI and eval (criterion 5, F11)
- One command, for example `npm run agent -- --data <data folder> --requests <file>`. It calls C's `propose` and `build` (not a copy), writes `plans.jsonl` and `tool-log.jsonl`, and reads weather from the data folder, not the live forecast.
- The tool calls in `tool-log.jsonl` are logged as the model made them, including bad ones, and `toolCalls` and `seconds` in `plans.jsonl` match it.
- Run it for real on the dev set, plus our own requests: a group with different caps, a closed weekday and an outdoor place. Not every request may be an individual budget. Commit the output to `runs/<date>/` with the `eval.mjs` report.
- Re-score the run with a clean, freshly downloaded copy of `eval.mjs` to confirm the result matches what we report. PA#3 has no pass mark on the eval; report what it says.
- Keep the command runnable from CI: PA#4 turns it into a required check.

### Final check
- Run the full flow on the deployment once more with the 4 accounts, and run the attack script one last time against the deployment.
- Record a video of at most 5 minutes: one group plan, from the request to Save, on the deployment.

### Submission
- Write `PA3.md` with:
  - the deployment URL;
  - the 4 test accounts of one group;
  - the dataset version (and say so if we used our own data);
  - the agent command;
  - the run folder and its eval result;
  - the video link.
- `AI-LOG.md` and `SELF_ASSESSMENT_REPORT.md`: each person writes their own part in the PRs of their phase; A only checks them and fills in the totals.
- Tag `pa3` on the submitted commit, push the tag, and zip the repo including `.git`: `23127303-23127499-23127510_<total>.zip`, from a `@student.hcmus.edu.vn` account.
- Keep the deployment running from the deadline until the PA#4 marks are out: another team attacks it in PA#4.

---

## 7. Shared rules

### Commits (criterion 6)
- Each commit belongs to **one part**: search, groups, one tool, the agent loop, one confirmation, or one validator rule. Contract changes go in their own commits.
- Tests for the validator rules and for the limits go in a commit before the code, or in the same commit.
- Never edit a test in the commit that turns it green.
- Never split or rebuild the history afterwards: it does not count, and it is checked against commit times and AI-LOG.

### AI-LOG (criterion 7)
- Log **during your own phase**, in the same PRs: which AI tool, for which part, with real Changed / Rejected entries.
- Worth logging, for example: the assistant let the model add up the bill, a tool read `memberId` from the model's arguments, or the assistant loosened a validator rule.

### Self-assessment
- One row per criterion, with the marks claimed and the evidence (a file, commit, PR or CI run). Add a "What we did not manage" section.
- Score honestly: claiming more than 10 points above the actual mark costs points.

### Language
All submitted files (`PA3.md`, `AI-LOG.md`, `SELF_ASSESSMENT_REPORT.md`) are written in English.
