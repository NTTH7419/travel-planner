# AI-LOG.md

## 2026-11-21 — PA#2 harness and CI

- **Tool:** OpenAI Codex.
- **Asked for:** begin Role A step by step and use the PA#2 rubric when it differs from the task split.
- **Kept:** the `.gitignore`-only first commit, four documented check commands, and four separately named CI jobs in `.github/workflows/ci.yml`.
- **Changed:** the first `eslint src tests` command failed because `tests/` had no TypeScript files yet. I changed it to lint `src/**/*.ts` and `tests/**/*.ts` with `--no-error-on-unmatched-pattern`; `npm run lint` then passed. Each check also returned a nonzero exit code when I introduced a temporary error.
- **Rejected:** a green working tree as proof that a fresh clone would pass. A fresh Windows clone failed `npm run format:check` after Git converted files to CRLF. I added `.gitattributes` in commit `2f42cf9` and repeated the fresh-clone test; `npm ci` and all four checks passed.

> The model provider, model, spending cap, and cost per plan are pending the team's provider choice; no model call is part of this harness.

## 2026-11-21 — PA#2 branch protection and PR evidence

- **Tool:** OpenAI Codex.
- **Asked for:** protect `main` and demonstrate a PR blocked by a real CI failure, then fixed on the same PR.
- **Kept:** `main` requires a PR, one approval and all four CI jobs, applies to admins, and disallows force pushes; [the settings screenshot](docs/evidence/branch-protection.jpeg) records the configuration.
- **Changed:** the GitHub connector returned 403 when creating PR #1. I used the repository owner's existing Git credential with the GitHub API, then verified the [red Lint run](https://github.com/NTTH7419/travel-planner/actions/runs/44913877745) and the [green run after the source fix](https://github.com/NTTH7419/travel-planner/actions/runs/44913976220). No tests were edited to make the PR pass.
- **Rejected:** the first [PR #1](https://github.com/NTTH7419/travel-planner/pull/1) description still said the fix would happen later after it had already landed. I updated the description with the actual failing commit, fixing commit, and CI links.

> The product's model provider, model, spending cap, and cost per plan are not selected yet. This harness made no model calls; add those details when the team chooses the provider.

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

> The endpoint makes no model call. The model provider, model, spending cap and cost per plan are still pending the team's provider choice.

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

> The tests make no model calls. The model provider, model, spending cap and cost per plan are still pending the team's provider choice.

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

> No model call was made. The model spending cap is still not set because the team has not chosen a provider; the README says so.

## 2026-11-26 — PA#2 strict test gate and Codex command rules

- **Tool:** ChatGPT (Dot) for the patch and local verification; Codex for `execpolicy check` and PR handoff.
- **Asked for:** remove `--passWithNoTests`, document the Codex setup in `README.md`, and add executable rules under `.codex/rules/`.
- **Kept:** the existing CI workflow, contract, test files, and lockfile. Lint, format, and type checks passed locally, and `npm test` passed all 74 existing tests.
- **Changed:** replaced `vitest run --passWithNoTests` with `vitest run`. The GitHub connector returned 403 on write, so the assistant exported the verified commit `dc61e84` as a Git bundle. The same commit was pushed from a session with GitHub access and merged in [PR #8](https://github.com/NTTH7419/travel-planner/pull/8).
- **Rejected:** treating a green run on the populated suite as proof that the empty-suite gate works. A separate run with no matching tests returned exit code 1. We also checked the rules with `codex execpolicy check`: dependency changes, commits, and ordinary branch pushes prompted for approval; the tested direct-to-`main` and force-push commands were forbidden. The README and permissions doc distinguish these command rules from sandbox restrictions and GitHub branch protection.

> No model call was made by the app for this work. The provider and spending cap are still unset.

## 2026-12-07 — PA#3 rules and data review before API contracts

- **Tool:** OpenAI Codex.
- **Asked for:** review Role A's PA#3 tasks and the imported dataset, update the project rules, and require reading the data before writing API contracts.
- **Kept:** the PA#3 guardrails in `AGENTS.md`: immutable published data and scorer, money only through `compute_cost`, tool identity from the session, profile text treated as data, backend-only keys, no names or emails in model prompts, Save before sharing, all three agent limits, and consistent run logs. `CLAUDE.md` already imports this rules file.
- **Changed:** the user added a requirement beyond the proposed PA#3 guardrails: before writing or changing API contracts, read at least `data/README.md` and inspect the relevant data files for types, IDs, relationships, opening hours and pricing.
- **Rejected:** None; the user did not reject an assistant proposal in this rules task.
- **Verification:** parsed all three JSON files: 150 unique places, 602 unique menu items with no orphan place references, and two complete 150-by-150 matrices. `npm run lint`, `npm run format:check`, `npm run typecheck` and `npm test` all returned exit code 0; all 74 tests passed.
- **Data observations:** the published files are `places.json`, `menu_items.json` and `travel_time_matrix.json`. They use string IDs while the PA#2 contract uses integers. The README permits one-item attraction menus and says ticket prices are included in menu items; these findings were not user changes or rejections.
- **Log correction, 2026-12-09:** clarified Changed/Rejected to record the user's decisions rather than routine assistant edits or unchanged files, following the user's explanation of these fields.

> No model call was made by the app for this work. The provider, model, spending cap and cost per plan remain pending the team's choice.

## 2026-12-09 — PA#3 architecture and database decisions

- **Tool:** OpenAI Codex.
- **Asked for:** discuss the PA#3 architecture, design a database for the published catalog, compare Vercel with Render, then document the selected React Router Framework Mode architecture, update AI-LOG and commit.
- **Kept:** the user accepted React with TypeScript and Vite, the existing Fastify backend, Supabase PostgreSQL and Auth, preserved source IDs for traceability/eval, shared web/CLI services, and isolated in-memory stores for offline tests. The accepted database outline separates the catalog, accounts/groups/trips, proposals/plans and agent run evidence.
- **Changed:** the user requested importing the published catalog into the database instead of using JSON files as the production catalog, and using numeric database/API IDs instead of keeping source strings as the canonical application IDs. Original JSON files and their source IDs remain available for import and eval translation.
- **Rejected:** the user chose React Router Framework Mode over the assistant's Data Mode recommendation. The user also challenged the proposed Render hosting in favor of free Vercel hosting; the revised architecture uses Vercel for the frontend and Fastify API.
- **Documentation:** added `docs/architecture.md` and `docs/database-design.md`, linked the selected stack and source-data hashes in the README, and recorded it in `AGENTS.md`. Added the user's Kept/Changed/Rejected definitions as a repository rule and clarified the preceding rules-task entry. These documents describe the target implementation; no frontend, migration, dependency, endpoint or deployment was added.
- **Verification:** `npm run lint`, `npm run format:check`, `npm run typecheck` and `npm test` returned exit code 0; all 74 tests passed. Checked the edited documentation with Prettier, verified local document links and LF endings, and recomputed all four published-file hashes against the README manifest. Reviewed the Save design against the existing contract, including per-caller idempotency keys, canonical JSON fingerprints, unchanged plans on rejection and successful responses retained for at least 24 hours.

> No model call was made by the app for this work. Provider/model selection, the model spending cap and measured cost per plan remain pending. The published travel-eval format guide and scorer have not been added yet.

## 2026-12-09 — PA#3 places API contract

- **Tool:** OpenAI Codex.
- **Asked for:** discuss and write the places API contract after agreeing on separate filter metadata, complete imported data, price ranges and opening-time overlap, then commit the reviewed documentation.
- **Kept:** the user retained separate search, detail and filters endpoints, numeric IDs with source IDs, separate admission/menu price bounds, Bearer authentication, and the proposed pagination defaults and stable ID order. The user confirmed that full-day Monday search must exclude a place closed throughout Monday.
- **Changed:** the user required complete catalog data at input/import, including database NOT NULL constraints, instead of supporting missing required values in published records. The user requested price and time ranges rather than only a price level or a single opening instant, then clarified that time matching means any positive opening overlap, including ranges spanning a midday break, rather than continuous opening throughout the query.
- **Rejected:** the user rejected the proposed browsing of incomplete places with candidate flags. After the assistant suggested combining filter metadata with search responses, the user explicitly kept the separate filters endpoint.
- **Documentation:** added `docs/contract/places.md`, including query/error semantics, metadata and detail schemas, weekly/overnight overlap, and offline fixture requirements preserving the PA#2 Save fixtures. Updated the database design for non-null prices, seven opening-day records and a nonempty menu before publication, and linked the contract from the architecture and README. No implementation or test files were changed.
- **Verification:** all four required commands returned exit code 0; the 74 existing tests passed. Checked Markdown formatting, local links, LF endings and JSON response examples; independently checked eight opening-overlap cases against the source schedules. Confirmed 150 places, 602 menu items, 12 categories, 20 districts, admission bounds 0-1,600,000 VND and menu bounds 0-1,800,000 VND. Source-file hashes still match the README manifest. These checks do not claim that the new HTTP endpoints are implemented or tested.

> No application model call was made. The new endpoints are specified but not implemented. The user subsequently requested a documentation-only commit; no push was requested.

## 2026-12-09 — PA#3 groups API contract and budget authority

- **Tool:** OpenAI Codex.
- **Asked for:** propose and check groups behavior against the assignment, clarify unset caps and budget ownership, then write the agreed contract and log and commit the reviewed documentation.
- **Kept:** the user accepted the proposed group endpoints, owner-only edits of the total and invitation management, self-only cap edits, reusable seven-day invitations and revocation. The user accepted waiting for every member to set a cap before group planning, applying the current group limits at each Save, and preserving saved costs until a subsequent successful Save. The user agreed that the group total covers a complete trip schedule and is not debited as a wallet balance.
- **Changed:** the user made null cap a temporary onboarding state: a newly joined member must set their own limit before other group actions. Null remains valid at join/creation, but cannot be restored by a cap update. Group planning must wait for all members rather than infer an allowance for members with unset caps.
- **Rejected:** the user questioned the assistant's extra independently editable trip group budget because it was not required by the assignment, and agreed to use the group's total as the single group-mode budget authority. The duplicate trip group-budget field was removed from the design; individual-mode budgeting remains required by the brief.
- **Documentation:** added `docs/contract/groups.md` with roles, cap onboarding, invitation/expiry/retry behavior, error/check ordering and offline fixture requirements. Updated database and architecture decisions plus README links. The contract distinguishes agreed product policies from rubric requirements and leaves planning/Save HTTP integration to its own contract changes. No implementation, test, dependency or published-data file was changed.
- **Verification:** all four required commands returned exit code 0; all 74 existing tests passed. Checked Markdown formatting, local document links, LF endings, four JSON examples, seven-day expiry arithmetic and the unchanged published-data hashes. Confirmed the duplicate trip group-budget column is absent from the design and the existing Save/places contracts are unchanged. These checks do not claim coverage of groups endpoints that have not been implemented yet.

> No application model call was made. The groups endpoints are specified but not implemented; the eval request/plan format and item-allocation details still await the published scorer guide. The user subsequently requested a documentation-only commit; no push was requested.

## 2026-12-09 — PA#3 trips contract and fixed first visits

- **Tool:** OpenAI Codex.
- **Asked for:** propose and explain the group/trip/AI flow, clarify personal scope and the starting place, then write the trip contract after the decisions were settled and commit the reviewed documentation.
- **Kept:** the user accepted personal trips without a group, owner-only personal data including saved plans, and the proposed per-day request structure, pinned dataset and separate trip creation/AI/confirmation/Save flow. The accepted group budget and cap-readiness rules continue to apply only to group-mode requests.
- **Changed:** the user clarified that the starting place is the first actual plan stop at the entered start time: each user arranges to be there. The request therefore fixes that visit, with no modeled approach journey, while full stop hours, cost and applicable weather checks still apply. The user subsequently restricted group-trip creation to the group's owner rather than any eligible member; personal-trip creation and eligible members' later AI runs are separate permissions. The user then asked to use only the term owner in the wording added for this permission change.
- **Rejected:** the user rejected allowing ordinary group members to create group trips. The original proposal was replaced with owner-only creation, with a 403 role check before cap-readiness gates.
- **Documentation:** added `docs/contract/trips.md` and updated the database design, architecture and README. Personal trips use nullable group scope, while each activity day stores its first place; proposals/plans bind to request revision. Explicitly identified the frozen Save contract's group-only assumption and left personal Save/revision/first-stop integration to the corresponding planning contracts instead of silently changing that endpoint. No implementation, tests, dependencies or published data were changed.
- **Verification:** all four required commands returned exit code 0; all 74 existing tests passed. Checked Markdown formatting, local links, LF endings and five JSON examples. Verified example personal scope, local-to-UTC conversion, full-day/overnight windows, cross-day overlap/touching cases and first-place opening schedules against the published data. Recomputed the four source-file hashes against the README manifest and confirmed existing Save/places/groups contracts are unchanged. These checks do not claim that the new trip or personal-plan endpoints are implemented or tested.
- **Verification after the permission change:** reran all four commands successfully with 74 existing tests passing. Checked the group creation example now uses its owner, ordinary-member creation is forbidden before cap gates, personal creation remains available, and the five JSON examples, local links and LF endings remain valid.

> No application model call was made. Trip endpoints are specified but not implemented. The web schema does not claim to be the unpublished travel-eval wire format. The user subsequently requested a documentation-only commit; no push was requested.
