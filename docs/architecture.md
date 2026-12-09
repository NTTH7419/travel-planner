# PA#3 architecture decisions

Decision date: 9 December 2026. The selected stack is React, Vite and React
Router Framework Mode, backed by Fastify, Supabase PostgreSQL and Supabase
Auth, with the web application deployed on Vercel.

This is the implementation target. The repository still runs the PA#2
in-memory API. New endpoint contracts must land separately before their
implementation; this document does not change [the Save contract](contract/save-plan.md).
The [places contract](contract/places.md) specifies catalog search, separate
filter metadata and details, including price ranges and opening-time overlap.
The [groups contract](contract/groups.md) specifies membership, invitation
links, owner-managed totals and mandatory cap setup.
The [trips contract](contract/trips.md) specifies private personal requests,
shared group requests and a fixed first visit for each activity day.

## Frontend and routing

Keep the frontend in `web/`. Use React Router Framework Mode with its Vite
plugin, route modules, generated route types, nested layouts, pending UI and
route error boundaries. The initial rendering strategy is SPA mode with
`ssr: false`, retaining Fastify as the backend. Framework Mode and SPA mode
are compatible; this is not React Router Data Mode.

Route `clientLoader` and `clientAction` functions call `/v1` through a shared
HTTP client that attaches the current Bearer token and interprets problem
details. Browser route guards improve navigation, while API checks enforce
access. Build-time shell rendering must be safe without browser globals or
user credentials; it must not fetch private application data.

The public origin serves the client build and routes `/v1` to the Fastify
function. API routing takes precedence over SPA fallback, so an unknown API
path still returns problem details rather than `index.html`. Client assets
are served as static build output. Local development proxies `/v1` to the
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
production DB or live forecast. Source-ID translation happens at the eval
boundary. Numeric DB IDs must never be guessed from a source ID or an array
position. See [database design](database-design.md).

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

## Group budgets and cap setup

The group total is the single group-mode budget authority. Group trips reference
the group rather than store an independently editable group budget. The
limit covers a whole schedule across all days and is not debited by Save.
Only the creator/owner edits the total or manages invitations; no one can
edit another member's cap, including the owner.

New memberships, including the creator's, start with null cap. Setup reads
and self-cap assignment remain available; other operations in that group
require the caller's cap. Group planning waits for all members to set caps.
Caps can be changed but not cleared to null. A new join therefore pauses
planning readiness until that member completes setup.

Invitations are reusable for seven days and can be revoked by the owner.
Joining requires real sign-in and does not reset an existing member's cap.
Current group total, caps and membership are rechecked at Save integration;
previously saved costs remain unchanged until another successful Save.
New planning/readiness errors must be documented in the appropriate endpoint
contract first, preserving the existing Save version policy and fixtures.

## Trip requests and first visits

Personal trips have no group, use the owner's individual amount and remain
private even after their plans are saved. Group trips use their group's
current membership, total and caps. Only the group's owner can create
a group request, and only that request's creator edits it. Another eligible member may
start their own private proposal/draft for the same shared request.

Creating a trip stores its dates, activity windows, fixed first places and
pinned dataset, without calling the model. Users separately start AI planning
and complete both confirmations. Each first place is the first actual stop
at the specified start time, with no system-planned travel to it. Users
arrange arrival themselves; the first visit still undergoes all applicable
validation. Fixed starts cannot be removed through proposal/manual editing.

Trip edits advance request revision; proposals/drafts bind to their source
revision and must not be used as current after that changes. Previously
saved request/cost snapshots remain unchanged. B's planning contracts must
specify revision handling and private personal Save explicitly: the frozen
PA#2 Save contract currently assumes a group and must not be silently
reinterpreted by these new request endpoints.

The web request schema is now specified. Exact travel-eval wire formats
remain adapter work once the published guide is available; both entry points
call the same domain services. Personal trusted context uses `groupId: null`
and never a fake singleton group.

## Database and catalog

Use Supabase PostgreSQL for the catalog and all mutable application state.
Keep the original published JSON and scorer in the repository unchanged.
An explicit import operation verifies hashes, validates references, allocates
numeric IDs and records source IDs, then commits the catalog atomically.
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
must define handling of dates outside the forecast window.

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

The travel-eval README, scorer, requests and fixed weather are not present
yet. Their exact wire formats and spending semantics must be checked before
implementing the eval adapter and finalizing plan-allocation rules. The web
trip schema is defined independently in its contract. Model/provider, spending cap,
photo sources, exact package versions and deployment configuration remain
implementation work. This decision does not claim a deployment URL or a
working CLI.
