# Trips API contract version 1

PA#3, agreed 9 December 2026. This contract specifies personal and group trip
requests before implementation. It adds no model calls, proposals, drafts
or Save behavior to the HTTP API.

**Reason for this contract:** the brief requires dates, activity hours, a
starting point and individual/group budget modes. The user accepted personal
trips without a group and clarified that the starting place is the first
actual stop: users arrange to be there at the requested start time. Group
budgets and cap setup follow [the groups contract](groups.md).
Group-trip creation is restricted to that group's owner.
Individual-trip creation remains available to the signed-in individual.

The published [data README](../../data/README.md), places, menus and motorbike
matrix were inspected. The matrix contains the 150 catalog places, not
travel from arbitrary homes/hotels. Numeric place IDs resolve through the
preserved source-ID map; published files remain unchanged.

The earlier task split described trips as group-owned. The user's accepted
personal-trip exception is explicit here and in the database design. The
existing [Save contract](save-plan.md) still assumes group-owned trips;
section 8 defines the separate integration work needed before personal
plans can be saved through a documented endpoint.

## 1. Conventions

- Every endpoint requires `Authorization: Bearer <token>`. The backend
  resolves the caller, ownership, membership and planning context; model
  arguments and client-supplied caller IDs never determine them.
- IDs are positive integers in `1..2147483647`. Path/query IDs use canonical
  unsigned decimal digits without leading zeros. A resource path ID outside
  this syntax/range returns the same `404` as a missing resource.
- Money is nonnegative integer VND up to `9007199254740991`, with exact DB
  conversion and JSON safe-integer checks. Zero is valid; strings, null,
  fractions, negative or unsafe numbers are invalid amounts.
- JSON fields use camelCase. Clients ignore unknown response fields;
  servers ignore unknown request/query fields except the explicitly
  recognized create-only and conditional fields defined below.
- POST/PATCH require a JSON object. Clients send
  `Content-Type: application/json`; success responses use `application/json`.
  GET has no defined body. Errors use `sendProblem` and
  `application/problem+json`.
- Dates/hours are local to `Asia/Ho_Chi_Minh`. Response instants are UTC
  ISO 8601 strings with milliseconds, consistent with Save Plan. The host's
  timezone must not influence conversion.
- Creating/updating a trip stores a request only. It never calls the model,
  builds a schedule or shares a draft. The user starts AI planning separately.
- These endpoints do not require or consume `Idempotency-Key`. Each
  successful POST creates a trip; PATCH has the state/no-op behavior below.
  Save's idempotency rules and existing fixtures remain unchanged.

## 2. Request and resource schemas

### 2.1 Budget and scope

Budget is one of:

```json
{ "mode": "individual", "amountVnd": 500000 }
```

```json
{ "mode": "group" }
```

An individual trip belongs only to its creator: `groupId` is null and its
single participant is the owner. Its amount limits the complete schedule,
not each day. Group memberships, pending group caps and group totals do not
affect a personal trip.

A group trip has a non-null group ID and includes that group's current
members. Its budget object carries no amount. An `amountVnd` in group mode
is a recognized but forbidden conditional field and returns validation at
`/budget/amountVnd`. Read the current total and caps from the group; never
copy an independently editable group amount onto the trip or infer it by
adding caps. Client participant lists cannot choose a different membership.

Both modes use `compute_cost` for spending. This contract defines request
inputs, not the scorer's detailed item-allocation formula.

### 2.2 TripDayInput

| Field          | Rule                                                                                |
| -------------- | ----------------------------------------------------------------------------------- |
| `date`         | Required real Gregorian date, exactly `YYYY-MM-DD`, year 0001-9999.                 |
| `startTime`    | Required zero-padded `HH:MM`, `00:00` through `23:59`.                              |
| `endTime`      | Required zero-padded `HH:MM`, `00:00` through `23:59`, or exactly `24:00`.          |
| `startPlaceId` | Required positive numeric ID of the first stop in the pinned ready dataset version. |

`days` is a nonempty array of these objects. Dates must be unique and in
strictly increasing order; do not silently sort, deduplicate or fill gaps.
Nonconsecutive activity dates are allowed. Derive each activity window as
follows:

- A later end time ends on `date`; an earlier end time ends the next day.
- Equal start/end is invalid. Express a full day as `00:00` to `24:00`.
- `24:00` is next-day midnight and is accepted only as an end time.
- Convert the complete local window to UTC. Resulting UTC years must also
  be representable as four-digit years 0001-9999; reject boundary overflow.
- Activity windows may touch but cannot overlap. Compare actual converted
  instants, including overnight spillover, not just the `date` labels.
- No past/future-date restriction or seven-day trip-length restriction is
  introduced here. Forecast coverage is a separate validator policy.

Every first place must exist in the pinned version and be open at that exact
start instant according to its machine-readable weekly hours, including
previous-day spillover and Sunday/Monday wrap. Opening intervals are
half-open: arrival at the closing instant is not open. A bad reference or
closed start returns `400 validation` at `/days/{i}/startPlaceId` or
`/days/{i}/startTime`, respectively. Do not infer exceptions from notes.

Trip creation verifies opening at the start, not feasibility of the full
schedule or a prescribed visit duration. Menu spending, complete stop hours,
travel between stops and weather remain validator checks. The first place
does not have to remain open for the whole activity window.

### 2.3 TripSummary and TripDetail

All TripSummary fields are required; only `groupId` is nullable:

| Field                    | Meaning                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`, `ownerId`          | Numeric trip ID and immutable creator ID.                                                                                                              |
| `groupId`                | Numeric group ID in group mode, null in individual mode.                                                                                               |
| `datasetVersionId`       | Pinned ready release; cannot be changed by PATCH.                                                                                                      |
| `budget`                 | The mode-specific object above; personal amount is stored, group amount is not.                                                                        |
| `timeZone`               | Exactly `Asia/Ho_Chi_Minh`.                                                                                                                            |
| `startsOn`, `endsOn`     | First and last `days[].date`, respectively; the last window may end the next day.                                                                      |
| `dayCount`               | Number of supplied activity dates, not the calendar span between them.                                                                                 |
| `revision`               | Positive integer request revision, initially 1.                                                                                                        |
| `planningReady`          | True for an individual trip; for group mode, true exactly when all current member caps are set. This is readiness, not a guarantee of a feasible plan. |
| `pendingCapUserIds`      | Empty for individual mode; sorted pending-cap user IDs from the current group for group mode.                                                          |
| `createdAt`, `updatedAt` | Creation and last actual request-change instants.                                                                                                      |

TripDetail adds `days`, in input order. Each returned day contains its four
TripDayInput fields plus server-derived `startsAt` and `endsAt` UTC instants.
Input timestamps, time zones or derived summary fields cannot override
these calculations.

Return request metadata only. Do not embed proposal IDs, draft IDs, stops,
run progress, scores, costs or even another user's draft-existence flags.
Planning resources have their own owner-scoped contracts.

## 3. First-stop semantics

For each activity day, `startPlaceId` is the first real visit, not a waypoint
before the first visit. Its stop's `startsAt` equals that day's converted
`startsAt` exactly. For example, 10:00 at source `p001` means visiting that
place at 10:00; the API still uses its mapped numeric place ID.

- Users arrange travel to that first place themselves. No home/hotel leg,
  invented travel time, distance-based guess or transport charge is added.
- The matrix checks consecutive scheduled stops within an activity day.
  Separately anchored days do not require an inferred trip between their
  previous final stop and next first stop; users arrange the next arrival.
- The first stop still obeys normal menu/cost, full-visit opening-hour,
  budget and applicable rain validation. Selecting it is not an exemption.
- The planner must keep every day's fixed first stop and exact start time.
  The proposal UI must show that constraint and prevent removing it through
  pin/remove controls. To change it, the trip owner edits the request.
- Known first stops do not bypass confirmation 1. No schedule is built
  before that user confirmation. B's proposal/schema contract must define
  the representation while preserving the required 8-12 candidate flow.
- Manual edits cannot remove/move a fixed first stop or replace it with
  another place. Future Save integration must enforce the same constraint.

These activity windows describe the requested schedule. They do not use
search's overlap semantics: a scheduled stop must fit its allowed window
and full opening interval even though discovery can match partial overlap.

## 4. Permissions and readiness

| Operation      | Personal trip                               | Group trip                                                                       |
| -------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| Create         | Any signed-in user, with a personal amount. | Group owner only, after all member caps are set.                                 |
| Read/list      | Owner only; group roles confer no access.   | Group members whose own cap setup is complete; others get the errors below.      |
| Edit           | Owner only.                                 | Trip creator only, still a member, after all group caps are set.                 |
| Start AI later | Owner only.                                 | Any eligible member can initiate their own private proposal/draft for this trip. |

For a group operation, authenticate and check group visibility first. For
creation, require the group owner next, or `403 forbidden`. If the
authorized caller has no cap, use `409 cap-required`. For creation, PATCH and later
planning, if another member still has null cap, use `409 group-not-ready`.
Reading existing request metadata requires the caller's cap but not all
other caps, allowing an eligible member to see that readiness is now false.

A group may gain a new member after trip creation. Its cap gates and
current budget/membership are re-evaluated at planning/Save integration;
creation-time readiness does not grant a permanent bypass. Personal trips
remain usable even if their owner has a pending cap in an unrelated group.

The trip owner and AI-run owner may differ on a shared group trip. Each
proposal/draft belongs to the user who starts that run. Proposals remain
owner-only, and drafts are hidden from all others. Only a successful explicit
Save makes a group plan visible to the group. Personal plans remain
owner-only even when saved. Request visibility does not grant draft access.

## 5. Errors and check order

Every error is a problem with `type`, `title`, `status` and `detail`, using
prefix `https://travel-planner.example/problems/`:

| Slug              | Status | Title                 | Meaning                                                                                                 |
| ----------------- | ------ | --------------------- | ------------------------------------------------------------------------------------------------------- |
| `unauthenticated` | 401    | Not signed in         | Missing/malformed/unknown/expired token; include `WWW-Authenticate: Bearer`.                            |
| `not-found`       | 404    | Not found             | Missing/hidden/invalid path resource, or unavailable explicitly requested dataset version.              |
| `forbidden`       | 403    | Not allowed           | Visible group but nonowner attempts group-trip creation, or visible trip but noncreator attempts PATCH. |
| `cap-required`    | 409    | Spending cap required | Caller's cap for this group has not been set.                                                           |
| `group-not-ready` | 409    | Group not ready       | Another member cap is null for a group create/edit/planning action.                                     |
| `invalid-json`    | 400    | Malformed JSON        | POST/PATCH body is not parseable JSON.                                                                  |
| `validation`      | 400    | Invalid request       | Body/query schema, activity windows or first-place rules fail.                                          |
| `internal`        | 500    | Internal error        | Unexpected failure, including no active ready release when no version was supplied.                     |

Missing, hidden and malformed trip path IDs use identical detail
`No such trip`; personal-trip ownership must not be disclosed. Missing,
hidden and malformed group IDs use `No such group`. Unavailable explicit
dataset versions use `No such dataset version`. Unexpected errors use fixed
detail `Something went wrong on our side`; never expose database details.

Only validation has `errors: [{ pointer, detail }]`, with all applicable
errors at that stage. Body pointers identify their field, or `""` for a
non-object or empty recognized PATCH. List-query pointers use
`/query/page` and `/query/pageSize` as in places/groups. Cross-window overlap
is reported at the later day's `/days/{i}/startTime`; duplicate/out-of-order
dates at `/days/{i}/date`. Do derived comparisons only after component
values are valid, without cascading errors from an invalid value.

POST order:

1. Authenticate.
2. Parse JSON, require an object and validate all input structure, scalar
   types, date/time formats, windows and conditional budget/group fields.
3. For group mode, resolve membership or return `404`, then require the
   group's owner or return `403`. Next enforce own-cap and all-member
   readiness, in that order. Personal mode skips group lookup and group-role
   checks.
4. Resolve the requested/active ready dataset. A valid but unavailable
   explicit ID returns `404`, while missing active configuration is `500`.
5. Validate all first-place references and opening-at-start conditions.
6. Recheck the group/release context inside the transaction and insert.

Detail/PATCH order: authenticate, resolve visible trip or `404`, require
creator for PATCH or `403`, apply applicable cap gates, then parse/validate
PATCH fields and first places, and apply atomically. A visible noncreator
PATCH gets `403` before inspecting its body or the caller's pending cap.

For personal listing, authenticate then validate pagination. For group
listing, authenticate, authorize group membership (`404` if absent), enforce
the caller's cap, then validate pagination. An empty visible list is `200`.

## 6. Endpoints

### 6.1 POST /v1/trips

Required body fields are `budget` and `days`. `groupId` must be a positive
ID in group mode; in individual mode it may be omitted or null, but a
non-null value is invalid at `/groupId`. Optional `datasetVersionId` selects
a ready release; omission pins the active ready one at creation.

Ignore supplied owner/participant/revision/derived fields. Validate against
sections 1-5 and return `201` with TripDetail and
`Location: /v1/trips/{id}`. Initial revision is 1 and creation/update times
are equal. There is no model call and no proposal or plan side effect.
For group mode the immutable trip creator is therefore the group's current
owner. A body field claiming ownership cannot authorize creation.

### 6.2 GET /v1/trips

List the caller's personal trips only. Group trips use the group endpoint
below. Recognized queries are `page` (default 1, positive up to 2147483647)
and `pageSize` (default 20, 1-50). Use canonical decimal syntax; repeated or
empty recognized values fail. Ignore unknown queries, including owner/group
selectors, rather than expanding visibility.

Return `200` with `{ items: TripSummary[], page, pageSize, total }`, sorted
by numeric trip ID ascending. Count before pagination. Empty matches or a
page beyond the end has `items: []`.

### 6.3 `GET /v1/groups/{groupId}/trips`

List group-mode trips bound to this visible group. Require caller membership
and their own non-null cap, even if they own a trip; use group errors as
specified. Other pending caps do not prevent listing existing requests.

Use the same pagination syntax, ordering and response envelope as personal
listing. No personal trips appear here, including a personal trip owned by
a member of this group. No additional query filters are recognized.

### 6.4 GET /v1/trips/{tripId}

Return `200` with TripDetail if the caller can read it. No queries are
recognized. Personal trips are owner-only. For a group trip, require current
membership and the caller's cap, and report live readiness from that group.
A trip pinned to an older ready dataset remains readable when the active
release changes. Return no private planning-resource metadata.

### 6.5 PATCH /v1/trips/{tripId}

Creator only. Editable body fields are `days` and `budget`; at least one is
required. `days` replaces the complete array, not selected array entries.
The supplied budget must be a complete object of the trip's existing mode;
only an individual's amount is editable. A group-mode `{ "mode": "group" }`
is an allowed no-op, never a means to update the group total.

`groupId` and `datasetVersionId` are create-only recognized fields: including
either in PATCH is validation at its own pointer, even with the old value.
Changing budget mode fails at `/budget/mode`. Create a separate trip to
change privacy scope or dataset; PATCH cannot turn private data into group
data. Other unknown fields are ignored and grant no rights.

Validate the complete resulting request with the pinned release and current
group gates, retaining omitted fields. Return `200` with TripDetail. Increase
revision once and update `updatedAt` only if the request actually changes;
a no-op preserves both. Serialize writes and apply supplied fields to the
latest stored request rather than overwriting omitted fields from a stale
client copy. No proposal, draft, saved plan or model run is created/rewritten.

## 7. Request revisions and planning lifecycle

Creating a trip and pressing "Plan with AI" are separate actions. Future
proposal/build APIs read this persisted request and derive trusted context:
`{ userId, groupId, tripId }`, with `groupId: null` for personal mode. Do not
create a fake singleton group or use another selected group to fill that null.

Each proposal/draft records its source trip revision. After an actual PATCH,
the old resource remains private and historical, but cannot be confirmed,
built or newly saved as if it used the current request. The user must start
a new proposal/confirmation flow for the changed request. Compare revisions
on the backend, not a UI flag; B must specify the corresponding stale-context
response and checks in the planning contract before implementation.

A previously saved revision retains its request/cost snapshot and audience;
editing the trip never changes that saved result or republishes it. A new
successful save uses a current request context. Group cap/total/membership
changes do not themselves increment trip revision, but their readiness and
cost conditions still require fresh checks. A stale participant snapshot
must not omit a newly joined member from group planning.

Run limits and both confirmations remain mandatory. This contract does not
permit building because the first place is already known, auto-sharing a
draft on a warning, or using model-supplied totals or identity.

## 8. Save and eval compatibility

The frozen PA#2 Save contract describes every trip as belonging to a group
and sharing a saved plan with that group. These new trip endpoints extend
the domain with personal scope; they do not silently change that existing
Save endpoint or its fixtures. Before enabling personal-plan Save, B must
document an appropriate personal-plan flow or versioned extension, with
owner-only saved visibility, and resolve the existing contract's scope
explicitly. No tightening or new status may be slipped into `/v1` Save.

Likewise, personal privacy, fixed-first-stop checks, revision freshness and
group readiness must be specified in the proposal/plan/validator contracts
before their implementation. User-edited schedules must enforce them in
the backend as well as the agent. This document defines integration
requirements, not an implemented Save extension.

The travel-eval format guide/scorer/requests are not present yet. The request
shape here is the agreed web API, not a claim about the lecturer's exact
wire format. Web and CLI must call the same normalized domain services;
the CLI adapter maps published request fields/source IDs and supplies its
trusted run context from the passed files. It must not require a production
DB or rewrite published requests/scorer to fit this API. Reconcile formats
and any starting-stop representation once the guide is available.

## 9. Examples and acceptance cases

The examples assume numeric place ID 1001 maps to source `p001` in ready
dataset version 1. This is an illustrative mapping, not a production ID
formula; tests resolve actual IDs through the places API/source IDs.

Personal request, independent of every group:

```http
POST /v1/trips
Authorization: Bearer user-3
Content-Type: application/json

{
  "budget": { "mode": "individual", "amountVnd": 500000 },
  "datasetVersionId": 1,
  "days": [
    {
      "date": "2026-12-12",
      "startTime": "10:00",
      "endTime": "18:00",
      "startPlaceId": 1001
    }
  ]
}
```

With a fixed clock and illustrative new trip ID 102:

```http
HTTP/1.1 201 Created
Content-Type: application/json
Location: /v1/trips/102

{
  "id": 102,
  "ownerId": 3,
  "groupId": null,
  "datasetVersionId": 1,
  "budget": { "mode": "individual", "amountVnd": 500000 },
  "timeZone": "Asia/Ho_Chi_Minh",
  "startsOn": "2026-12-12",
  "endsOn": "2026-12-12",
  "dayCount": 1,
  "revision": 1,
  "planningReady": true,
  "pendingCapUserIds": [],
  "createdAt": "2026-12-09T03:00:00.000Z",
  "updatedAt": "2026-12-09T03:00:00.000Z",
  "days": [
    {
      "date": "2026-12-12",
      "startTime": "10:00",
      "endTime": "18:00",
      "startPlaceId": 1001,
      "startsAt": "2026-12-12T03:00:00.000Z",
      "endsAt": "2026-12-12T11:00:00.000Z"
    }
  ]
}
```

Group request, after every group-1 cap is set:

```http
POST /v1/trips
Authorization: Bearer user-1
Content-Type: application/json

{
  "groupId": 1,
  "budget": { "mode": "group" },
  "days": [
    {
      "date": "2026-12-12",
      "startTime": "10:00",
      "endTime": "18:00",
      "startPlaceId": 1001
    },
    {
      "date": "2026-12-13",
      "startTime": "09:00",
      "endTime": "16:00",
      "startPlaceId": 1001
    }
  ]
}
```

The new group trip belongs to creator 1, who is group 1's owner. Users
1/2 may read it, but user 2 cannot create another group trip or PATCH this
one. A valid group creation request from user 2 returns `403 forbidden`,
even if their cap is still null; the role check precedes cap gates. User 3,
not in group 1, gets the same 404 as for a missing trip/group. User 3's
personal trip is hidden from users 1/2 regardless of their group roles.

| Input/case                                               | Required outcome                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 10:00 at `p001`                                          | First visit starts there at 10:00; UTC is 03:00 that date.                           |
| `p002`, Monday 10:00                                     | 400 validation at the startTime pointer: Monday is closed, with no Sunday spillover. |
| An overnight-open place, Saturday 22:00 to 01:00         | Window ends Sunday 01:00; opening at 22:00 is still required.                        |
| Any place, start/end both 10:00                          | 400 validation at endTime.                                                           |
| First day ends next morning 01:00, next day starts 00:30 | 400 validation at the second day's startTime.                                        |
| First day ends next morning 01:00, next day starts 01:00 | Windows may touch; both first-place checks still apply.                              |
| Individual mode with non-null groupId                    | 400 validation at groupId.                                                           |
| Group mode with amountVnd                                | 400 validation at budget/amountVnd; no independent trip group budget.                |
| Group owner creating with their own cap null             | 409 cap-required.                                                                    |
| Group owner cap set but another member cap null          | 409 group-not-ready for creation/PATCH; existing request reads still work.           |

## 10. Offline fixtures and contract-test requirements

When implemented, default `createApp()` uses fresh in-memory stores, the
existing seeded auth and the ready published catalog from the places
contract. The optional `createApp({ now: () => fixedDate })` clock seam
governs creation/update timestamps. No model, live forecast or DB is needed.

Keep all existing Save fixture users, membership, trip 1, plans and prices
unchanged. Trip 1 remains its legacy group-owned fixture, outside these new
request endpoints; it is not forced to invent catalog anchors or dates.
New GET trips lists do not count that legacy request-less fixture.

For these endpoints add group trip 100, owned by user 1 in group 1, and
personal trip 101, owned by user 3 with no group and amount 500,000 VND.
Both pin ready catalog version 1 and have one day, `2026-12-12`, 10:00-18:00,
at the numeric mapping of source `p001`. Both start at revision 1 with
creation/update time `2026-12-09T03:00:00.000Z`. Group 1 and its cap values
are exactly the groups contract fixture. No proposal/draft is created for
these new trips. Trip/version 2147483647 is absent. Newly allocated IDs are
read from responses, not guessed.

Root personal listing initially returns trip 101 only to user 3 and no
items to users 1/2. Group-1 listing returns trip 100 to users 1/2 and 404 to
user 3. Tests resolve numeric first-place IDs through HTTP source IDs rather
than the example's illustrative 1001 mapping.

New tests derive expectations from this contract and published data, call
only `createApp()`/`app.inject`, and check problem type and Content-Type
as well as status. Cover at least:

- Authentication before malformed paths/body inspection; personal trips
  hidden from other users, including group owners; outsider group trips
  indistinguishable from missing IDs.
- Separate personal/group listing scopes, pagination/order/empty results,
  and no private planning metadata in shared request responses.
- Group create/edit gates for caller cap and all-member readiness; personal
  operations unaffected by unrelated group cap setup.
- Only the group owner creates a group trip, including refusal of an
  ordinary member with otherwise valid body/caps. Check the role before cap
  gates. Only the trip creator can PATCH; ordinary members can still initiate
  their own later AI run when eligible, as specified by planning contracts.
- Conditional group ID/budget fields, zero/invalid amounts, caller spoofing,
  immutable scope/release/mode and unknown-field handling.
- Real dates, leap days, valid hours, equal/overnight/full-day windows,
  duplicate/out-of-order dates, gaps and cross-day overlap, with correct
  local-to-UTC conversion independent of host timezone.
- Every first-place reference belongs to the pinned release; exact opening
  at start, closing-boundary rejection and previous-day/week spillover.
- Pinned historical release remains readable after active release changes;
  unavailable explicit versions and unknown anchors use their defined errors.
- PATCH replaces days atomically, preserves omitted fields, increments once
  per real change and preserves revision/update time on no-op.
- The POST/PATCH trip paths have no model/proposal/plan side effects and
  changing requests does not modify any existing saved plan.
- Fresh app instances are independent; all existing Save/places/groups
  fixtures and tests remain unchanged.

First-stop preservation after AI/manual edits, stale proposal handling,
personal saved-plan privacy, all-member scoring and budget validation at
Save additionally need planning/validator tests under their own contracts.
Do not claim those tests or capabilities exist merely because trip CRUD
has been specified.
