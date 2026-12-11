# PA#3 PostgreSQL database design

Decision date: 9 December 2026; revised 10 December 2026 for original catalog
IDs at the user's request. Places and menu items use their published string
IDs directly in the API, domain, tools and PostgreSQL; no numeric catalog
surrogates or second source_id column. Users/groups/trips/plans and dataset
versions retain numeric IDs. This supersedes the earlier numeric-catalog
choice. The catalog portion is implemented by migrations 001 and forward
002, plus the string-ID store/importer. Other application tables remain a
logical target, not an applied schema; see [its status and migration work](catalog-import.md#original-id-migration-required).

## Types and identity

- Noncatalog entity IDs use positive integer identity columns. Supabase
  Auth's UUID remains an external subject unique on the application user.
- Places.id and menu_items.id are text containing the exact published
  places.id and menu_items.item_id. Their primary keys are
  `(dataset_version_id, id)`. A string may recur in another release, so every
  catalog FK must carry or unambiguously inherit that release. Do not allocate
  numeric aliases, duplicate source_id or parse numeric suffixes. A catalog
  id is exact and case-sensitive; use C collation for deterministic ordering.
- Money is nonnegative integer VND. Use `integer` for catalog prices and
  `bigint` for budgets/computed totals, with explicit driver conversion and
  safe-integer bounds before exposing JSON numbers. No floating-point money
  or SQL/model recalculation of costs; totals come from `compute_cost`.
- Use `timestamptz` for instants, `date` for trip dates, and integer minutes
  for local daily time ranges. Interpret local time in `Asia/Ho_Chi_Minh`.
- Use foreign keys, unique constraints and checks for structural integrity.
  Authorization and validator decisions remain backend responsibilities.

## Catalog tables

| Table                   | Columns and constraints                                                                                                                                                                                                                                                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dataset_versions`      | Numeric id; label, nullable publisher_version, checked_at, imported_at, unique manifest_sha256, file_hashes jsonb, status importing/ready, is_active (at most one ready active release). Do not pretend the check date is an official release version.                                                                                                      |
| `places`                | dataset_version_id integer and id text from places.json.id form the primary key. name, nullable name_en, category/category_vi, district, address, lat/lon, coord_precision, description, indoor_outdoor, ticket_price_vnd (NOT NULL >= 0), price_level, typical_duration_min, nullable opening_hours_note. No numeric place key and no duplicate source_id. |
| `place_opening_days`    | dataset_version_id, place_id text, weekday 1-7, closed NOT NULL; primary key version/place/weekday and composite FK to places. Seven rows per place.                                                                                                                                                                                                        |
| `place_opening_periods` | dataset_version_id, place_id text, weekday, period_no, opens_minute, closes_minute; primary key version/place/weekday/period, FK to opening day. Start in opening day, end greater than start, nonoverlapping periods.                                                                                                                                      |
| `menu_items`            | dataset_version_id integer and id text from menu_items.json.item_id form the primary key. place_id text, name, kind, price_vnd. Composite FK version/place to places; unique version/id/place for child ownership FKs. No numeric menu key and no duplicate source_id.                                                                                      |
| `place_interests`       | dataset_version_id, place_id text, interest_code; primary key version/place/code and FK version/place. Preserve publisher vocabulary.                                                                                                                                                                                                                       |
| `place_sources`         | Numeric metadata-row id (no published ID exists for this row), dataset_version_id, place_id text, url, covers text[]; composite FK version/place.                                                                                                                                                                                                           |
| `place_photos`          | Numeric asset-row id, dataset_version_id, place_id text, url, attribution, license, sort_order; separately sourced assets with composite FK version/place.                                                                                                                                                                                                  |
| `travel_times`          | dataset_version_id, from_place_id text, to_place_id text, minutes, distance_m; primary key version/from/to and two composite FKs to places in that version. Matrix mode/units/method/source/computation date stay in release metadata.                                                                                                                      |

Retain all fields from the source, including nullable names/notes and source
provenance. Check coordinates, enumerations, price level 1-4 and nonnegative
integer prices/distances. Tickets priced at zero are valid. The user requires
complete data at import: admission prices and menu prices are NOT NULL,
every place has all seven opening-day records, and every place has at least
one menu item. A closed day has zero periods; an open day has at least one.
Enforce row-local checks and NOT NULL constraints in SQL, plus the cross-row
day/menu cardinality checks at transaction completion and before marking a
release ready. NOT NULL on a foreign key alone cannot guarantee a child row
exists. Reject incomplete input atomically rather than publish a partial
place or invent a price. Keep the published input files unchanged.

Opening periods store `26:00` as 1560 minutes, attached to the weekday on
which the place opens. A lookup after midnight considers both that day's
periods and the previous day's spillover. Places search uses positive-duration
overlap with the requested interval, including a range that crosses a midday
closure. In contrast, the plan validator checks the complete scheduled stop
and never bridges a closure. Full-day search still requires some opening on
the selected day. See [the places contract](contract/places.md) and the
[publisher's opening-hour rules](../data/README.md#đọc-giờ-mở-cửa).

The matrix currently yields 22,500 directed rows, including 150 diagonal
rows. Diagonal time/distance is zero; different places can have zero distance
and positive travel time. A-to-B need not equal B-to-A. Decode rows using
`place_ids`, never the order of `places.json`.

All published places satisfy the structural candidate-data requirements;
HTTP responses need no eligibility flag or incomplete-place toggle. Retain
defensive `isCandidate` checks for file adapters and tools, and their tests.
Attraction menus with only one item are valid. `ticket_price_vnd` is for
display/filtering; selected menu lines already include admission, so it must
not be added again.

## Accounts, groups and trips

| Table                 | Columns and constraints                                                                                                                                                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`               | `id`, unique `auth_subject uuid`, `display_name`, `created_at`. Passwords stay with Supabase Auth.                                                                                                                                                          |
| `user_interests`      | `user_id`, `interest_code`; composite primary key. Free profile text, if introduced, is untrusted data.                                                                                                                                                     |
| `user_visited_places` | user_id, dataset_version_id, place_id text, visited_at; primary key user/version/place with composite FK to places. Profiles retain exact published IDs.                                                                                                    |
| `groups`              | `id`, `name`, `created_by`, `total_budget_vnd`, `revision`, `created_at`. Creator references `users`; creation also inserts membership in one transaction.                                                                                                  |
| `group_members`       | `group_id`, `user_id`, nullable `cap_vnd`, `joined_at`; composite primary key. A user may join multiple groups. Null means no personal cap and never blocks planning. A member may set/change/clear only their own cap; lowest non-null cap binds everyone. |
| `group_invites`       | `id`, `group_id`, `created_by`, unique `token_hash`, `expires_at`, nullable `revoked_at`. Store a hash, not the plaintext invite token. Join inserts membership idempotently under the invite's contract rules.                                             |
| `trips`               | `id`, nullable `group_id`, `created_by`, `dataset_version_id`, `starts_on`, `ends_on`, `budget_mode`, nullable `individual_budget_vnd`, `revision`, `created_at`, `updated_at`. Scope and dataset are immutable; personal mode has no group.                |
| `trip_days`           | trip_id, dataset_version_id, local_date, starts_minute, ends_minute, start_place_id text; primary key trip/date. FKs bind trip/release and departure version/id. Same-date window: 0 <= starts_minute < ends_minute <= 1440.                                |

The [trips contract](contract/trips.md) defines the web request shape. Enforce
scope with DB checks: group mode has a group and no individual amount;
individual mode has no group and a non-null individual amount. The creator
is an immutable user FK; a group trip's creator must be the group's owner
and a current member. Enforce that authorization and recheck it in the
creation transaction; missing caps introduce no authorization/readiness gate. A composite group/creator
FK to the group's ID/owner pair can enforce the same association, with the
corresponding unique parent key. Personal trips never create a synthetic group or inherit another
group's caps. Their requests and saved plans stay owner-only.

Each trip pins a ready dataset version. `trip_days.start_place_id` is the
departure, not a mandatory first visit. It must exist in that release but
need not be open/visited. Check travel from departure at starts_minute to
the first stop, then between stops. No implicit pins, costs or return legs.
Full actual visit/cost/weather checks remain in the shared validator; notes
are not executable rules. This supersedes the 9 December first-stop design.

Derive `starts_on`/`ends_on` from first/last activity-date labels. Require
increasing unique dates and same-date windows ending at most at midnight;
represent overnight activities by separate requested dates/windows. Read-only UTC timestamps
derive from `Asia/Ho_Chi_Minh`, never from the host timezone.

Group-mode trips reference `groups.total_budget_vnd` as their single budget
authority and have no separate group-budget column. Only individual mode
carries an individual amount. Both limit the whole schedule across all days;
the group total is not a balance debited by saving plans. The eventual CLI
adapter must map the published eval format without pretending it is already
identical to this web schema.

The creator is the fixed owner in this version (`created_by` maps to the
API's `ownerId`). Only that owner edits the group name/total and manages
invitations. Creation inserts an owner membership with null cap; joining
inserts a member with null cap. Null is a valid absent limit; members may
set/change/clear their own cap. No cap gate applies. Zero remains a binding
cap. Read current membership, minimum defined cap and total consistently;
only the group total binds if all caps are null.

Keep a unique group/user membership key. Group-context revision increments
for changed name, total, cap or a new membership, not for unchanged values,
invitation lifecycle or repeated joins. Invite tokens are random secrets;
store only their hash, use a fixed seven-day lifetime and serialize joins
with revocation/expiry checks. [The groups contract](contract/groups.md)
defines roles, optional caps, response types and retry behavior.

At Save v2, re-read current group membership, optional caps and
total under a consistent lock before validation. A run snapshot does not
override them. Updating the group does not rewrite saved plan costs. The
new [Save v2 contract](contract/save-plan-v2.md) defines the check order;
frozen v1 behavior and legacy fixtures remain unchanged.

Membership, caller and trip/group association are resolved from verified
server context. Profile/model arguments cannot pick a different user or
group. Enforce "set my cap" in the API, including direct requests.

## Proposals, plans and agent runs

These tables define the storage boundaries for B and C. Their endpoint and
JSON schemas follow [eval](contract/eval.md) and [Save v2](contract/save-plan-v2.md).
Per-person cost allocation uses explicit item recipients and per-recipient qty.

| Table                    | Columns and constraints                                                                                                                                                                                                                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `proposals`              | `id`, `trip_id`, `trip_revision`, `owner_id`, `status` (`proposed`/`confirmed`), `day_frame jsonb`, `revision`, `created_at`, nullable `confirmed_at`. The trip revision is server-recorded.                                                                                                                               |
| `proposal_places`        | proposal_id, dataset_version_id, place_id text, position, selection keep/pin/remove; primary key proposal/place, unique proposal/position; release bound to proposal trip and composite FK to places.                                                                                                                      |
| `proposal_scores`        | `proposal_id`, `place_id`, `user_id`, `score` (0-10), `reason`; composite FK to the proposed place and primary key on proposal/place/user.                                                                                                                                                                                 |
| `plans`                  | `id`, `trip_id`, `trip_revision`, `owner_id`, nullable `proposal_id`, `dataset_version_id`, `status` (`draft`/`saved`), `revision`, nullable `warning jsonb`, `total_vnd`, nullable `request_snapshot jsonb`, `created_at`, nullable `saved_at`. Keep the request snapshot on Save; legacy fixture adaptation is separate. |
| `plan_stops`             | Numeric stop-row id, plan_id, dataset_version_id, position, place_id text, starts_at, ends_at; unique plan/position and id/version/place. Composite FKs bind plan/release and catalog version/place. End after start.                                                                                                      |
| `plan_stop_items`        | Numeric line-row id, stop_id, dataset_version_id, place_id text, item_id text, position, qty, nullable unit_price_vnd; unique stop/position. FK stop/version/place binds owning stop; FK version/item/place binds exact menu and ownership. Qty is per recipient; saved prices are server snapshots.                       |
| `plan_item_recipients`   | `plan_id`, `stop_item_id`, `user_id`; primary key item/user. Composite FKs bind line to its plan and user to the plan participant snapshot; persist expanded recipients even when input omitted for.                                                                                                                       |
| `plan_participants`      | plan_id integer, user_id integer, alias text NOT NULL, nullable cap_vnd; unique plan/user and plan/alias. Private saved-revision participant snapshot copied from the trusted immutable run map; never a global membership alias or browser-visible map.                                                                   |
| `plan_member_costs`      | `plan_id`, `user_id`, `cost_vnd`; composite primary key. Store only results from `compute_cost`.                                                                                                                                                                                                                           |
| `weather_snapshots`      | `id`, `source`, `fetched_at`, forecast coverage, location and provider payload. Preserve the fixed-file hash or live forecast used by a run/Save.                                                                                                                                                                          |
| `agent_runs`             | `id`, `trip_id`, `owner_id`, nullable `proposal_id`, nullable `best_plan_id`, `status`, `tool_calls`, `repair_rounds`, `active_ms`, model, context snapshot, `lease_token`, `lease_expires_at`, timestamps.                                                                                                                |
| `agent_run_participants` | run_id integer, user_id integer, alias text NOT NULL; primary key run/user and unique run/alias. Application user FK and one immutable authorized participant map per web run; individual me or group m1/m2 by initial ascending userId order. No CLI fake-account rows.                                                   |
| `agent_run_events`       | `run_id`, `sequence`, `event_type`, `recorded_at`, `active_ms`, `payload jsonb`; primary key run/sequence. Include raw model tool arguments, results, validation failures and token usage, without infrastructure secrets.                                                                                                 |
| `idempotency_records`    | `user_id`, `key`, `operation`, `resource_id`, `request_hash`, response status/body, `created_at`, `expires_at`; unique `(user_id, key)`, preserving the existing per-caller scope across plan IDs.                                                                                                                         |

Every catalog reference uses the original text ID and pinned release.
Where a child repeats dataset_version_id/place_id/item_id, use matching
parent composite unique keys and FKs, never a FK to a globally unique text
id alone. Scores may inherit release through their proposal_places parent.
Numeric stop/line/proposal IDs identify authored rows, not catalog aliases. This prevents mixing
releases or ordering an item from another place. A plan's dataset version
must match its trip, and a proposal linked to a plan must belong to that same
trip and plan owner. In a shared trip, the run/plan owner need not be the trip
creator; a personal run/plan must belong to the personal trip owner. A new
agent-created draft requires a confirmed proposal.
Legacy PA#2 seeded drafts remain available in the default in-memory adapter;
they do not bypass the production creation gate.

Record the source trip revision on new proposals and plans. An edited
request invalidates using older proposals/drafts for new confirmation/build/
Save operations; compare revisions rather than deleting private evidence.
The recorded revision is a version stamp, not a foreign key to the trip's
mutable current revision that would prevent edits or rewrite old evidence.
Retain a saved request snapshot alongside its cost snapshot so later trip
edits do not rewrite history or audience. B must specify the corresponding
planning/Save behavior, including personal-plan support, in its own contract
changes before implementation; do not invent anchors/snapshots for legacy
Save fixtures or silently change their versioned behavior.

Run context captures numeric user/group/trip/plan IDs, caps, trip revision,
dataset/weather and the immutable alias-to-numeric-user mapping specified
in [eval.md](contract/eval.md#application-ids-and-member-aliases). Group
membership continues to use numeric user_id, never m1/m2. Each run maps a
unique alias to exactly one authorized user and vice versa; copy the map to
private plan/revision snapshots. Raw tool logs/results use aliases, HTTP
recipients/costs use numeric users. Map changes or changed participant sets
require new run/confirmation; cap/total changes do not renumber aliases.
CLI aliases refer only to request-local in-memory participants; any internal
keys stay local, not persisted as application users. Eval requestId is text
correlation data, not a FK to numeric trip/plan. Never expose the map through
group/trip metadata, PlanV2/requestSnapshot or model payloads. This is audit evidence, not authority to override the current
Save checks. Tool/session identity stays outside model-controlled arguments.
Privacy filters apply before prompt logging; operational correlation IDs do
not authorize access to prompts or drafts.

## Import and stable IDs

1. Read `data/README.md`, hash the source bytes and validate JSON types,
   duplicate IDs, menu ownership, opening periods and matrix dimensions.
2. Start one import transaction and acquire a lock for the manifest. An
   existing ready manifest returns its existing release without inserts.
3. Insert places.id and menu_items.id directly from published string IDs;
   insert place_id from the published menu parent string. No catalog identity
   sequence, alternate key or source-to-number map is created.
4. Resolve all menu/matrix references by exact text IDs in that release.
   Insert seven opening-day records per place, their periods, interests,
   sources and directed travel rows. Preserve closed days explicitly.
5. Check counts (currently 150 places, 602 menu items, 22,500 travel rows)
   and references, mark the release ready and commit. Roll back on failure.

Activate a ready release explicitly in a transaction, keeping at most one
active release. Activation must never select an incomplete/importing release
or change the release pinned by an existing trip.

Never truncate and reseed a referenced release. A changed manifest creates
a new release; existing trips/plans keep their old one. The application role
can read imported catalog rows but cannot mutate them. Additional photos are
separate from immutable published fields. File adapters retain source IDs;
the eval adapter converts according to the supplied scorer format, without
modifying the source files. In-memory PA#2 fixture IDs/prices are independent
of production identities and remain exactly as the existing contract says.

## Save and concurrency

1. Authenticate, resolve the plan and enforce visibility/ownership. Hidden
   and missing resources must keep the same contracted response.
2. Look up the caller's key and honor a successful replay before further
   schedule validation. Fingerprint the plan ID and complete parsed JSON body
   with canonical key ordering; keys cannot be reused on another plan. Keep
   the contract's full authentication/header/JSON/visibility/check order.
3. Acquire the weather evidence needed for validation without holding a
   database transaction open across external requests.
4. In one transaction, lock/recheck the plan, trip and budget/membership
   context in a fixed order. Use a group-level lock or consistent row locks;
   every competing cap/membership/budget writer follows the same protocol.
5. Serialize on a transaction-scoped caller/key lock and recheck the key
   before mutation. Validate the submitted stops and compute amounts against
   the locked context. On rejection, leave status, stops and revision
   unchanged, including when the plan was already saved.
6. On success, write stops, server-priced items, member costs, computed
   total, incremented revision and `saved_at`, and finalize the idempotency
   result in the same transaction. Store only successful responses, retain
   keys for at least 24 hours and release locks on commit/rollback. A later
   Save with a new key can update a saved plan as the contract specifies.

Concurrent saves wait on the caller/key lock and then replay or reject a
changed fingerprint. Returning a new in-flight error instead would require
its own additive contract change; this design does not introduce one. If
notification delivery is implemented, record a publication event uniquely
by plan/revision in the Save transaction and deduplicate delivery retries.

Do not hold transactions open during model calls or human confirmation.
Agent execution uses a separate persistent lease; taking or renewing it must
compare the lease token atomically. Persist observed calls and counters so
duplicate requests cannot reset limits. An interrupted run cannot silently
replay external model work as though it were free.

## Indexes and access

- Composite version/original-ID primary keys and versioned FKs above.
- Search indexes on release/category, release/district and
  release/price-level; opening-period lookup on place/weekday.
- Member lookup on user/group, trip lookup on group, proposal lookup on
  owner/trip, and plan lookup on trip/status plus owner/trip.
- Event lookup by run/sequence, invite lookup by token hash, and the unique
  idempotency key. Add further indexes only for measured queries.
- Keep application tables outside browser-exposed schemas. Grant the backend
  role the required operations and reserve migrations/import for another
  role. Backend permission checks remain mandatory even with DB isolation.

## Contract integration status

The 10 December [eval contract](contract/eval.md) now defines original
string catalog identity, departure travel, optional/minimum caps, recipient quantities,
forecast window and file outputs. [Save v2](contract/save-plan-v2.md) specifies
new planning Save; legacy v1 is unchanged. Persist run/saved effective asOf,
alias map, participant set and weather evidence for reproduction. The new
accounts/planning/alias tables above remain future migrations. Catalog
migration 001 is unchanged; forward 002 implements original-ID keys and
versioned references. The checker, dev set, other published catalog files
and legacy Save fixtures/tests remain untouched; catalog tests follow the
approved local manifest and revised identity contract.
The user-approved 11 December local catalog annotation supplies per-place
checked_at: "2026-11-24" and changes its trusted file/manifest fingerprint.
Keep the original published fingerprint as provenance. Import creates a new
release for this annotated manifest; existing pinned releases are untouched.
The common check date remains in release metadata; no per-place SQL schema
change is required for this uniform eval-only metadata addition.
