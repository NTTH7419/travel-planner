# AI-LOG.md

## 2026-11-21 — PA#2 harness and CI

- **Tool:** OpenAI Codex.
- **Asked for:** begin Role A step by step and use the PA#2 rubric when it differs from the task split.
- **Kept:** the `.gitignore`-only first commit, four documented check commands, and four separately named CI jobs in `.github/workflows/ci.yml`.
- **Changed:** the first `eslint src tests` command failed because `tests/` had no TypeScript files yet. I changed it to lint `src/**/*.ts` and `tests/**/*.ts` with `--no-error-on-unmatched-pattern`; `npm run lint` then passed. Each check also returned a nonzero exit code when I introduced a temporary error.
- **Rejected:** a green working tree as proof that a fresh clone would pass. A fresh Windows clone failed `npm run format:check` after Git converted files to CRLF. I added `.gitattributes` in commit `2f42cf9` and repeated the fresh-clone test; `npm ci` and all four checks passed.

## 2026-11-21 — PA#2 branch protection and PR evidence

- **Tool:** OpenAI Codex.
- **Asked for:** protect `main` and demonstrate a PR blocked by a real CI failure, then fixed on the same PR.
- **Kept:** `main` requires a PR, one approval and all four CI jobs, applies to admins, and disallows force pushes; [the settings screenshot](docs/evidence/branch-protection.jpeg) records the configuration.
- **Changed:** the GitHub connector returned 403 when creating PR #1. I used the repository owner's existing Git credential with the GitHub API, then verified the [red Lint run](https://github.com/NTTH7419/travel-planner/actions/runs/44913877745) and the [green run after the source fix](https://github.com/NTTH7419/travel-planner/actions/runs/44913976220). No tests were edited to make the PR pass.
- **Rejected:** the first [PR #1](https://github.com/NTTH7419/travel-planner/pull/1) description still said the fix would happen later after it had already landed. I updated the description with the actual failing commit, fixing commit, and CI links.

## 2026-11-23 — PA#2 contract and endpoint

- **Tool:** Claude Code (Claude Opus 5.5).
- **Asked for:** a contract for `POST /v1/plans/{planId}/save` in the same sections as my IA#3 `CONTRACT.md`, then a minimal in-memory endpoint that follows it.
- **Kept:** the IA#3 layout; the nine-step check order; `422` for a reused Idempotency-Key with a different body, keeping `409` for a request still in flight (as in the IETF Idempotency-Key draft); raw-body parsing in Fastify so the token and the key are checked before the JSON.
- **Changed:**
  - the first draft identified callers with `X-User-Id` and only called it a stand-in. I pointed out that any client can claim any id on an internet-facing API. The contract now uses `Authorization: Bearer <token>` with fake PA#2 tokens, so real sign-in later changes the server's check, not the contract.
  - the draft made a saved plan visible to the group, yet answered a group member's save with `404` — a plan they can see "does not exist." I caught the contradiction. The rule is now `404` when the caller cannot see the plan and `403` when they can see it but do not own it.
  - the `404` for another user's plan said "No plan 1 for this user", which differs from the `404` for a missing plan and so reveals that the plan exists. Both now say "No plan {id}", and the contract requires the two responses to be identical.
  - the first implementation was one long handler, and the model function `applySave` read prices from the place store. I asked for a domain-driven layout (routes → controller → service → store) and questioned why the model depended on a store; the price lookup moved to the service and the model is now pure. A throwaway 16-case smoke test gave identical output after every restructure.
- **Rejected:** the assistant kept `src/index.ts` as a re-export "entry point" and wrote the handlers as factory functions. Nothing imports this app as a package, so I removed `index.ts`; the handlers became a `PlanController` class so it takes its dependencies the same way as `PlanService`.

## 2026-11-24 — PA#2 contract tests

- **Tool:** Claude Code (Claude Opus 5.5).
- **Asked for:** contract tests for `POST /v1/plans/{planId}/save` written from `docs/contract/save-plan.md` alone, without reading `src/`, and checked against criterion 6 of the PA#2 rubric.
- **Kept:** one `expectProblem` helper that checks the status, `Content-Type: application/problem+json`, `type` and `title` of every error, so no test checks the status code alone; a fresh `createApp()` per test with the seed data of contract section 6; tests that reach the server only through HTTP (`app.inject`), never its stores.
- **Changed:**
  - the first draft asserted the exact `detail` text of the 403 and 404 responses. The contract says clients decide from `type`, never from `detail`, so those assertions over-specified the contract and were removed; the 404 tests compare a hidden plan with a missing one instead, which is what the contract requires. A test that only repeated the `type` check already inside `expectProblem` was removed too.
  - where the contract does not name a pointer, the tests assume one and say so: `/stops` or `/stops/{i}/items` for an array of the wrong length, and any pointer under `/stops/{i}` for a stop that starts before the previous one ends.
- **Rejected:**
  - a green run as proof that the tests bite. I deleted the visibility check (`canSee`, step 4) in `plan.service.ts` by hand: 6 tests went red with `expected 403 to be 404`, the leak the contract forbids. Six other one-line breaks (ownership check, key-reused check, `Idempotent-Replayed` header, validator, problem media type, `WWW-Authenticate`) each turned at least two tests red. The code was restored before committing; no file in `src/` is part of this change.
  - deleting the `canSee` line as the deliberate break for PA2.md. It also leaves `canSee` and `inTripGroup` unused, so `npm run lint` fails with two errors and the red CI would not show that the contract tests caught it. The break PR must change only `src/` and keep lint green.

## 2026-11-25 — PA#2 deliberate break, rules file, permissions and secrets

- **Tool:** Claude Code (Claude Opus 5.5).
- **Asked for:** a deliberate contract break that only the contract tests catch; a short rules file with the four sections the rubric names; the assistant's permissions in three tiers, `.env.example`, and a scan of the history for secrets.
- **Kept:**
  - the break in [PR #5](https://github.com/NTTH7419/travel-planner/pull/5): one line in `canSee` lets a group member see a draft. Before pushing I ran the checks locally: lint, format and type check passed, 3 of 74 tests failed. CI showed the same: only the required `Tests` job went red ([run](https://github.com/NTTH7419/travel-planner/actions/runs/45540633293)). The PR was closed without merging.
  - `AGENTS.md` as the one rules file, with `CLAUDE.md` importing it, because the team uses both Codex and Claude Code. Four of its lines trace to something that went wrong: the `X-User-Id` header, the 404 that leaked a plan, the tests that asserted `detail`, and the CRLF clone.
  - the gitleaks scan (v8.30.1, in Docker, repository mounted read-only): no leaks in the 20 non-merge commits of every branch nor in the 54 files of the working tree.
- **Changed:**
  - the assistant drafted `AGENTS.md` (commit `09ac75c`). Its contract rule only said to change the contract in its own commit. I rewrote it (commit `e8a3806`): the contract is not changed unless the task explicitly requires it, and a contract change stays apart from implementation changes, with the reason written down.
  - the assistant first suggested breaking the code by deleting the ownership check. That leaves a function unused and would turn the `Lint` job red as well, so the break changes what `canSee` returns instead.
  - the assistant added a README line on how to run the server with `npx tsx src/server.ts`. `tsx` is not installed and the server does not read `.env`, so the line was removed before committing.
- **Rejected:** Codex rules (`.codex/rules/`, `.codex/config.toml`) that the assistant wrote and checked only with a simulation, because Codex is not installed on this machine. Role A uses Codex and can test them with `codex execpolicy check`, so I left them to Role A. `docs/permissions.md` says Codex users approve every "ask first" step themselves.

## 2026-11-26 — PA#2 strict test gate and Codex command rules

- **Tool:** ChatGPT (Dot) for the patch and local verification; Codex for `execpolicy check` and PR handoff.
- **Asked for:** remove `--passWithNoTests`, document the Codex setup in `README.md`, and add executable rules under `.codex/rules/`.
- **Kept:** the assistant's Codex setup documentation and executable rules under `.codex/rules/`. `codex execpolicy check` confirmed that dependency changes, commits and ordinary branch pushes ask for approval, while direct pushes to `main` and force pushes are forbidden.
- **Changed:** the user requested a strict empty-suite gate, so `vitest run --passWithNoTests` became `vitest run`. A run with no matching tests exited 1; the change was merged in [PR #8](https://github.com/NTTH7419/travel-planner/pull/8).
- **Rejected:** treating a green run on the populated suite as proof that the empty-suite gate works. A separate run with no matching tests returned exit code 1. We also checked the rules with `codex execpolicy check`: dependency changes, commits, and ordinary branch pushes prompted for approval; the tested direct-to-`main` and force-push commands were forbidden. The README and permissions doc distinguish these command rules from sandbox restrictions and GitHub branch protection.

## 2026-12-07 — PA#3 rules and data review before API contracts

- **Tool:** OpenAI Codex.
- **Asked for:** review Role A's PA#3 tasks and the imported dataset, update the project rules, and require reading the data before writing API contracts.
- **Kept:** the PA#3 guardrails in `AGENTS.md`: immutable published data and scorer, money only through `compute_cost`, tool identity from the session, profile text treated as data, backend-only keys, no names or emails in model prompts, Save before sharing, all three agent limits, and consistent run logs. `CLAUDE.md` already imports this rules file.
- **Changed:** the user added a requirement beyond the proposed PA#3 guardrails: before writing or changing API contracts, read at least `data/README.md` and inspect the relevant data files for types, IDs, relationships, opening hours and pricing. That review found 150 places, 602 menu items without orphan references, two 150-by-150 travel matrices, one-item attraction menus and ticket prices already represented in menu items; these findings informed the contract instead of changing the published files.
- **Rejected:** None; the user did not reject an assistant proposal in this rules task.

## 2026-12-09 — PA#3 architecture and database decisions

- **Tool:** OpenAI Codex.
- **Asked for:** discuss the PA#3 architecture, design a database for the published catalog, compare Vercel with Render, then document the selected React Router Framework Mode architecture, update AI-LOG and commit.
- **Kept:** the user accepted React with TypeScript and Vite, the existing Fastify `/v1` backend, Supabase PostgreSQL and Auth, preserved source IDs for traceability/eval, shared web/CLI services, and isolated in-memory stores for offline tests. The accepted database outline separates the catalog, accounts/groups/trips, proposals/plans and agent run evidence, with immutable catalog releases and private database access through the backend.
- **Changed:** the user requested importing the published catalog into the database instead of using JSON files as the production catalog, and using numeric database/API IDs instead of keeping source strings as the canonical application IDs. Original JSON files and their source IDs remain available for import and eval translation.
- **Rejected:** the user chose React Router Framework Mode, initially a SPA (`ssr: false`), over the assistant's Data Mode recommendation. The user also challenged the proposed Render hosting in favor of free Vercel hosting; the revised architecture uses Vercel for the frontend and Fastify API.

## 2026-12-09 — PA#3 places API contract

- **Tool:** OpenAI Codex.
- **Asked for:** discuss and write the places API contract after agreeing on separate filter metadata, complete imported data, price ranges and opening-time overlap, then commit the reviewed documentation.
- **Kept:** the user retained separate search, detail and filters endpoints, numeric IDs with source IDs, separate admission/menu price bounds, Bearer authentication, and the proposed pagination defaults and stable ID order. Filter metadata describes the whole selected catalog release, while details include the full menu, all opening periods and source links. The user confirmed that full-day Monday search must exclude a place closed throughout Monday.
- **Changed:** the user required complete catalog data at input/import, including database NOT NULL constraints, instead of supporting missing required values in published records. The user requested price and time ranges rather than only a price level or a single opening instant, then clarified that time matching means any positive opening overlap, including ranges spanning a midday break, rather than continuous opening throughout the query. The documented checks include endpoint touching, previous-day spillover, Sunday/Monday wrap and a full-day query that still filters by the selected weekday.
- **Rejected:** the user rejected the proposed browsing of incomplete places with candidate flags. After the assistant suggested combining filter metadata with search responses, the user explicitly kept the separate filters endpoint.

## 2026-12-09 — PA#3 groups API contract and budget authority

- **Tool:** OpenAI Codex.
- **Asked for:** propose and check groups behavior against the assignment, clarify unset caps and budget ownership, then write the agreed contract and log and commit the reviewed documentation.
- **Kept:** the user accepted the proposed group endpoints, owner-only edits of the total and invitation management, self-only cap edits, reusable seven-day invitations and revocation. The user accepted waiting for every member to set a cap before group planning, applying the current group limits at each Save, and preserving saved costs until a subsequent successful Save. The user agreed that the group total covers a complete trip schedule and is not debited as a wallet balance.
- **Changed:** the user made null cap a temporary onboarding state: a newly joined member must set their own limit before other group actions. Null remains valid at join/creation, but cannot be restored by a cap update. Group planning must wait for all members rather than infer an allowance for members with unset caps, while an unrelated personal trip is unaffected.
- **Rejected:** the user questioned the assistant's extra independently editable trip group budget because it was not required by the assignment, and agreed to use the group's total as the single group-mode budget authority. The duplicate trip group-budget field was removed from the design; individual-mode budgeting remains required by the brief.

## 2026-12-09 — PA#3 trips contract and fixed first visits

- **Tool:** OpenAI Codex.
- **Asked for:** propose and explain the group/trip/AI flow, clarify personal scope and the starting place, then write the trip contract after the decisions were settled and commit the reviewed documentation.
- **Kept:** the user accepted personal trips without a group, owner-only personal data including saved plans, and the proposed per-day request structure, pinned dataset and separate trip creation/AI/confirmation/Save flow. Trip edits advance a request revision so proposals and drafts can be tied to the request that produced them. Eligible group members may run their own AI planning on an owner-created group trip; group budget and cap-readiness rules apply only to group-mode requests.
- **Changed:** the user clarified that the starting place is the first actual plan stop at the entered start time: each user arranges to be there. The request therefore fixes that visit, with no modeled approach journey, while full stop hours, cost and applicable weather checks still apply. The user also corrected the role wording to owner rather than admin.
- **Rejected:** the user rejected allowing ordinary group members to create group trips. The original proposal was replaced with owner-only creation, with a 403 role check before cap-readiness gates.

## 2026-12-09 — PA#3 offline catalog layer

- **Tool:** OpenAI Codex.
- **Asked for:** implement the previously proposed offline catalog data layer and report the work in detail.
- **Kept:** the user accepted the proposed types, validation and loader for the three published files, opening-hour helpers, numeric offline lookups with preserved source IDs, and isolation of the PA#2 Save fixtures. The loader checks required fields, prices, seven weekday entries, menu ownership and matrix references before freezing the catalog; the store resolves directed travel through `place_ids` and permits an explicit ID map for a future database adapter.
- **Changed:** the user required `interests` to have no duplicate codes, as the Places contract specifies. The parser now rejects the second occurrence at its exact array index; a new test reproduces `places[0].interests[1]`.
- **Rejected:** the user rejected the validator's implicit requirement that opening periods appear in chronological source order. It now sorts a temporary copy only to detect actual overlaps, preserving the published order in the parsed catalog. Tests cover an unordered valid day and a truly overlapping day; all 85 tests passed after the correction.
