# Save plan API contract version 2

PA#3 specification, 10 December 2026. Not implemented by this document.

**Reason:** [shared eval rules](eval.md) require per-recipient item quantities,
optional/minimum caps, departure travel, complete validation and personal
plans. The implemented [Save v1](save-plan.md) has group-only scope and a
quantity-only schema; its version policy disallows changing those meanings
or tightening its accepted inputs in place. New PA#3 plans use `/v2`; legacy
`/v1` remains frozen with its existing fixtures/tests. Groups/trips/catalog
retain their separately specified `/v1` routes. PA#3 catalog IDs are the
original strings throughout HTTP, tools, files and persistence; other
application resource IDs remain numeric. This explicitly supersedes the
previous numeric-catalog draft before v2 implementation.
Published data, checker and dev files are never changed by this revision.

**Changed for PA#5, 24 December 2026:** scope part 7 asks that a group edits a
saved schedule together without losing a change silently, and part 6 adds plans
made by hand. So any current member may now Save a plan that is already saved
(only its owner could, with 403 for the rest), the body carries the `revision`
it was edited from, and PlanV2 gains `mode` and `updatedBy` and a nullable
`proposalId`. The `forbidden` problem is gone: no caller can reach it.
Plans made by hand are in [schedules](schedules.md#2-manual-mode).

## 1. Scope, creation gate and visibility

A PA#3 plan belongs to a persisted trip and its pinned dataset. Its owner
is the user who starts that planning flow, not necessarily the group owner.
A personal plan's owner must also own its personal trip. Group owners do
not gain access to another member's proposal/draft. Proposals/drafts are
hidden from every other user, including group members, with the same 404
as an absent resource. New group runs require current membership, no cap gate.

Production draft creation requires the owner's explicit confirmation of
8-12 proposed candidates with keep/pin/remove choices; the backend checks
that confirmation and same trip/revision/owner. Pinned places must occur in
the schedule; removed places must not. Departure places have no implicit
pin/visit. Neither limits nor known departures permit building before the
first confirmation. Proposal/build/read endpoint contracts must land before
those endpoints are implemented; this file does not invent a creation
endpoint or permit inserting a client-supplied plan through Save.

Only an explicit successful Save by the plan owner changes draft to saved.
Once a group plan is saved, any current member may Save changes to it. Its
owner stays the same.
A group saved plan is visible to current members of that group; personal
saved plans remain owner-only. A group caller who ceased membership loses
access, including the original owner. Shared reads/lists must apply these
rules without exposing private draft IDs, counts, costs or existence flags.
Their endpoint contracts must be specified before implementing those routes.

| Caller                           | Draft    | Saved personal | Saved group |
| -------------------------------- | -------- | -------------- | ----------- |
| Owner, still authorized for trip | May Save | May Save       | May Save    |
| Another current group member     | 404      | 404            | May Save    |
| Anyone else                      | 404      | 404            | 404         |

## 2. Request and response

### POST /v2/plans/{planId}/save

Authenticate `Authorization: Bearer <token>`. Require `Idempotency-Key` of
1-255 characters and `Content-Type: application/json`. Path planId is a
canonical positive integer through 2147483647; malformed IDs use hidden/
missing 404. Body is `{revision, stops: StopInput[]}`; prices and totals supplied by
the client are ignored and never authoritative. Unknown HTTP fields are
ignored (unlike strict model tool arguments). Fingerprint the full parsed
body, including ignored fields, for idempotency as in v1.

`revision` is the plan's revision the edit started from, a whole number from 0. It may be left out only while the plan is a draft. A saved plan without it
is 400 `validation` at `/revision`: the server could not tell whether the
caller saw the latest schedule. When it is not the plan's current revision,
the answer is `revision-conflict` and nothing changes; the caller reads the
plan again, where `updatedBy` names who saved it.

| Stop/item field      | Rule                                                                                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `placeId`            | Exact original place ID string in the trip's pinned release, for example p001.                                                                            |
| `startsAt`, `endsAt` | Real UTC ISO 8601 strings with milliseconds; end after start. In Vietnam local time each stop is within one date, with next midnight allowed only as end. |
| `items`              | Required array of item lines. Empty is structurally valid but fails `no-item` for each participant.                                                       |
| `items[].itemId`     | Exact original menu item ID string, for example p001-m1; must belong to this place/release.                                                               |
| `items[].qty`        | Optional positive safe integer, default 1, per recipient.                                                                                                 |
| `items[].forUserIds` | Optional nonempty list of distinct positive numeric user IDs, all participants in the trusted trip context; omitted means all participants.               |

The stops array is required. Empty is schema-valid and rejected with
`empty-day` for every requested date. There are no legacy 20-stop, 8-line or
qty-20 bounds. Normalize an internal copy chronologically for checking,
retaining original indexes for errors and input order in the saved response.
One-hour/visit-duration minimums and an automatic ticket charge are not added.

No `userId`/participant/group/trip in the body determines caller or context.
`forUserIds` allocates items only among authorized participants already in
context; it does not grant access, invite members or select who joins a trip.
Unknown recipients are 400 schema errors. Catalog numbers, null or empty strings are also schema
errors; an unknown nonempty string is a domain reference error. Tool arguments
use member aliases under
[eval.md](eval.md), not these raw application user IDs.

Member translation follows the single immutable map in
[eval.md](eval.md#application-ids-and-member-aliases). HTTP forUserIds and
memberCosts[].userId always contain numeric application IDs; tools use for
aliases and perPersonCost keyed by those aliases. Values such as "m1" or
"41" in forUserIds are 400 schema errors, not numeric user IDs. Resolve every
model alias to the authorized numeric participant before preparing an HTTP
representation or persistence. Re-encoding results uses the inverse map,
preserving zero and asymmetric costs. Neither body fields nor a client map
can replace the server-owned mapping.

Do not expose that map in PlanV2 or requestSnapshot returned to a browser;
keep it in the private run/saved-revision audit context. Numeric user IDs in
an authorized HTTP response are not model payloads. Unknown aliases fail at
the tool/schema boundary, not by silently becoming a user. HTTP member-level
plan-rejected diagnostics may add numeric userId; tool/eval diagnostics use
member aliases, never userId as a string alias. A changed participant set/map
is stale-context; a cap/total change alone reuses the map and revalidates.

Example: group users 1/2 select one 60,000 VND item each. Place/menu IDs
are used exactly as published; only the participant user IDs are numeric:

```json
{
  "stops": [
    {
      "placeId": "p001",
      "startsAt": "2026-12-14T02:00:00.000Z",
      "endsAt": "2026-12-14T03:00:00.000Z",
      "items": [{ "itemId": "p001-m1", "qty": 1, "forUserIds": [1, 2] }]
    }
  ]
}
```

Return 200 PlanV2 with all required fields:

| Field                                                       | Meaning                                                                                                                                                   |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `tripId`, `ownerId`, `datasetVersionId`, `proposalId` | Numeric resource IDs, resolved by backend. `proposalId` is null on a manual plan.                                                                         |
| `status`, `revision`, `savedAt`                             | Saved status, revision incremented once, UTC save timestamp. Draft resources start revision 0 with null savedAt.                                          |
| `mode`                                                      | `agent` or `manual`: how the plan was started. It never changes.                                                                                          |
| `updatedBy`                                                 | User ID of the last successful Save, null on a draft.                                                                                                     |
| `tripRevision`                                              | Current request revision validated by this Save.                                                                                                          |
| `stops`                                                     | Submitted stops with normalized qty/explicit recipients and server price snapshot `priceVnd` on each line.                                                |
| `memberCosts`                                               | `{userId,costVnd}[]`, all current participants sorted by userId, including zero costs.                                                                    |
| `totalVnd`                                                  | Sum of member costs from `compute_cost`, including recipient multiplicity.                                                                                |
| `requestSnapshot`                                           | Effective `asOf`, trip revision, local days/departures, datasetVersionId and budget context below.                                                        |
| `warning`                                                   | Null or `{code,detail}` from an interrupted agent run; code is `repair-limit`, `tool-limit`, `time-limit` or `interrupted`. Never a validation exemption. |

Snapshot budget is `{mode:"individual",amountVnd}` or
`{mode:"group",totalBudgetVnd,members:[{userId,capVnd}]}`, with current
participants sorted by userId and optional caps represented as null. Snapshot
days use TripDayInput including original string departure IDs. Persist the
immutable run alias-to-numeric-user map with the plan's saved revision and
weather evidence in private audit storage; do not return it in requestSnapshot. Names/emails
are not part of snapshots sent to the model. Personal response has no group
audience; group snapshot does not grant access outside membership checks.

`priceVnd` is per unit per recipient. Do not reuse v1's `sum(price×qty)` over
lines as the group total: v2 also multiplies by recipient count through
`compute_cost`. Old saved costs never change on catalog/budget/request edits.

## 3. Errors and deterministic check order

Use `sendProblem`, `application/problem+json` and the prefix
`https://travel-planner.example/problems/`:

| Slug                      | Status | Title                            | Condition                                                                                                                                                 |
| ------------------------- | ------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unauthenticated`         | 401    | Not signed in                    | Invalid/missing token; WWW-Authenticate: Bearer.                                                                                                          |
| `idempotency-key-missing` | 400    | Idempotency-Key required         | Key missing/empty/over 255 characters.                                                                                                                    |
| `invalid-json`            | 400    | Malformed JSON                   | Body cannot be parsed.                                                                                                                                    |
| `not-found`               | 404    | Not found                        | Missing/hidden/malformed plan path.                                                                                                                       |
| `revision-conflict`       | 409    | Schedule changed by someone else | The plan was saved since the revision in the body.                                                                                                        |
| `idempotency-key-reused`  | 422    | Idempotency-Key reused           | Caller already used key for another operation/plan/body.                                                                                                  |
| `validation`              | 400    | Invalid request                  | Body schema, timestamps, recipients or unsafe numeric values.                                                                                             |
| `stale-context`           | 409    | Planning context changed         | Trip revision, confirmed selection, dataset or participant mapping differs from this plan's confirmed source context; restart proposal/confirmation flow. |
| `plan-rejected`           | 422    | Plan rejected by the validator   | One or more shared schedule/selection rules fail.                                                                                                         |
| `weather-unavailable`     | 503    | Weather unavailable              | Required in-window weather cannot be obtained completely; no silent dry default.                                                                          |
| `internal`                | 500    | Internal error                   | Unexpected failure.                                                                                                                                       |

Hidden/missing/malformed resources share detail `No such plan`; internal
detail is `Something went wrong on our side`. Include all applicable
`errors: [{pointer,detail}]` on validation; plan-rejected additionally has
`code` from [eval.md section 5](eval.md#5-validator-rules-shared-by-tools-cli-and-save-v2),
plus `pinned-place-missing` and `removed-place` for confirmed selections.
Selection pointers are `/stops`; other pointers follow the shared table.
No cap-related readiness error exists. Unknown references use 422 domain
codes once structure is valid; bad recipient scope is 400 as specified above.

Check in this order, stopping at the first failing stage:

1. Authenticate, then validate the idempotency header.
2. Parse JSON or return invalid-json.
3. Resolve plan/current visibility or 404. A draft is visible to its owner
   only.
4. Lookup caller's successful idempotency record; replay exactly or reject
   reuse. A retry of an already successful Save does not revalidate a changed
   budget/trip or acquire new weather, provided current access still holds.
5. Validate the complete body structure against the plan's recorded
   participant mapping; collect schema errors without running domain checks.
   Then compare `revision` with the plan's: a mismatch is revision-conflict.
6. Check persisted confirmation (not on a manual plan, which has none), trip revision, dataset and current participant
   set/mapping. Missing confirmation or any changed source context is 409;
   do not let a client replace that context or silently drop a new member.
7. Validate against current caps/total (or personal amount), current local
   `asOf`, pinned catalog, submitted stops and fresh applicable weather.
   First perform deterministic shape-independent checks including selection,
   hours, dates, travel, items and spending. If required forecast cannot be
   acquired, return 503 without mutation; do not claim the plan is validated.
   With weather available, return all applicable violations together as 422.
8. In a consistent transaction, recheck visibility, source context, budget,
   participants, idempotency key and `revision`, rerun affected checks against that locked
   context and commit the saved revision/snapshots/idempotency result atomically.

No transaction is held during external weather/model requests. Acquire
weather evidence before the write transaction, and retry acquisition if a
changed context needs different coverage. Save itself never calls a model.
Refusals never change status/stops/costs/revision or notify the group.

## 4. Idempotency and lifecycle

Keys are caller-scoped across v1/v2 Save, with a fingerprint including API
version/operation, plan ID and the complete parsed JSON body. A key used
successfully in v1 cannot silently replay a different v2 operation. Canonical
object-key order ignores only JSON key ordering/whitespace, not value changes.
Store successful response and mutations in one transaction, retain at least
24 hours, and serialize/recheck concurrent caller/key requests before commit.
Same key/body returns stored 200 plus `Idempotent-Replayed: true`, without
new revision, timestamp, cost computation or notification. First success has
no replay header. Same key with another request returns 422 and changes nothing.
Failed requests do not consume keys. Existing v1 records remain valid in
their original namespace/fingerprint representation; migration must preserve
their meaning rather than recompute historical fingerprints.

First success changes draft to saved; later explicit Save with a new key
edits the same saved plan and advances revision once. Saved never becomes
draft. Each committed group revision is shared/notified once; replay never
notifies. Personal saved plans remain owner-only. A red warning may remain
on a manually repaired valid plan, but Save still runs every current rule.
Invalid warnings/drafts cannot be saved. No CLI output automatically calls
Save, and no web route may expose a draft before the owner's second gate.

## 5. Required implementation verification

No tests/implementation are changed in this contract revision. Future tests
derive their cases from this specification and use createApp/app.inject for
HTTP behavior with fake auth/weather/model and independent state. Cover:

- v2 original string IDs (numeric catalog values rejected), same-ID release
  isolation, numeric HTTP IDs versus alias-only tools, exact bidirectional
  mapping of asymmetric/zero costs and recipients, alias/recipient scope and per-recipient
  quantities/defaults; all shared schedule/cost/rain rules and boundary cases;
- personal saved privacy, group draft 404 equality, a member's Save of a
  saved plan, two Saves from one revision,
  removal of membership and current participant changes;
- confirmed proposal required, pin/remove enforcement, no departure pin,
  stale trip/dataset/participant context and cap/total changes before Save;
- exact check ordering, zero/null caps, missing weather and schema errors
  before domain validation; retries preserve alias maps, changed membership
  is stale rather than remapping, and no map leaks into prompts/HTTP snapshots;
  no real model/network in unit/contract tests;
- same-key replay/reuse/concurrency, full-body fingerprint and no double
  notification; snapshots/revisions unchanged after every refusal;
- unchanged legacy Save v1 behavior, fixtures and tests; never route new
  PA#3 plans through a legacy endpoint to bypass validation/confirmation.
