# Trips API contract version 1

PA#3 draft revised 10 December 2026, before implementation.

**Reason for revision:** the published [eval contract](eval.md) defines a
starting point as a departure, optional member caps and activity windows
within one date. It supersedes this draft's 9 December fixed-first-visit,
opening-at-departure, overnight-window and mandatory-cap rules. Those trip
endpoints have not been implemented; this is an explicit revision of their
specification, not a change to the frozen PA#2 Save API or its tests.

The [data README](../../data/README.md), actual places, menus, directed
matrix, dev requests/weather and checker were inspected. In particular,
`d09` departs `p099` at 13:00 although it opens at 14:00. Original string place/menu IDs are now used directly in HTTP and tools/CLI.
User/group/trip/plan/dataset IDs remain numeric; no catalog ID map is needed.
This supersedes the earlier numeric-catalog decision, before implementation.

## 1. Conventions

- Every endpoint authenticates `Authorization: Bearer <token>`. Caller,
  ownership and group membership come from verified server context.
- Trip/group/user/dataset IDs are positive integers in `1..2147483647`;
  their path/query spellings are canonical unsigned decimal without leading
  zeros. Bad resource paths return the same 404 as missing/hidden resources.
  Catalog references, including startPlaceId, are exact original strings
  scoped to the pinned release; numbers are not accepted for these fields.
- Money is nonnegative safe integer VND through `9007199254740991`; zero is
  valid. Never accept client/model prices or computed totals as authority.
- JSON uses camelCase. Ignore unknown body/query fields except explicitly
  recognized create-only/conditional fields. POST/PATCH require an object
  and `Content-Type: application/json`; success responses use JSON.
- Dates/hours are local to `Asia/Ho_Chi_Minh`. Derived response instants are
  UTC ISO 8601 with milliseconds, independent of the host timezone.
- Trip CRUD stores request metadata only: no model call, proposal, draft or
  sharing. It has no `Idempotency-Key` requirement. Existing Save behavior
  is specified separately in [v1](save-plan.md) and [v2](save-plan-v2.md).
- Errors use `sendProblem` and `application/problem+json`.

## 2. Request and resource schemas

### 2.1 Budget and scope

```json
{ "mode": "individual", "amountVnd": 500000 }
```

```json
{ "mode": "group" }
```

Individual scope has `groupId: null`, exactly the creator as participant and
no dependence on the user's groups. Its amount covers the complete schedule,
all dates together; saved personal plans stay owner-only.

Group scope requires a group ID and uses that group's current members,
`totalBudgetVnd` and optional caps. Do not store a separately editable group
budget on the trip or derive it by summing caps. `amountVnd` in group mode
is forbidden, with a validation error at `/budget/amountVnd`. A client
participant list cannot override current membership. Missing/null caps do
not block creating, reading, editing or planning a trip. Spending follows
[eval.md section 4](eval.md#4-cost-computation), including the lowest cap.

### 2.2 TripDayInput

| Field          | Rule                                                                             |
| -------------- | -------------------------------------------------------------------------------- |
| `date`         | Real Gregorian date, exactly `YYYY-MM-DD`, year 0001-9999.                       |
| `startTime`    | Zero-padded `HH:MM`, `00:00` through `23:59`.                                    |
| `endTime`      | Same format through `23:59`, or exactly `24:00`; strictly later than start.      |
| `startPlaceId` | Exact original place ID string (for example `p099`) in the pinned ready catalog. |

All four fields are required. `days` is nonempty, unique by date and strictly
increasing; validate rather than silently sort HTTP input. Nonconsecutive
dates are allowed. Every window stays on that date, with `24:00` representing
next midnight. Equal/reversed times are invalid at `/days/{i}/endTime`.
Express overnight activities as separate requested dates/windows, never an
implicit next-day end. Convert to UTC and reject four-digit-year overflow.

The departure must exist in the pinned release, but need not be open at
`startTime`, selected as a candidate visit, pinned or visited at all. An
unknown place fails at `/days/{i}/startPlaceId`. Do not check its opening
hours, charge admission or invent travel from a home/hotel at creation.

Creation does not establish full-schedule feasibility. Every actual stop
must subsequently pass the shared validator. CRUD may store past requests;
starting a new run or newly saving requires dates on/after the applicable
server-derived `asOf` as specified in [eval.md](eval.md#2-cli-interface-and-request-jsonl).
No seven-day trip-length limit is introduced: forecast and trip length differ.

### 2.3 TripSummary and TripDetail

All fields are required; only `groupId` is nullable:

| Field                    | Meaning                                                     |
| ------------------------ | ----------------------------------------------------------- |
| `id`, `ownerId`          | Numeric trip ID and immutable creator.                      |
| `groupId`                | Group in group mode, null in individual mode.               |
| `datasetVersionId`       | Pinned ready catalog; immutable.                            |
| `budget`                 | Mode-specific object above; never a duplicate group amount. |
| `timeZone`               | Exactly `Asia/Ho_Chi_Minh`.                                 |
| `startsOn`, `endsOn`     | First/last supplied local date.                             |
| `dayCount`               | Supplied date count, not calendar span.                     |
| `revision`               | Positive request revision, initially 1.                     |
| `createdAt`, `updatedAt` | Creation and last actual request-change instants.           |

TripDetail adds `days` in input order. Each day has its four input fields
plus read-only `startsAt`/`endsAt` UTC instants. They describe the activity
window, not a mandatory first stop. Supplied derived fields cannot override
server calculations. No cap-readiness flags or pending-cap IDs are needed.

Do not expose proposal/draft IDs, progress, scores, costs or draft-existence
flags through shared trip metadata. Planning resources are owner-scoped.

## 3. Departure and schedule semantics

At each day's `startTime`, the party is at `startPlaceId`. The planner may
visit another place first, with enough directed matrix time to reach it.
It may visit the departure itself, but that is a normal stop with its own
hours, chosen items and cost. Merely standing at the departure incurs none.

Validate travel from departure/time to the first stop, then between all
consecutive stops. Each day resets to its own departure; no inferred trip
from the previous day's last stop or return-to-origin requirement. Use
`place_ids` to resolve matrix direction by exact ID, never source digits
or an assumed catalog array order.
Every requested date needs at least one stop inside its window.

No stop is automatically pinned by the request. Users may pin/remove
proposed places, including the departure if offered as a candidate. A
removal prevents visiting it; it does not erase the departure coordinate
used for travel. Updating a departure/time requires editing the trip and
advances its revision. Neither a known departure nor a free entry bypasses
confirmation, item selection or validation. Actual visits must fit their
whole opening period; catalog discovery overlap is a different operation.

## 4. Permissions

| Operation | Personal                                  | Group                                                          |
| --------- | ----------------------------------------- | -------------------------------------------------------------- |
| Create    | Any signed-in user with their own amount. | Group owner only, currently a member.                          |
| Read/list | Creator only.                             | Any current group member.                                      |
| Edit      | Creator only.                             | Trip creator only, still a member.                             |
| Start AI  | Creator only.                             | Any current member, with their own private run/proposal/draft. |

Authorize membership/role without a cap gate. Null caps are valid, not
unfinished onboarding. Owner and AI-run owner may differ on a group trip.
Proposals/drafts remain private to the run's creator; only that creator's
explicit successful Save shares a group plan. Personal plans stay private
when saved. Shared request visibility never grants draft visibility.

## 5. Errors and check order

All types use `https://travel-planner.example/problems/` plus a slug:

| Slug              | Status | Title           | Meaning                                                                           |
| ----------------- | ------ | --------------- | --------------------------------------------------------------------------------- |
| `unauthenticated` | 401    | Not signed in   | Missing/malformed/invalid/expired token; `WWW-Authenticate: Bearer`.              |
| `not-found`       | 404    | Not found       | Missing/hidden/bad path resource, or unavailable explicit dataset version.        |
| `forbidden`       | 403    | Not allowed     | Visible group nonowner creating a group trip, or visible trip noncreator editing. |
| `invalid-json`    | 400    | Malformed JSON  | Body cannot be parsed as JSON.                                                    |
| `validation`      | 400    | Invalid request | Invalid body/query, conditional fields, date/window or departure reference.       |
| `internal`        | 500    | Internal error  | Unexpected failure, including no active ready catalog when omitted.               |

Missing/hidden/malformed trip IDs have identical detail `No such trip`;
group IDs use `No such group`, unavailable explicit datasets use
`No such dataset version`. Internal detail is `Something went wrong on our
side`. Never return `cap-required`/`group-not-ready` for missing caps.
Validation includes all applicable `{pointer, detail}` entries. Use body
pointers, `""` for a non-object/empty recognized PATCH and `/query/...` for
list parameters; duplicate/out-of-order dates point to `/days/{i}/date`.

POST order: authenticate; parse/validate structural body and conditional
fields; resolve group membership (404) and owner role (403) in group mode;
resolve explicit/active ready catalog; validate departure references;
recheck group/release in a transaction and insert.

Detail/PATCH: authenticate, resolve visible trip (404), require creator for
PATCH (403), then parse/validate the edit and apply atomically. A visible
noncreator gets 403 before malformed body inspection. Personal list checks
auth then pagination; group list checks auth/membership then pagination.

## 6. Endpoints

### POST /v1/trips

Required `budget`, `days`; group mode requires positive `groupId`, personal
mode permits omission/null only. Optional `datasetVersionId` selects a ready
release; omission pins the active ready release. Ignore supplied owner,
participant, revision and derived fields. Return 201 TripDetail and
`Location: /v1/trips/{id}`. Initial revision 1 and equal creation/update times.
Only the group owner may create a group trip; personal creation is independent.

### GET /v1/trips

List only caller-owned personal trips. Query `page` defaults to 1 (positive
integer through 2147483647); `pageSize` defaults to 20 (1-50). Require canonical
numeric syntax; repeated/empty recognized values fail. Ignore unknown queries.
Return 200 `{items: TripSummary[], page, pageSize, total}`, by ascending ID.
Empty/out-of-range pages have `items: []`.

### GET /v1/groups/{groupId}/trips

Current group members only; same pagination/envelope/order. No personal
trips appear, even those owned by members. Missing caps never block listing.

### GET /v1/trips/{tripId}

Return 200 TripDetail to its authorized reader. No recognized query fields.
An older pinned ready catalog remains readable after active-release changes.

### PATCH /v1/trips/{tripId}

Creator only. At least one of `days` (whole replacement) or `budget` (complete
object of the existing mode). Only an individual's amount is editable;
`{mode:"group"}` is an allowed budget no-op, not a group-total update.
`groupId` and `datasetVersionId` are recognized create-only fields: reject
at their pointers even if unchanged. Changing mode fails at `/budget/mode`.

Validate the resulting request with the pinned catalog and current membership,
retaining omitted fields. Return 200 TripDetail. An actual normalized change
increments revision once and updates `updatedAt`; a no-op preserves both.
Serialize edits against latest state; never overwrite omitted fields from a
stale copy. No model, proposal or plan side effects.

### Application identity and eval correlation

Trip id, groupId and ownerId remain numeric. Member aliases are not trip
participants submitted by a client, nor replacements for numeric IDs in
these routes. Derive participants from the authenticated personal owner or
current group membership, then create the immutable per-run map specified
in [eval.md](eval.md#application-ids-and-member-aliases). Personal mode maps
me to the numeric owner; group aliases follow sorted user IDs, independently
of who starts the run. Trip metadata never exposes the map or a global m1.

Eval request.id/requestId is a separate string correlation key, not this
trip's numeric id or a persisted plan ID. CLI requests require neither a
production trip nor real account IDs, and must preserve their incoming IDs
and member aliases exactly. Any export correlation stays server-side.

## 7. Revisions, Save and eval integration

Each run/proposal/draft records numeric application context, trip revision,
dataset and the immutable alias-to-user mapping; all phases reuse it.
An actual trip edit makes old resources historical, not valid inputs for new
confirmation/build/Save. The user starts a new flow. Group membership changes
likewise require fresh participant mapping; group cap/total changes require
fresh spending checks, not automatic rewriting of a saved plan.

[Save v2](save-plan-v2.md) specifies stale-context and fresh-budget checks,
personal privacy, allocation and explicit Save. The frozen PA#2 `/v1` Save
continues under its own contract/tests. No new trip or eval request is routed
through its legacy quantity-only schema.

CLI requests expand common `dates/hours/startingPoint` into domain days and
preserve supplied `asOf`, aliases, optional caps and source IDs. They do not
need a production trip, invitation, token or DB. Both adapters call the same
agent/cost/validator services. The web uses the same original catalog IDs
and its own per-day fields; it need
not duplicate the exact external wire format to preserve all its semantics.

## 8. Examples and offline acceptance

Examples use the original place ID `p099` in ready release 1. No alternate
numeric place ID, lookup map or sourceId alias is involved.

```json
{
  "budget": { "mode": "individual", "amountVnd": 350000 },
  "datasetVersionId": 1,
  "days": [
    {
      "date": "2026-12-17",
      "startTime": "13:00",
      "endTime": "22:00",
      "startPlaceId": "p099"
    }
  ]
}
```

This creation succeeds although `p099` opens at 14:00. The party can leave
at 13:00, wait, or visit another reachable open place. It cannot schedule a
visit to `p099` at 13:00. The requested window's UTC bounds are 06:00Z-15:00Z.

| Case                                                    | Required outcome                                            |
| ------------------------------------------------------- | ----------------------------------------------------------- |
| Closed departure, existing in pinned release            | Creation succeeds; no automatic visit or fee.               |
| Unknown departure                                       | 400 validation at startPlaceId.                             |
| 22:00-01:00 or equal start/end                          | 400 validation at endTime; use separate requested dates.    |
| 00:00-24:00                                             | Valid full-day window.                                      |
| Group owner, one/all caps null                          | Creation/edit allowed; use only defined caps in validation. |
| Group member other than owner creating                  | 403; no cap-dependent result.                               |
| Personal trip, owner has unrelated group with null caps | Allowed and private.                                        |
| Supplied individual groupId or group amountVnd          | 400 at the conditional field.                               |

When implemented, `createApp()` uses independent in-memory stores, seeded
auth and the ready catalog specified by Places; no network/model/DB. Preserve
all PA#2 Save fixture users/trip 1/plans/prices. That legacy request-less trip
is not listed by the new request endpoints. Add group trip 100 (creator 1,
group 1) and personal trip 101 (creator 3, amount 500000), each one day
2026-12-12, 10:00-18:00 departing `p001`, ready release 1, revision 1,
created/updated `2026-12-09T03:00:00.000Z`. Trip/version 2147483647 is absent.
Read newly allocated trip IDs from responses. Catalog IDs are already the
original strings; reject numeric startPlaceId and preserve leading zeroes.

Contract tests derive from this document, use only `createApp()`/`app.inject`
and check status, problem type and Content-Type. Cover permissions/hidden
resources, conditional fields, valid zero/invalid money, pagination/scopes,
original string catalog IDs and release isolation, closed departure,
all-null/partial caps, numeric context versus run-local aliases, same-date
windows/leap dates/24:00, independent timezone conversion, immutable fields,
PATCH no-ops/revisions, old ready releases, no planning side effects and
independent instances. Planning tests additionally prove departure travel,
no implicit pins, both human gates, stale context, current budgets, personal
Save privacy and unchanged legacy behavior under the corresponding contracts.
