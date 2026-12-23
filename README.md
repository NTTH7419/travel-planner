# AI Travel Planner

AI Travel Planner currently contains the PA#2 harness, Save Plan endpoint,
contract tests, and the published place dataset. The PA#3 architecture below
is selected for implementation. Catalog SQL migrations and a transactional
import command are available. The web app in `web/` covers sign-in, profiles,
groups, invitation links and trip requests, stored in PostgreSQL on the
deployment. Place search, planning and Save v2 are not implemented yet.

## Group member

- 23127303 - Hồ Tấn Quốc
- 23127499 - Lê Huy Toàn
- 23127510 - Phùng Ngọc Tuấn

## PA#3 architecture

- **Frontend:** React + TypeScript + Vite + React Router **Framework Mode**,
  initially using SPA rendering. Route modules call the Fastify API through
  client loaders and client actions.
- **Backend:** Fastify 5 on Node.js 24; the existing `/v1` contract and domain
  layout remain the starting point.
- **Persistence and sign-in:** Supabase PostgreSQL and Supabase Auth. The
  browser sends the Auth access token as `Authorization: Bearer <token>`;
  Fastify verifies it and enforces all application permissions.
- **Hosting:** Vercel for the frontend and API, under one public origin.
  Production deployment will run from CI only after all four checks pass.
  Backend credentials and the model key belong in the host's secret store.
- **Catalog:** import the published JSON files into PostgreSQL. Database/API
  Place/menu IDs are the original strings (p001, p001-m1) throughout API,
  domain, tools and database, scoped by dataset version. No numeric catalog
  surrogate or sourceId alias is part of the target. Other entity IDs remain
  numeric. The catalog store/importer now use these IDs; production HTTP
  integration remains pending.
- **Tests and CLI:** `createApp()` keeps isolated in-memory seeds by default.
  The future CLI uses the same agent and validation services with data read
  from the folder supplied by the caller, without requiring Supabase.

See [the architecture decisions](docs/architecture.md) for routing, auth,
agent execution, CI and remaining work, and [the database design](docs/database-design.md)
for tables, relationships, import rules and Save transactions.

The [places API contract](docs/contract/places.md) defines authenticated
search, separate filter metadata and details, with admission/menu price
ranges and opening-time overlap. It is specified before implementation;
the existing [Save Plan contract](docs/contract/save-plan.md) is unchanged.

The [groups API contract](docs/contract/groups.md) defines group membership,
owner-managed budgets, seven-day reusable invitations and self-only caps.
Caps are optional and clearable; the lowest defined cap binds every member,
and a group without caps uses only its total. Group-mode trips use the
group's current total, with no separate trip group budget. These endpoints
are specified before implementation.

The [trips API contract](docs/contract/trips.md) defines private personal
trips without a group and shared group requests. Each activity day has a
departure place/time; travel to its first actual visit is validated. The
departure need not be open or visited. Creating a trip does not run AI.
Request revisions, private drafts,
both confirmations and explicit Save remain separate parts of the flow.
Only the group owner creates group trips; ordinary eligible members
may still start their own AI run for an existing shared request. Personal
trip creation remains available to its individual owner.
The [shared eval contract](docs/contract/eval.md) specifies original catalog IDs,
recipient quantities, seven tools, limits and JSONL outputs. New personal
and group plans use [Save v2](docs/contract/save-plan-v2.md); frozen Save v1
and its PA#2 fixtures remain unchanged. These are specifications, not a
working agent/CLI or implemented Save v2 endpoint.

User/group/trip/plan IDs stay numeric in HTTP and storage. Tools/eval use
request-local member aliases such as m1/m2, or me for an individual. A
server-owned immutable map translates aliases to authorized numeric users;
m1 does not mean user 1. HTTP item recipients/member costs use numeric user
IDs, while eval for/perPersonCost use the original aliases. CLI requests
preserve their aliases without requiring real accounts, and eval requestId
is a string correlation key rather than a numeric trip/plan ID. See the
[identity mapping rules](docs/contract/eval.md#application-ids-and-member-aliases).

## Published data

The imported source files are in [data/](data/README.md): 150 places, 602 menu
items and a 150-by-150 motorbike matrix. They are exact copies of the product
owners' files at commit `08efff7` of
[DuyITLOR/ai-travel-planner](https://github.com/DuyITLOR/ai-travel-planner/tree/08efff7/data).
The publisher records **24 November 2026** as the check date and gives no
separate release version. Never edit, format or re-save these files.

| File                           | SHA-256                                                            |
| ------------------------------ | ------------------------------------------------------------------ |
| `data/README.md`               | `32e7993e36034436fa8dce8562a881b24ea2daab5bed53cfddb6592d7550b276` |
| `data/places.json`             | `c74c2d8543827468af44302c95888900240e30e171746a4960c4184cdcd0434b` |
| `data/menu_items.json`         | `a230b0e51f1d59d7be6ec67123cc74960dff837198d6bcb8d4050b6937eb2e95` |
| `data/travel_time_matrix.json` | `98d14d6369938a35e51482ca44207a649cb75052dfa5ca80a9ed8d59e751f535` |

The published scorer, 12 dev requests and frozen weather are in
[data/travel-eval/](data/travel-eval/README.md). The CLI must read weather
from its supplied data folder. Check the data with:

```sh
node data/travel-eval/eval.mjs --data data --check-data
```

The `images` entries in `places.json` give file names, authors, licences and
source pages, but the publisher does not distribute the photo files.

## Catalog migrations and import

`npm run catalog:check` verifies the trusted SHA-256 manifest and validates
the complete catalog without a database. For PostgreSQL, supply credentials
through the invoking process and run:

```sh
npm run db:migrate
npm run catalog:import
npm run catalog:activate -- --id <returned-dataset-version-id>
```

Migration `002_original_catalog_ids.sql` upgrades the earlier numeric
catalog in place, preserving original IDs, releases and versioned references.
The store/importer now use string place/menu IDs with no numeric alias map.
Reimport reuses the same release without inserting rows. Activation is
explicit; `catalog:import -- --activate` combines import and activation in
one transaction. Commands never load `.env`. See [the operations guide](docs/catalog-import.md)
for TLS, private schema/roles, trusted manifests and verification limits.

`npm test` also runs the full catalog import against disposable embedded
PostgreSQL, offline. Native PostgreSQL connection/role/concurrency checks
remain required before deployment. `createApp()` still uses its original
isolated PA#2 stores; the Places HTTP API is the next implementation step.

## Development

Install Node.js 24. From a fresh clone, run:

```sh
npm ci
npm run lint
npm run format:check
npm run typecheck
npm test
```

The four checks run unchanged in CI. `npm test` runs the contract tests for
`POST /v1/plans/{planId}/save` in `tests/`, written from
[the contract](docs/contract/save-plan.md). If Vitest discovers no tests,
the command fails in both local development and CI.

To work on the web app, start the API and the web server in two terminals. The
web server forwards `/v1` and `/v2` to the API on port 3000.

```sh
npm run dev:api
npm run dev:web
```

The local API keeps its data in memory and knows only the test tokens `user-1`
to `user-3`, so signing in with Supabase works on the deployment, not here.

## Deployment

The site is https://travelplanner-fit.vercel.app. `vercel.json` serves the
built `web/` app as static files and sends `/v1` and `/v2` to one function,
`api/index.ts`. The function runs `createDeployedApp()`, which never registers
Save v1 or the fixed PA#2 tokens.

| Setting                         | Where it is used | Notes                                                                                              |
| ------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                  | API              | Secret. The `travel_planner_api` login on Supabase's transaction pooler, without `ssl` parameters. |
| `OPS_VIEWER_IDS`                | API              | Optional: user ids that may open every run's trace, such as `6,7`. Unset, only its own people.     |
| `SUPABASE_URL`, `PUBLIC_ORIGIN` | API              | Optional; the defaults are this project's public addresses.                                        |

The web app's Supabase address and publishable key are public, so they are
written in `web/app/session.ts`. Set the settings above for Vercel's Production environment only. Run new migrations with the
administrative login before merging code that needs them.

On a push to `main`, the CI job `Deploy` waits for every other job, deploys,
and then checks the live site. Vercel's own deployments of `main` are turned
off; pull requests still get a preview. The job needs three GitHub Actions
secrets: `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`.

```sh
npm run build
npm run check:bundle
npm run check:bundle -- --url https://travelplanner-fit.vercel.app
npm run check:deployment -- --url https://travelplanner-fit.vercel.app
```

`check:bundle` fails when a secret is in the local build or, with `--url`, in
the JavaScript a deployment serves.

## CI and branch protection

The workflow runs the four checks and a build with the bundle check on every
pull request, push to `main` and submission tag (`pa2` to `pa5`). The
eval gate runs on pull requests and the tags only: a merged pull request has
already passed it. Require the four named CI jobs and `Eval` on `main`
and require a pull request before merging. Keep direct pushes and force
pushes blocked.

## Assistant rules, permissions and secrets

- Rules for AI assistants: [AGENTS.md](AGENTS.md) (Claude Code reads it through
  [CLAUDE.md](CLAUDE.md)).
- What an assistant may do, in three tiers, and the secret scan:
  [docs/permissions.md](docs/permissions.md). Claude Code enforces the tiers
  through [.claude/settings.json](.claude/settings.json).
- Codex: review the project configuration, mark the repository trusted if you
  trust it, and restart Codex to load
  [`.codex/rules/pa2.rules`](.codex/rules/pa2.rules). For commands evaluated by
  Codex execpolicy, it requests approval for common dependency changes, commits
  and branch pushes, and denies common direct pushes to `main` and force-push
  forms. Routine checks use normal sandbox permissions; the rules do not grant
  outside-sandbox access.
- Environment variables: [.env.example](.env.example) lists every one, without
  values. `.env` is ignored by git.

To inspect the Codex command rules from the repository root (these commands do
not run the commands being checked):

```sh
codex execpolicy check --rules .codex/rules/pa2.rules -- git push origin pa2/example
codex execpolicy check --rules .codex/rules/pa2.rules -- git push origin main
```

The expected decisions are `prompt` and `forbidden`, respectively. These rules
match command prefixes, not file reads or edits. Follow
[the permission tiers](docs/permissions.md) for file operations, including
never reading or writing `.env`. GitHub branch protection remains the server-side
guard for `main`.

## Model spending cap

- **Model:** `gemini-3.5-flash-lite` through the Gemini API's
  OpenAI-compatible endpoint. The server reads `MODEL_BASE_URL`, `MODEL_NAME`
  and `MODEL_API_KEY` from its environment ([.env.example](.env.example) lists
  them, with no values). The key is never sent to the browser.
- **Spending cap:** the key is on the Gemini free tier, and its Google Cloud
  project has no billing account linked, so it cannot be charged: the cap is
  0 VND. When the free quota runs out, the provider answers `429` and the run
  stops; it never becomes a bill.

### What one plan costs

The agent makes 2 model calls per plan: one to score the places, one to order
them. A refused answer is asked again once. The dev run
([runs/2026-12-15](runs/2026-12-15/)) made 30 calls for 12 plans: 12 scoring
calls, 6 scoring retries and 12 ordering calls.

**Measured.** On 2026-12-15 the Google AI Studio usage page for the key's
project showed 36,835 input tokens, 17,867 output tokens and 37 requests over
the last 28 days. That is the 30 dev-run calls plus the earlier smoke run and
two refused calls, so dividing it all by the 12 dev plans gives an upper
bound:

|     | Tokens (28 days) | Per plan (÷ 12) |
| --- | ---------------: | --------------: |
| In  |           36,835 |         ≈ 3,070 |
| Out |           17,867 |         ≈ 1,490 |

- **On our free tier:** 0 VND per plan.
- **At the paid price** ($0.30 per 1M input tokens, $2.50 per 1M output
  tokens): 3,070 × $0.30 / 1M + 1,490 × $2.50 / 1M = $0.00092 + $0.00373 ≈
  **$0.0046 per plan**, about 120 VND at 26,000 VND per dollar.

**Cross-check from the run log.** The prompts sent were 124,613 characters
(91,157 of user prompts, plus 18 × 1,216 + 12 × 964 = 33,456 of system
prompts) and the answers 53,637 characters. At 4 characters a token that is
about 31,200 tokens in and 13,400 out, a little below the measured counts:
Vietnamese place names split into more tokens.

### Run the agent on a requests file

```sh
npm run agent -- --data data \
  --requests data/travel-eval/dev-set/requests.jsonl --out runs/<date>
node data/travel-eval/eval.mjs --data data \
  --requests data/travel-eval/dev-set/requests.jsonl --plans runs/<date>/plans.jsonl \
  --tools runs/<date>/tool-log.jsonl --json runs/<date>/eval.json
```

The command writes `plans.jsonl`, `tool-log.jsonl` and `run-log.jsonl`. It
keeps model calls `--gap-ms` apart (default 4500, about 13 a minute) to stay
under the free tier's 15 a minute; the wait happens inside each run, so it
counts in the plan's `seconds`. The 2026-12-15 dev run passes `eval.mjs`: 12 of 12 plans,
0 violations, 61 of 61 tool calls well formed, p90 7.6 s, at most 8 tool
calls.

### The eval gate in CI

The `Eval` job in [ci.yml](.github/workflows/ci.yml) runs on every pull
request and is a required check on `main`:

1. `eval.mjs --check-data` confirms the published data is unchanged.
2. The agent plans the 12 dev requests and our 12 own requests
   ([evals/](evals/README.md)) with the real model, inside the job.
3. The published `eval.mjs` scores each set. A missing plan or any violation
   exits non-zero and fails the job; the plans, tool logs, run logs and
   reports are kept as the run's artifact.

The full set runs on every pull request, with no subset: 24 requests take
about 6 to 8 minutes with the pacing. Only one Eval job runs at a time, so
pull requests never share the per-minute limit. The three model variables
come from the repository's Actions secrets. That key belongs to its own
Google project, separate from the deployment's, so CI and the deployment
never use up each other's free quota. The free tier allows about 500
requests a day per project, about 9 Eval runs of about 53 requests; when the
first CI project ran out on 2026-12-17, every later request failed, and CI
moved to a key from a new project
([post-mortem](docs/postmortem/2026-12-17-ci-model-quota.md)). The agent
command now ends with a count of its model calls that failed, with `429`
apart, so a spent quota names itself in the job's log.

**What one CI run costs, measured.** The CI key's project is used by the
`Eval` job only. On 2026-12-17 at 10:34 (UTC+7) its Google AI Studio usage
page ([screenshot](docs/evidence/pa4-ci-usage.png)) showed 524,254 input
tokens, 232,944 output tokens and 474 requests, after 9 complete runs: seven
on pull requests and two on pushes to `main`. In PA#4 we divided by 7 and
missed the two on `main`; the run history gives 9, and the run logs we kept
have 52 and 53 model calls each.

|          |  9 runs | Per run (÷ 9) | Per plan (÷ 24) |
| -------- | ------: | ------------: | --------------: |
| In       | 524,254 |      ≈ 58,250 |         ≈ 2,430 |
| Out      | 232,944 |      ≈ 25,900 |         ≈ 1,080 |
| Requests |     474 |          ≈ 53 |           ≈ 2.2 |

- **On our free tier:** 0 VND per run.
- **At the paid price:** 58,250 × $0.30 / 1M + 25,900 × $2.50 / 1M = $0.0175 +
  $0.0647 ≈ **$0.082 per run**, about 2,140 VND at 26,000 VND per dollar.

The same page showed about 35 answers of `503` (the model overloaded) and no
`429`: the pacing keeps the job under the per-minute limit.

### The held-out run

The command the markers run, with the published data folder:

```sh
npm run agent -- --data <data folder> --requests <requests.jsonl> --out <run dir>
```

- **Model host:** `generativelanguage.googleapis.com`, over HTTPS. It is the
  only host the command reaches; weather comes from `<data>/weather.json`.
- **`marking.env`** holds only `MODEL_BASE_URL`, `MODEL_NAME` and
  `MODEL_API_KEY`, with a key made for the marking run in a Google project of
  its own. It is attached to the submission, never committed, and the key is
  revoked once the mark is out.
- To use it, export its variables, or copy it to `.env` at the repository
  root: `npm run agent` loads `.env` when there is one.
- The command plans one request at a time. Each request's `seconds` includes
  its waits between model calls, so the seconds in `plans.jsonl` add up to
  the time the whole command takes. It exits 1 when a request has no plan,
  after writing every plan it could.

### Known limits

- Ticket conditions (student, under 22, age, height, weekday) exist only as
  words in the item names of the shared data, and a profile does not say who
  is a student. So the agent plans with the normal adult ticket: a guess that
  is too high keeps everyone within their cap. The owner can choose another
  ticket before Save, but on the page only for the whole group, not for one
  member. A dearer weekend or holiday ticket is not chosen by itself.
- Code picks the cheapest dish where people go to eat and the cheapest item
  elsewhere, and the model often ranks free places high, so
  plans lean cheap: 5 of the 12 dev plans cost 0 VND per person. `eval.mjs`
  checks that a plan is valid, not that it is good.
