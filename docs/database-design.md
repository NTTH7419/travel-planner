# PA#3 PostgreSQL database design

Decision date: 9 December 2026. Import the published catalog into Supabase
PostgreSQL and use positive numeric IDs in the application/API, while keeping
the source IDs needed to trace records and exchange data with eval tools.
This is a logical design for subsequent migrations, not an applied schema
or a replacement for the API contracts.

## Types and identity

- Application entity IDs use positive `integer` identity columns. Supabase
  Auth's UUID is an external subject stored uniquely on the application user.
- Catalog identity is `(dataset_version_id, source_id)`, with a separate
  numeric primary key. Never derive item IDs by concatenating digits.
- Money is nonnegative integer VND. Use `integer` for catalog prices and
  `bigint` for budgets/computed totals, with explicit driver conversion and
  safe-integer bounds before exposing JSON numbers. No floating-point money
  or SQL/model recalculation of costs; totals come from `compute_cost`.
- Use `timestamptz` for instants, `date` for trip dates, and integer minutes
  for local daily time ranges. Interpret local time in `Asia/Ho_Chi_Minh`.
- Use foreign keys, unique constraints and checks for structural integrity.
  Authorization and validator decisions remain backend responsibilities.

## Catalog tables

| Table                   | Columns and constraints                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dataset_versions`      | `id`, `label`, nullable `publisher_version`, `checked_at`, `imported_at`, unique `manifest_sha256`, `file_hashes jsonb`, `status` (`importing`/`ready`), `is_active` (at most one ready active release). The label must not pretend the check date is an official release version.                                                                                           |
| `places`                | `id`, `dataset_version_id`, `source_id`, `name`, nullable `name_en`, `category`, `category_vi`, `district`, `address`, `lat`, `lon`, `coord_precision`, `description`, `indoor_outdoor`, `ticket_price_vnd` (NOT NULL, >= 0), `price_level`, `typical_duration_min`, nullable `opening_hours_note`. Unique `(dataset_version_id, source_id)` and `(id, dataset_version_id)`. |
| `place_opening_days`    | `place_id`, `weekday` (1-7), `closed` (NOT NULL); composite primary key. Every published place has exactly seven day records.                                                                                                                                                                                                                                                |
| `place_opening_periods` | `place_id`, `weekday` (1=Monday through 7=Sunday), `period_no`, `opens_minute`, `closes_minute`. Primary key `(place_id, weekday, period_no)` and FK to its opening day; start is within the opening day and end is greater than start. Import validates nonoverlapping periods.                                                                                             |
| `menu_items`            | `id`, `dataset_version_id`, `source_id`, `place_id`, `name`, `kind`, `price_vnd`. Unique `(dataset_version_id, source_id)` and `(id, place_id)`. Composite place/version FK prevents a menu item belonging to another release.                                                                                                                                               |
| `place_interests`       | `place_id`, `interest_code`; composite primary key. Preserve the publisher's interest vocabulary.                                                                                                                                                                                                                                                                            |
| `place_sources`         | `id`, `place_id`, `url`, `covers text[]`; preserve source records from the JSON.                                                                                                                                                                                                                                                                                             |
| `place_photos`          | `id`, `place_id`, `url`, `attribution`, `license`, `sort_order`; separately sourced product assets, not invented dataset fields.                                                                                                                                                                                                                                             |
| `travel_times`          | `dataset_version_id`, `from_place_id`, `to_place_id`, `minutes`, `distance_m`; composite primary key on version/from/to and composite FKs to places in that version. Preserve `mode`, units, method, source and computation date in release metadata.                                                                                                                        |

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

| Table                 | Columns and constraints                                                                                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`               | `id`, unique `auth_subject uuid`, `display_name`, `created_at`. Passwords stay with Supabase Auth.                                                                                                                                                    |
| `user_interests`      | `user_id`, `interest_code`; composite primary key. Free profile text, if introduced, is untrusted data.                                                                                                                                               |
| `user_visited_places` | `user_id`, `place_id`, `visited_at`; composite key for the profile's visited-place set. Full check-in/review features are later scope.                                                                                                                |
| `groups`              | `id`, `name`, `created_by`, `total_budget_vnd`, `revision`, `created_at`. Creator references `users`; creation also inserts membership in one transaction.                                                                                            |
| `group_members`       | `group_id`, `user_id`, nullable `cap_vnd`, `joined_at`; composite primary key. A user may join multiple groups. Null is initial setup state only; each member must set their own cap before group actions, and every cap must be set before planning. |
| `group_invites`       | `id`, `group_id`, `created_by`, unique `token_hash`, `expires_at`, nullable `revoked_at`. Store a hash, not the plaintext invite token. Join inserts membership idempotently under the invite's contract rules.                                       |
| `trips`               | `id`, nullable `group_id`, `created_by`, `dataset_version_id`, `starts_on`, `ends_on`, `budget_mode`, nullable `individual_budget_vnd`, `revision`, `created_at`, `updated_at`. Scope and dataset are immutable; personal mode has no group.          |
| `trip_days`           | `trip_id`, `dataset_version_id`, `local_date`, `starts_minute`, `ends_minute`, `start_place_id`; primary key trip/date. Composite FKs bind the request and first place to the same release. End minutes include next-day spillover.                   |

The [trips contract](contract/trips.md) defines the web request shape. Enforce
scope with DB checks: group mode has a group and no individual amount;
individual mode has no group and a non-null individual amount. The creator
is an immutable user FK; a group trip's creator must be the group's owner
and a current member. Enforce that authorization before cap-readiness
gates and recheck it in the creation transaction. A composite group/creator
FK to the group's ID/owner pair can enforce the same association, with the
corresponding unique parent key. Personal trips never create a synthetic group or inherit another
group's caps. Their requests and saved plans stay owner-only.

Each trip pins a ready dataset version. Every day has a fixed first-stop
place in that release, local date and activity window. Replace the earlier
arbitrary `start_location` idea with `trip_days.start_place_id`: users arrange
to arrive there, and that visit begins at `starts_minute`. Travel checks start
between scheduled stops, not before each day's first visit. Validate opening
at that instant on input; the complete visit/cost/weather checks remain in
the validator. Do not parse free-text notes as opening rules.

Derive `starts_on`/`ends_on` from the first/last activity-date labels; encode
overnight ending in `ends_minute`, which may exceed 1440. Require increasing
unique dates and nonoverlapping converted windows. Read-only UTC timestamps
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
inserts a member with null cap. Members may read setup information and set
their own cap. Other group actions require the caller's cap, while group
planning waits for every member's cap. Zero is valid; clients cannot clear a
set cap back to null. Enforce those transitions in the write service and DB
write path, with the group membership/cap checks in the same transaction.

Keep a unique group/user membership key. Group-context revision increments
for changed name, total, cap or a new membership, not for unchanged values,
invitation lifecycle or repeated joins. Invite tokens are random secrets;
store only their hash, use a fixed seven-day lifetime and serialize joins
with revocation/expiry checks. [The groups contract](contract/groups.md)
defines roles, setup exceptions, response types and retry behavior.

At Save integration, re-read current group membership/readiness, caps and
total under a consistent lock before validation. A run snapshot does not
override them. Updating the group does not rewrite saved plan costs. The
existing Save contract must be updated separately before adding any new
readiness response or check; its legacy fixtures remain unchanged.

Membership, caller and trip/group association are resolved from verified
server context. Profile/model arguments cannot pick a different user or
group. Enforce "set my cap" in the API, including direct requests.

## Proposals, plans and agent runs

These tables define the storage boundaries for B and C. Their endpoint and
JSON schemas land in their own contract changes; per-person cost allocation
must follow the travel-eval spending rules when supplied.

| Table                 | Columns and constraints                                                                                                                                                                                                                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `proposals`           | `id`, `trip_id`, `trip_revision`, `owner_id`, `status` (`proposed`/`confirmed`), `day_frame jsonb`, `revision`, `created_at`, nullable `confirmed_at`. The trip revision is server-recorded.                                                                                                                               |
| `proposal_places`     | `proposal_id`, `place_id`, `position`, `selection` (`keep`/`pin`/`remove`); primary key on proposal/place and unique proposal/position.                                                                                                                                                                                    |
| `proposal_scores`     | `proposal_id`, `place_id`, `user_id`, `score` (0-10), `reason`; composite FK to the proposed place and primary key on proposal/place/user.                                                                                                                                                                                 |
| `plans`               | `id`, `trip_id`, `trip_revision`, `owner_id`, nullable `proposal_id`, `dataset_version_id`, `status` (`draft`/`saved`), `revision`, nullable `warning jsonb`, `total_vnd`, nullable `request_snapshot jsonb`, `created_at`, nullable `saved_at`. Keep the request snapshot on Save; legacy fixture adaptation is separate. |
| `plan_stops`          | `id`, `plan_id`, `dataset_version_id`, `position`, `place_id`, `starts_at`, `ends_at`; unique plan/position; end after start.                                                                                                                                                                                              |
| `plan_stop_items`     | `id`, `stop_id`, `place_id`, `item_id`, `position`, `qty`, nullable `unit_price_vnd`; unique stop/position. Composite FKs bind the stop and selected item to the same place. Saved prices are server snapshots.                                                                                                            |
| `plan_member_costs`   | `plan_id`, `user_id`, `cost_vnd`; composite primary key. Store only results from `compute_cost`.                                                                                                                                                                                                                           |
| `weather_snapshots`   | `id`, `source`, `fetched_at`, forecast coverage, location and provider payload. Preserve the fixed-file hash or live forecast used by a run/Save.                                                                                                                                                                          |
| `agent_runs`          | `id`, `trip_id`, `owner_id`, nullable `proposal_id`, nullable `best_plan_id`, `status`, `tool_calls`, `repair_rounds`, `active_ms`, model, context snapshot, `lease_token`, `lease_expires_at`, timestamps.                                                                                                                |
| `agent_run_events`    | `run_id`, `sequence`, `event_type`, `recorded_at`, `active_ms`, `payload jsonb`; primary key run/sequence. Include raw model tool arguments, results, validation failures and token usage, without infrastructure secrets.                                                                                                 |
| `idempotency_records` | `user_id`, `key`, `operation`, `resource_id`, `request_hash`, response status/body, `created_at`, `expires_at`; unique `(user_id, key)`, preserving the existing per-caller scope across plan IDs.                                                                                                                         |

Where a child repeats `dataset_version_id` or `place_id`, add the matching
composite unique key on its parent and a composite FK. This prevents mixing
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

Run context captures the member IDs, caps, trip revision, dataset and weather
used for that run. It is audit evidence, not authority to override the current
Save checks. Tool/session identity stays outside model-controlled arguments.
Privacy filters apply before prompt logging; operational correlation IDs do
not authorize access to prompts or drafts.

## Import and stable IDs

1. Read `data/README.md`, hash the source bytes and validate JSON types,
   duplicate IDs, menu ownership, opening periods and matrix dimensions.
2. Start one import transaction and acquire a lock for the manifest. An
   existing ready manifest returns its existing mapping without inserts.
3. Insert the release, places and menus, preserving `source_id` and all
   published values. Allocate numeric identities in a deterministic source
   order on the first import; sequence order is not the mapping interface.
4. Resolve all menu/matrix references through the imported source-ID map.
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

- Unique source keys and composite FK keys as described above.
- Search indexes on release/category, release/district and
  release/price-level; opening-period lookup on place/weekday.
- Member lookup on user/group, trip lookup on group, proposal lookup on
  owner/trip, and plan lookup on trip/status plus owner/trip.
- Event lookup by run/sequence, invite lookup by token hash, and the unique
  idempotency key. Add further indexes only for measured queries.
- Keep application tables outside browser-exposed schemas. Grant the backend
  role the required operations and reserve migrations/import for another
  role. Backend permission checks remain mandatory even with DB isolation.

## Remaining contract inputs

The exact travel-eval request/plan format, item allocation, start-point travel
semantics and weather beyond forecast must be settled from the published
eval guide and contract before implementing those policies. Persisted group
memberships now have the agreed cap-setup gate; do not guess or rewrite the
format/optional fields of external eval requests. This design does not
authorize guessed spending rules, validator changes or changes to existing
contract tests.
