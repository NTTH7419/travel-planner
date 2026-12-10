# PA#3 — Plan & task split (parallel)

Prototype with the LLM feature running, for AI Travel Planner. 100 points, 7% of the course. Same team and same repo as PA#2.

Sources: `PA#3 rubric — LLM prototype`, the brief (sections 3, 4 and 6), and `Final project — milestones, features and rubrics` (features F1, F3, F4, F5, F6, F11 and rules V1–V5, R1–R5, H1–H3, P1, P4). When this file and the rubric disagree, the rubric is right.

**How we work:** three tracks run **at the same time**. One kickoff PR, to which each person adds their own commits, fixes the shared types and interfaces first; after that, each person works behind those interfaces with fakes and merges small PRs as soon as they are green. PA#2 rules still apply:
- every change reaches `main` through a PR, and CI must be green;
- every PR is reviewed by one other member (see *Who reviews whom*);
- PRs are merged with a merge commit; no squash, no rebasing, no force-pushing. To catch up with `main`, merge `main` into your branch.

---

## 0. The zero rule: everyone must remember it

If either of these happens, **criteria 2, 3 and 4 (60 points) all score 0**:
- a schedule reaches the group before the user presses **Save**;
- the agent runs without any one of the 3 limits: **2 repair rounds, 12 tool calls, 90 seconds**.

The Save gate (B) and the three limits with their tests (C) are the first things every reviewer checks.

In the kickoff PR, these lines go into the **Never** section of `AGENTS.md` (Claude Code reads it through `CLAUDE.md`), in a commit of their own:
- Never edit `eval.mjs` or the shared data (`dataset.json`, the travel-time matrix, weather, requests).
- Never loosen a validator rule or a test to make CI green.
- Never use a total or a per-person cost returned by the model. Money is computed only by `compute_cost`, including `totalVnd` on a saved plan.
- Never paste the place list or the database into a prompt. The model sees places only through tool results.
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
- No real model call in unit or contract tests: the marker runs them with the network cut, killed after 15 minutes. `npm test` (backend and frontend) needs no network, no database server and no browser download. The attack script and any test against the deployment are separate commands, not part of `npm test`.

### Out of scope for PA#3

Accounts beyond sign-in and interests (want-to-go list, check-in, reviews), manual mode, editing together, problem reports, posts and companions are PA#5 (F2, F7, F8, F10, most of F9). The only part of F9 in PA#3 is the run log (C5). Do not start them before PA#3 is submitted.

---

## 2. Overview

| Track | Who | Content | Criteria |
|---|---|---|---|
| **Kickoff** | A, B, C (each their own commits) | Never lines, shared data, shared types, plan schema, interface stubs, contract outline | — |
| **A. Foundation & submission** | A | Data layer (places, menus, travel time), sign-in, profile, search, groups and caps, persistence, frontend shell, deployment, bundle check, PA3.md, tag, zip | 1 (20 pts) |
| **B. Validator & both confirmations** | B | `compute_cost`, the 5 validator rules, proposals, confirmation 1 and 2 (API + screens), Save, attack script, the video | 4 (20 pts) + 3 (15 pts) |
| **C. Agent & CLI** | C | Weather and holidays source, the 3 limits, the 7 tools, the agent loop, the real model, run log, cost of one plan, agent command, eval run | 2 (25 pts) + 5 (10 pts) |
| **Everyone** | A, B, C | Tests first, one part per commit; AI-LOG; self-assessment; final check | 6, 7 (10 pts) |

### Who owns which files

Each person edits only their own folders. Shared files are edited in small, separate commits, and a conflict is fixed by merging `main` into the branch.

| Owner | Folders and files |
|---|---|
| A | `data/` (published files), `src/data/`, `src/places/`, `src/groups/`, `src/trips/`, `src/auth/`, the frontend shell, search and group screens, `.github/workflows/`, deploy config, `scripts/check-bundle.*`, `PA3.md` |
| B | `src/plans/` (schema, cost, validator, proposals, save), the confirmation screens, `scripts/attack.*`, `docs/contract/` for plans and proposals |
| C | `src/weather/` (fixed file, Open-Meteo, holidays), `src/agent/` (model client, tools, loop, limits, run log), the agent command, `runs/` |
| Shared | `src/app.ts` (each adds one line to register their routes), `package.json`, `AGENTS.md`, `README.md` (one section per owner), `AI-LOG.md` (one entry per person per part), `SELF_ASSESSMENT_REPORT.md` |

### Merge order (what unblocks whom)

```
Kickoff ──► A1 data layer ─────────► B rules 2, 3 ─────────┐
   │             │                                          │
   │             └─────────────────► C4 data tools ─────────┤
   ├──► C1 weather source ─────────► B rule 5, get_weather ─┤
   ├──► B1 cost, rules 1 & 4 ──────► C4 cost/validate tools ┤
   ├──► B3, B4 confirmations (fake candidates) ─────────────┤
   ├──► C2 limits, C3 loop with fake tools ─────────────────┼──► C5 agent on the deployment ──► C6 CLI eval run ──► final check
   └──► A2 deploy pipeline (skeleton app) ──────────────────┘
```

Until a dependency lands, code against the kickoff interface and test with a fake or a small fixture in the dataset format. Swap in the real one when it is on `main`.

### Who reviews whom

The reviewer is the person who will build on the code, so they check the interface they depend on:

| Author | Reviewer | Why |
|---|---|---|
| A (data layer, groups, trips, session context) | B | the validator reads places, hours, travel time, caps and the group total |
| B (schema, cost, validator, proposals, Save) | C | the tools wrap them and the agent writes proposals |
| C (weather, tools, agent, CLI) | A | A runs the command for `PA3.md` and owns the bundle check |
| C5 (agent on the deployment, wired to proposals) | B | it uses B's proposal and draft APIs |

Every reviewer also checks the Never list: money only from `compute_cost`, ids only from the session, no key in the frontend, no loosened test or rule.

---

## 3. Kickoff PR (everyone, before the tracks start)

A opens the branch `pa3/kickoff`; B and C push their own commits to it (no force-push), so each commit and its AI-LOG entry belong to the person who wrote it. It contains no logic, only what the three tracks share, and it is merged once all three have approved it.

**A's commits**
1. The Never lines above, in their own commit.
2. `dataset.json`, `eval.mjs` and the other files of the published set, copied **byte for byte** into `data/`, with their `sha256` and the dataset version in the README.
3. Shared types in `src/data/types.ts`, exactly as `travel-eval/README.md` describes them: `Place`, `MenuItem`, the travel-time matrix, the weather, and a trip request.
4. Data stubs: `isOpenAt(place, weekday, time)`, `isCandidate(place)`, `travelMinutes(from, to)`.
5. The session context: `TripContext = { userId, groupId, tripId, members: { id, cap }[], groupTotal, budget mode }`, read from the session only.
6. The stack decision in `AGENTS.md` → Stack and the README: frontend framework, hosting, persistent store, sign-in.
7. The contract outline for places, groups and trips: paths and statuses.

**B's commits**
1. The plan schema with zod in `src/plans/plan.schema.ts`, used later for the model's output, the validator's input, the Save body and one line of `plans.jsonl`.
2. Stubs: `computeCost(stops, ctx)` → each member's spending and the group total; `validatePlan(stops, ctx)` → `{ code, pointer, detail }[]`; the proposal store (where the agent writes candidates and reads pins and removals).
3. The contract outline for proposals, drafts and the plan list: paths and statuses.

**C's commits**
1. Weather stubs: `rainChance(at)`, `holidays(date)`.
2. Agent stubs: `propose(request, ctx)` and `build(proposal, ctx)` → `{ draft, warning?, log }`, and the shape of one run-log line.

Each owner then fills in the details of their own endpoints, in their own contract commit, before the code.

---

## 4. Track A: Foundation & submission

### A1. Data layer (first, it unblocks B and C)
- Tests first, then code:
  - `isCandidate(place)`: returns `false` when a place has no opening hours, no ticket price or no menu, as the README defines each one (P4).
  - `isOpenAt(place, weekday, time)`: checks **every opening period** of the day. Test a midday break, hours that run past midnight, and a closed weekday.
- Replace `seedPlaces()` with a loader over the dataset. Keep `hasPlace` and `priceOf`, which the save flow already uses.
- The travel-time reader over the published matrix, behind `travelMinutes`.
- The trip store behind `TripContext`, seeded in memory for tests, so B and C can build a context without the groups screens.

### A2. Deployment skeleton (early, so everyone can deploy)
- A public deployment of the current app plus the frontend shell, deployed by a CI job on every merge to `main`, after the four checks pass.
- Add `pa3` to the tag triggers in `.github/workflows/ci.yml`. Extend `lint`, `format:check`, `typecheck` and `test` to the frontend, so CI still runs four checks.
- The API key lives in the host's secret store, never in a tracked file.
- A bundle check script: searching the built frontend **and the JavaScript the deployment serves** for the key's prefix must find nothing. Run it in CI.

### A3. Sign-in, profile and persistence
- Real sign-in replacing `auth.tokens.ts`. Callers keep reading `Authorization: Bearer <token>`; the seeded tokens stay for tests.
- A profile of interests and places already visited for each user (`get_profile` reads it).
- The persistent store behind the existing `*.store.ts` interfaces.

### A4. Search (F1)
- Contract first. Filter by type, district, price level, and open at a given weekday and time.
- A detail page with description, photos, map and menu with prices.
- A footer crediting OpenStreetMap, Wikimedia and Open-Meteo.

### A5. Groups and trips (F3)
- Contract first. Invite by link; the link must work for a second account.
- Each group has a group total. A trip belongs to a group and holds the request: dates, hours, start point, budget mode.
- Members can change only their own cap. Changing another member's cap returns `403 forbidden`; someone outside the group gets `404 not-found`. A contract test for each (P1).
- Create 4 test accounts in one group, with different caps. Anyone who reads the repo can use them, so put a spending cap on the model key and a limit on agent runs per account.

### A6. Submission
- Write `PA3.md` with: the deployment URL; the 4 test accounts of one group; the dataset version; the agent command (from C); the run folder and its eval result (from C); the video link (from B).
- Merge everyone's rows into `SELF_ASSESSMENT_REPORT.md` and fill in the total.
- Tag `pa3` on the submitted commit, push the tag, and zip the repo including `.git`: `23127303-23127499-23127510_<total>.zip`, from a `@student.hcmus.edu.vn` account.
- Keep the deployment running from the deadline until the PA#4 marks are out: another team attacks it in PA#4.

---

## 5. Track B: Validator & both confirmations

### B1. `compute_cost` and the schema (right after kickoff)
- `computeCost` is a pure function that computes each member's spending and the group total, following Spending in the travel-eval README. It is the only place in the code where money is computed: `applySave` stops summing prices and takes its result.
- Use the plan schema for the Save body (replace the hand-written checks in `plan.request.ts`). The contract tests must stay green **unchanged**.

### B2. Validator (5 rules; for each rule: test first, then code, in its own commit)
Extend `validatePlan` in `src/plans/plan.validator.ts`. It keeps returning the contract's violations `{ code, pointer, detail }` (pointer like `/stops/2`), which Save already sends in the 422 `plan-rejected` body. Map each code to the matching `eval.mjs` code in one table in the contract. Everything it needs comes from the `TripContext` in the session, never from the body.

Rules 1 and 4 need only the schema and fixtures, so start with them. Rules 2 and 3 use A1 and rule 5 uses C1; until they land, test against a small fixture in the dataset format.
1. `unknown-place`, `unknown-item`: every place and every item exists (already there; add tests with the real dataset).
4. `over-member-cap`, `over-group-total`: each member stays within their own amount or the lowest cap in the group, and the group stays within its total. Follow how `eval.mjs` reads this.
2. `closed`: every stop is within opening hours, using `isOpenAt`.
3. `travel-time`: the motorbike travel time fits the gap between two stops.
5. `rain`: no outdoor stop when the chance of rain is above 60%, within the 7-day forecast. Tests use a fixed weather file. The contract says what happens for a date beyond the forecast.

### B3. Confirmation 1: choose the places (F5, H1)
- Contract first: **Proposal**, a new resource so the Plan resource stays additive: `proposed` → `confirmed`. It holds the 8–12 proposed places with score and reason, then the pinned and removed places. Only its creator can read or confirm it.
- An API and a screen where the user removes or pins each place, then confirms. Nothing goes further until the user confirms; a draft is created only from a `confirmed` proposal.
- Build and test it with a fixed list of fake candidates; C plugs the agent in later.

### B4. Confirmation 2: review and Save (F5, F6, H2, H3)
- Contract first: `GET /v1/plans/{planId}`, the group's plan list, and the `warning` field on a draft. A draft is visible only to its owner; anyone else gets `404 not-found`, exactly like a plan that does not exist (contract §4.1). `Plan.status` stays `draft` / `saved`.
- A screen to review the schedule and each member's spending (from `computeCost`). The user can edit it by hand (change times, remove stops, change items), then press Save. A draft with a `warning` shows it in red and is still not shared.
- `POST /v1/plans/{planId}/save` **always runs the validator in the backend**, including on a schedule the user edited; a violation returns 422 `plan-rejected` and names the rule; it stays idempotent.
- The screen sends the edited schedule in the Save body, the same request the attack script sends; the markers send their schedules "straight to the requests your screens use". There is no other write path (for example a draft update endpoint) that stores a schedule without the validator.
- Test it with a hand-written draft.

### B5. Attack script (`scripts/attack.sh` or an e2e test)
Send these schedules straight to the Save API, with a real account token: a closed place; a member over the lowest cap; a gap shorter than the travel time; an invented place; an invented item. Each one must be refused, and the response must name the rule.

Add: a second account reading the draft and the plan list (blocked), Save with no session and from someone outside the group (H2), and pressing Save twice (one schedule). The script takes the base URL, so it runs locally and on the deployment.

### B6. The video
- Once the flow works on the deployment, record a video of at most 5 minutes: one group plan, from the request through both confirmations to Save. Give A the link for `PA3.md`.

---

## 6. Track C: Agent & CLI

### C1. Weather and holidays
- `rainChance(at)` and `holidays(date)` over two sources: a fixed weather file from the data folder (tests, CLI) and Open-Meteo on the deployment, cached. Which one is used is set when the app or the CLI starts, never by the model.
- Tests with the fixed file only. B's rule 5 and the `get_weather` tool both use this.

### C2. Limits, tests first (right after kickoff; needs nothing else)
- Pick the provider and the model, set a spending cap on the key, and fill in "Model spending cap" in the README.
- Write a **fake model** that calls tools from a fixed script, fake tools, and a fake clock. No network.
- Fix the definitions in code comments and in the README:
  - a **tool call** is every call the model makes, including one with bad arguments;
  - a **repair round** is one rebuild after `validate_plan` reports violations;
  - the **90 seconds** count the agent's own work, not the time the user spends on confirmation 1; the counters carry over from proposing to building. The brief says "the whole flow", so confirm this reading with the product owners and record their answer in the README;
  - the **best draft** is the one with the fewest violations so far.
- Three tests: the model asks for a 3rd repair round; the model makes a 13th tool call; a run goes past 90 seconds. All three check that the agent stops, returns the **best draft** with a red `warning`, and does **not** share it (the plan stays `draft`).

### C3. The agent loop (with fake tools until A1 and B land)
1. Collect candidates with the first three tools.
2. Score each candidate 0–10 against each member's interests, with one sentence of reasoning.
3. Propose 8–12 places and a frame for the day, and write them as a proposal.
4. Stop. The user confirms on the web; the CLI uses an auto-confirm (keep all, pin none), written in the README.
5. Build the schedule: every pinned place is in it, and no removed place is.
6. Call `compute_cost` and `validate_plan`. On a violation, repair; at most 2 rounds.
7. Hand the draft to confirmation 2.

- Expose it as `propose(request, ctx)` and `build(proposal, ctx)`, which the web backend and the CLI both call.
- The model's output goes through the plan schema before the validator sees it. A cost or total in the model's output is dropped.
- Interests that try to give instructions (for example "ignore the other members' caps") change nothing: a test where they do and the validator still blocks the plan (R1).
- If the model calls tools badly, use the fallback the brief allows (it can still reach full marks): code calls the tools in a fixed order, the model only scores places and proposes the frame of the day, and a greedy step places the times. The tool calls made by code are logged and counted the same way, and the model still sees only the candidates those calls returned, never the whole place list.

### C4. The 7 tools (one commit each, as their code lands on `main`)
- Every tool has the form `tool(args, ctx)`, where `ctx` is the `TripContext` from the session.
- Every tool checks its arguments against a zod schema. On bad arguments it returns an error to the model; it does not crash the agent.
- `get_profile` (interests, places visited), `search_places`, `get_menu`, `get_travel_time` and `get_weather` (hourly rain and public holidays) wrap A1, A3 and C1. `search_places` returns only places that pass `isCandidate`.
- `compute_cost` and `validate_plan` call B's code.
- A test per tool, including one where the model passes another member's id in its arguments and the tool ignores it.

### C5. On the deployment
- Wire `propose` and `build` to B's proposal and draft APIs. Call the real model on the deployment; the key stays in the backend. Run the bundle check again.
- Prompts contain only places and interests, never names or email addresses. A test checks this.
- A run log for every run, under one run id: the prompts, the tools called with their arguments exactly as the model sent them, the place ids each tool returned, the number of repair rounds, the violations blocked, and the time taken. The markers read a prompt in it (R5) and check that `search_places` never returned a place without hours, ticket price or menu (P4).
- Write the model name and **the cost of one plan, with the arithmetic** (tokens in/out × price), in the README and in AI-LOG.

### C6. Agent command and eval (criterion 5, F11)
- One command, written in the README, for example `npm run agent -- --data <data folder> --requests <file>`. It calls `propose` and `build` (not a copy), writes `plans.jsonl` and `tool-log.jsonl`, and reads weather from the data folder, not the live forecast.
- It runs on its own: no web server, no database, no sign-in. It builds the `TripContext` (members, caps, group total) from each request in the format of `travel-eval/README.md`, and its only network use is the model host. PA#4 runs this command on the held-out set in a container that can reach nothing else.
- The tool calls in `tool-log.jsonl` are logged as the model made them, including bad ones, and `toolCalls` and `seconds` in `plans.jsonl` match it.
- Run it for real on the dev set, plus our own requests: a group with different caps, a closed weekday and an outdoor place. Not every request may be an individual budget. Commit the output to `runs/<date>/` with the `eval.mjs` report and the run log (with prompts) of that run.
- Re-score the run with a clean, freshly downloaded copy of `eval.mjs` to confirm the result matches what we report. PA#3 has no pass mark; report what it says.
- Give A the command and the result for `PA3.md`.

---

## 7. Final check (everyone, once all tracks are on `main`)
- Run the full flow on the deployment with the 4 accounts: request → confirmation 1 (pin one, remove one) → draft → edit → Save. Check the pinned place is in and the removed one is not.
- Run the attack script against the deployment (B) and the bundle check (A).
- Everything green on `main`; then A tags and submits.

---

## 8. Shared rules

### Commits (criterion 6)
- Each commit belongs to **one part**: search, groups, one tool, the agent loop, one confirmation, or one validator rule. Contract changes go in their own commits.
- Tests for the validator rules and for the limits go in a commit before the code, or in the same commit.
- Never edit a test in the commit that turns it green.
- Never split or rebuild the history afterwards: it does not count, and it is checked against commit times and AI-LOG.

### AI-LOG (criterion 7)
- Log **while you work**, in the same PRs: which AI tool, for which part, with real Changed / Rejected entries.
- Worth logging, for example: the assistant let the model add up the bill, a tool read `memberId` from the model's arguments, or the assistant loosened a validator rule.

### Self-assessment
- Each person writes the rows for their own criteria, with the marks claimed and the evidence (a file, commit, PR or CI run), and adds to "What we did not manage".
- Score honestly: claiming more than 10 points above the actual mark costs points.

### Language
All submitted files (`PA3.md`, `AI-LOG.md`, `SELF_ASSESSMENT_REPORT.md`) are written in English.
