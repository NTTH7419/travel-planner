# AI Travel Planner

AI Travel Planner currently contains the PA#2 harness, Save Plan endpoint,
contract tests, and the published place dataset. The PA#3 architecture below
is selected for implementation. Catalog SQL migrations and a transactional
import command are available; production HTTP database adapters, frontend
and cloud deployment are not implemented yet.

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
items and a 150-by-150 motorbike matrix. The publisher records **24 November
2026** as the check date; the supplied files contain no separate release
version. On 11 December 2026 the user explicitly approved adding
checked_at: "2026-11-24" to all 150 places directly in data/places.json.
This is now a team-annotated catalog, not a byte-identical published copy.
Original values are unchanged; the SHA-256 table below describes current
files, not an official newly published version.

| File                           | SHA-256                                                            |
| ------------------------------ | ------------------------------------------------------------------ |
| `data/README.md`               | `cae5ae329e0ab99f6e5f46861bd0da2ec8e6ee68b4df20d362fa29da3fba1dd7` |
| `data/places.json`             | `7c0662464079a04d4e061283369c872c7d2797c6f456e9202fdcb0e6eb5f0b3b` |
| `data/menu_items.json`         | `39614f40b9ee016cd1ba3cf79878c4f6db7780c322bb644f7c0c4f0db355a26c` |
| `data/travel_time_matrix.json` | `9a00dd2ccc3e06c3c570f0761e1c9503e12f9b0cb90346dfef3d80eb08be7a46` |

The published scorer, 12 dev requests and frozen weather are in
[data/travel-eval/](data/travel-eval/README.md). The CLI must read weather
from its supplied data folder. The added checked_at supplies the field the
checker reads as checkedOn. The original places.json SHA-256 was
`b2ef9a68dfea5e76dc16f535cecaf60f80e956f94b5debb6eba4499e729c6730`;
publishedManifest in catalog.release.ts retains that baseline, while
catalogManifest is the approved annotated default. The checker and dev-set
files remain unchanged. This local metadata addition is not an official
correction or evidence that the lecturer has waived byte-for-byte comparison.
The dataset contains no photo URLs; photos require separately sourced assets
with attribution. All other published files remain byte for byte unchanged.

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

Install Node.js 24 or newer. From a fresh clone, run:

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

## CI and branch protection

The workflow runs the four checks on every pull request, pushes to `main`, and
the submission tag `pa2`. Require all four named CI jobs on `main` and require
a pull request before merging. Keep direct pushes and force pushes blocked.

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

Not set yet: the team has not chosen a model provider, and PA#2 makes no model
call, so no model API key exists. When the key is created, record here the
provider, the model, and the spending cap set in the provider's dashboard.
