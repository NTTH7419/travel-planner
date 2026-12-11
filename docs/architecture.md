# PA#3 architecture decisions

Decision date: 9 December 2026; eval alignment revised 10 December 2026.
The selected stack is React, Vite and React
Router Framework Mode, backed by Fastify, Supabase PostgreSQL and Supabase
Auth, with the web application deployed on Vercel.

This is the implementation target. The repository still runs the PA#2
in-memory API. New endpoint contracts must land separately before their
implementation; this document does not change [the Save contract](contract/save-plan.md).
The [places contract](contract/places.md) specifies catalog search, separate
filter metadata and details, including price ranges and opening-time overlap.
The [groups contract](contract/groups.md) specifies membership, invitation
links, owner-managed totals and optional/clearable member caps.
The [trips contract](contract/trips.md) specifies private personal requests,
shared group requests and a departure place/time for each activity day.
The [eval contract](contract/eval.md) defines shared validation, tools and CLI;
[Save v2](contract/save-plan-v2.md) defines the new personal/group Save flow.

## Frontend and routing

Keep the frontend in `web/`. Use React Router Framework Mode with its Vite
plugin, route modules, generated route types, nested layouts, pending UI and
route error boundaries. The initial rendering strategy is SPA mode with
`ssr: false`, retaining Fastify as the backend. Framework Mode and SPA mode
are compatible; this is not React Router Data Mode.

Route `clientLoader` and `clientAction` functions call the versioned API
(`/v1` resources and `/v2` Save) through a shared
HTTP client that attaches the current Bearer token and interprets problem
details. Browser route guards improve navigation, while API checks enforce
access. Build-time shell rendering must be safe without browser globals or
user credentials; it must not fetch private application data.

The public origin serves the client build and routes `/v1` and `/v2` to Fastify's
function. API routing takes precedence over SPA fallback, so an unknown API
path still returns problem details rather than `index.html`. Client assets
are served as static build output. Local development proxies both API prefixes to
local Fastify server. Deployment configuration must verify direct navigation
and refresh on nested web routes as well as API errors.

React Router documents this rendering strategy and its client data APIs in
[SPA mode](https://reactrouter.com/how-to/spa).

## Backend and shared services

Retain TypeScript strict mode, ES modules, Node.js 24, Fastify 5 and the
`routes -> controller -> service -> store` domain layout. Domain models,
`compute_cost` and validation stay independent of HTTP, the model provider
and concrete storage drivers.

Services depend on store interfaces. Production composition supplies
PostgreSQL stores, real token verification and live weather. The default
`createApp()` supplies fresh PA#2 in-memory seeds; existing contract tests
and their fixtures remain unchanged. Fake tokens must never be enabled in
the public deployment. Test doubles replace the model, clock and weather.

The CLI calls the same `propose` and `build` services as HTTP handlers. Its
data adapter reads the requested folder and fixed weather rather than the
production DB or live forecast. Exact original string place/menu IDs are
shared by HTTP, domain, database, tools and JSONL, scoped to dataset version.
There is no numeric catalog-ID mapping or redundant sourceId field. User,
group, trip and plan identity remains numeric. Each authorized web run
captures a private immutable bijection from numeric participant user IDs to
member aliases (personal me; group m1/m2 by initial ascending userId).
Adapters translate recipients, code-computed costs, interests/profile keys,
member-specific diagnostics and time representation through that captured
context. Alias suffixes never determine account IDs or access. See [database design](database-design.md).

## Authentication and authorization

Use Supabase Auth email/password sign-in. Fastify verifies access-token
signatures and applicable issuer, audience and expiry claims before mapping
the provider subject to a numeric application user ID. Group and trip
membership come from authoritative server-side stores, not model arguments
or user-controlled identity headers. Unit tests use injected verifiers and
do not contact Supabase or a remote key endpoint.

The browser uses Supabase for authentication, but accesses application data
through Fastify. Put application tables in a private database schema with no
direct access granted to browser roles. A backend database role accesses
those tables; a separate migration/import role owns schema and catalog
writes. Membership and owner checks still run inside the application.

Prompts are assembled from an explicit allowlist of places and interests.
Names, email addresses, access tokens and infrastructure credentials are
excluded. Profile text cannot override tool, budget or execution rules.

## Group budgets and optional caps

The group total is the single group-mode budget authority. Group trips reference
the group rather than store an independently editable group budget. The
limit covers a whole schedule across all days and is not debited by Save.
Only the creator/owner edits the total or manages invitations; no one can
edit another member's cap, including the owner.

New memberships, including the creator's, start with null cap, meaning no
personal cap. Members may set, change or clear their own cap. Null never
blocks an authorized operation or planning; zero remains a binding zero.
The smallest defined cap binds every member; with no caps only the group
total binds. A new join changes participants and requires fresh run context,
not cap onboarding.

Invitations are reusable for seven days and can be revoked by the owner.
Joining requires real sign-in and does not reset an existing member's cap.
Current group total, caps and membership are rechecked at Save integration;
previously saved costs remain unchanged until another successful Save.
New planning errors follow Save v2, preserving the frozen Save v1 contract,
version policy and fixtures.

## Trip requests and departures

Personal trips have no group, use the owner's individual amount and remain
private even after their plans are saved. Group trips use their group's
current membership, total and caps. Only the group's owner can create
a group request, and only that request's creator edits it. Another eligible member may
start their own private proposal/draft for the same shared request.

Creating a trip stores dates, same-date activity windows, departure places
and pinned dataset without calling the model. Users separately start AI
planning and complete both confirmations. A departure need not be open or
visited. Check directed travel from departure/time to the first actual stop,
then each later stop; repeat from the requested departure each day. No
automatic first-place pin, admission charge, return leg or inter-day travel.
Use separate date/windows for overnight activities.

Trip edits advance request revision; proposals/drafts bind to their source
revision and must not be used as current after that changes. Previously
saved request/cost snapshots remain unchanged. Save v2 specifies stale
context, current budgets, participant allocation and personal saved privacy.
The frozen PA#2 Save v1 remains unchanged and cannot save new PA#3 plans.

The published 10 December eval format is specified in the eval contract.
HTTP, domain, tools and JSONL use the same original string catalog IDs.
HTTP uses UTC instants while eval uses local times; user/group/trip/plan
IDs remain numeric. The same alias may represent different people in
different requests; retries/resumes keep their original map, and membership
changes require a new run/confirmation rather than silently renumbering it.
Caps/total changes only trigger fresh budget validation. CLI aliases stay
verbatim and request-local, with no production account lookup or persisted
fake user. Both entry points call the same domain services under
[the identity mapping contract](contract/eval.md#application-ids-and-member-aliases). Personal
trusted context uses `groupId: null`
and never a fake singleton group.

## Database and catalog

Use Supabase PostgreSQL for the catalog and all mutable application state.
Keep the published scorer and catalog values unchanged, with only the
explicit user-approved checked_at annotation recorded below for places.json.
The target import verifies hashes, validates references and stores exact
published place/menu string IDs, then commits the catalog atomically.
Identity and every catalog relationship are scoped by dataset version.
The catalog store/importer and forward migration 002 implement original
string identity, including upgrade from populated 001 catalogs. Production
HTTP catalog composition remains subsequent work; default Save v1 seeds are
unchanged.
Imports never run during request handling or server startup.
Only complete places can be published: a non-null admission price, all seven
weekday records and a nonempty priced menu are required. Zero prices and
closed weekdays remain valid. Reject incomplete imports rather than expose
candidate flags in the places API.

Record schema changes as ordered SQL migrations under `migrations/` when
implementation starts. Driver and optional query-builder packages will be
selected during implementation; no ORM is required by this decision. Use
parameterized queries and an explicit transaction boundary for multi-table
writes. Serverless database access uses a bounded connection pool through
the appropriate Supabase pooler, with transport verification configured.
See [Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres).

Cache only immutable catalog data, scoped to dataset version. Correctness
must not depend on a cache, process-local membership or a process-local lock.
Persist plans, proposals, quotas, run counters, events and idempotency records.

## Agent execution and confirmations

The proposal phase creates 8-12 candidates and stops for the owner's first
confirmation. Store pin/remove choices and confirmation state. A draft can
be built only from a confirmed proposal, and the owner reviews or edits it
before Save. Backend access rules hide drafts from every other member.

Run proposal and build work in separate bounded HTTP invocations. Persist
the same run ID, tool count, repair count and accumulated active duration
across both invocations; user confirmation time is excluded. Enforce at most
2 repair rounds, 12 model tool calls (including invalid calls), and 90 seconds
of agent work using a monotonic clock for each active segment. Check the
remaining allowance before external work and cancel work at the deadline.

Use a database lease and request identity to reject simultaneous or repeated
execution of the same phase without calling the model again. A crashed or
expired run is marked interrupted; it cannot reset its budget through a
retry. Do not run untracked background work after returning the response.
At a limit, return the best schema-valid draft available with a warning;
never publish it. Before first confirmation, a limit cannot bypass the gate
to create a draft; the endpoint contract must specify the no-draft outcome.

Save rechecks current permissions, budget context and the edited schedule
inside a consistent transaction. Only `compute_cost` provides amounts. See
[the transaction design](database-design.md#save-and-concurrency).

Weather is injected: fixed files for tests/CLI, Open-Meteo for production.
Capture the forecast used in a run for reproducibility. Store UTC instants
and interpret trip dates/opening periods in `Asia/Ho_Chi_Minh`. The contract
defines the asOf-through-asOf+6 window; outside it only rain checks are
skipped. Missing in-window weather is a provider/data failure, never dry.

## Deployment and secrets

Deploy the static client and the Node.js Fastify API on Vercel under one
public origin. Keep the startup adapter separate from `createApp()` so tests
do not listen on a socket. Vercel supports Fastify as a function with Fluid
Compute; its platform allowance is not the application's 90-second limit.
See [Fastify on Vercel](https://vercel.com/docs/frameworks/backend/fastify) and
[function limits](https://vercel.com/docs/functions/limitations).

Configure production credentials in Vercel's secret environment settings;
configure deployment credentials in GitHub Actions secrets. The Supabase
project URL and browser publishable key may be client configuration; model
keys, database passwords and privileged Supabase credentials must remain
server-only. Assistants never read or write `.env`.

Hobby hosting is subject to usage limits, and Supabase Free can pause after
low activity. Track availability during the marking window and review plan
limits before submission; free hosting is not a guarantee of uninterrupted
service. See [Vercel Hobby](https://vercel.com/docs/plans/hobby) and
[Supabase pausing](https://supabase.com/docs/guides/platform/free-project-pausing).

## Checks and delivery

Keep the four required commands: `npm run lint`, `npm run format:check`,
`npm run typecheck`, `npm test`. When adding the frontend, extend them to
cover TSX, route type generation, frontend configuration and relevant tests.
Unit/contract tests remain offline. Database integration checks use a
separate disposable database; they must not require deployment credentials.

On merges to `main`, a deploy job must depend on all four checks, build the
application, check the browser bundle for model-key leakage, and deploy the
checked revision. Prevent an independent Git integration from publishing
production before those checks. After deployment, verify its revision and
scan the JavaScript actually served. CI must also include the `pa3` tag.

Before handoff, verify persistence across restart, the invite link with a
second account, four accounts in one group with different caps, per-account
agent quotas, both privacy gates and Save idempotency on the deployment.

## Implementation order and unresolved inputs

1. Add places/groups/trips contracts in separate commits after inspecting
   `data/README.md` and the relevant files.
2. Implement catalog types/import, store interfaces, opening-hour checks,
   auth, group/trip persistence and the frontend, in separate feature commits.
3. B implements proposal/draft contracts, cost computation, validator and
   both confirmations; C implements tools and the bounded agent.
4. A integrates CLI/eval and submission after B/C handoffs.

The travel-eval README, scorer, 12 requests and frozen weather are now in
`data/travel-eval/`. Their adapter/allocation rules are specified, not yet
implemented. At the user's explicit request on 11 December, the local
catalog adds checked_at: "2026-11-24" to each place, with updated current
SHA and retained publisher fingerprints. This resolves the date mismatch
locally, not the lecturer's published-byte requirement; see the eval contract. Model/provider, spending cap,
photo sources, exact package versions and deployment configuration remain
implementation work. This decision does not claim a deployment URL or a
working CLI.
