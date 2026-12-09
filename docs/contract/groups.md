# Groups API contract version 1

PA#3, agreed 9 December 2026. This contract adds group creation, membership,
budgets, personal caps and invitation links under `/v1`, before implementation.

**Reason for this contract:** [PA#3 criterion 1](../../project-docs/PA%233%20rubric%20%E2%80%94%20LLM%20prototype%20%2823KTPM1%29.md)
requires invitations, a group total and caps members set only for themselves.
The user additionally chose mandatory cap setup before group actions, all
caps set before group planning, owner-managed budgets/invitations, and one
authoritative group budget rather than a separate trip group budget. These
application choices are distinguished from the course's minimum scope.

The published [data README](../../data/README.md) and the place/menu/matrix
files were inspected. They define catalog prices and IDs, not group roles,
invitation expiry or membership caps. This contract does not modify those
files or derive a group's budget by adding catalog prices.

## 1. Conventions

- Every endpoint authenticates `Authorization: Bearer <token>`. The caller
  comes only from that token. Body/path IDs identify resources, not the
  caller. Supplied `ownerId`, `createdBy`, role or caller IDs cannot grant rights.
- IDs are positive integers in `1..2147483647`; path/query spellings are
  canonical unsigned decimal digits without leading zeros. Invalid resource
  path IDs return `404`; malformed recognized query values return `400`.
- Money is integer VND in `0..9007199254740991`, exactly representable as a
  JSON safe integer. Use exact database conversions. Zero is a real zero
  allowance; fractions, negatives, strings, nonfinite or unsafe numbers fail.
- Names are trimmed and normalized to Unicode NFC, with 1-100 Unicode code
  points after normalization. Timestamps are UTC ISO 8601 strings with
  milliseconds, as in [Save Plan](save-plan.md).
- Clients ignore unknown response fields. Servers ignore unknown body/query
  fields. PATCH still requires at least one recognized field. Unknown fields
  never change identity, membership, ownership, caps or computed readiness.
- JSON request bodies must be objects. Clients send
  `Content-Type: application/json`. Successful responses use
  `application/json`, except bodyless `204` responses. GET/DELETE have no
  defined request body. Every error goes through `sendProblem` as
  `application/problem+json`.
- These endpoints do not require or consume `Idempotency-Key`. Group and
  invitation creation are not guaranteed idempotent; each successful POST
  creates a resource. Join, cap assignment and revocation have the state
  retry behavior specified below. Save's idempotency store is unchanged.

## 2. Resources

### GroupSummary

All fields are required; only `myCapVnd` is nullable.

| Field            | Meaning                                                                         |
| ---------------- | ------------------------------------------------------------------------------- |
| `id`, `name`     | Numeric group ID and normalized name.                                           |
| `ownerId`        | Creator's user ID; ownership is fixed in this version.                          |
| `totalBudgetVnd` | Current group spending limit for a complete trip schedule, across all its days. |
| `memberCount`    | Positive integer current member count, including the owner.                     |
| `myCapVnd`       | Caller's cap for this group, or `null` until initially set.                     |
| `setupRequired`  | Exactly `myCapVnd === null`.                                                    |
| `planningReady`  | True exactly when every current member has a non-null cap.                      |
| `revision`       | Positive integer group-context revision, initially 1.                           |
| `createdAt`      | Creation timestamp.                                                             |

### GroupDetail

GroupDetail contains all GroupSummary fields plus:

| Field               | Meaning                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `members`           | Nonempty Member array sorted by numeric `userId` ascending.                                                        |
| `pendingCapUserIds` | Sorted user IDs whose cap is null; empty exactly when planning is ready.                                           |
| `invites`           | Invitation metadata array sorted by numeric `id` ascending; visible to members but contains no token, hash or URL. |

Member has `{ userId, displayName, role, capVnd, setupRequired, joinedAt }`.
`role` is `owner` exactly for `ownerId`, otherwise `member`; it is derived,
not writable. `capVnd` is nullable money, `setupRequired` reflects that null,
and `joinedAt` is a timestamp. Names may be displayed to members but must
not be forwarded to the model.

Invitation metadata has `{ id, groupId, createdBy, createdAt, expiresAt,
revokedAt, status }`. IDs are numeric; `createdBy` is the owner. All times
are timestamps except `revokedAt`, which may be null. `status` is `revoked`
if revoked, otherwise `expired` when `now >= expiresAt`, otherwise `active`.
Creating an invitation returns this metadata plus `token` and `inviteUrl`.

## 3. Permissions and onboarding

| Operation                   | Owner                           | Other member                    | Nonmember       |
| --------------------------- | ------------------------------- | ------------------------------- | --------------- |
| Read group and member caps  | Allowed, including during setup | Allowed, including during setup | `404 not-found` |
| Change group name/total     | Allowed after own cap setup     | `403 forbidden`                 | `404 not-found` |
| Create/revoke invitations   | Allowed after own cap setup     | `403 forbidden`                 | `404 not-found` |
| Set/change own cap          | Allowed, including during setup | Allowed, including during setup | `404 not-found` |
| Change another member's cap | `403 forbidden`                 | `403 forbidden`                 | `404 not-found` |

Creation inserts the creator's membership atomically with `capVnd: null`.
A newly joining member also starts at null. The user must set a cap before
other group actions; subsequent cap changes are allowed but clearing it back
to null is not. This is enforced by the backend, not only a web route guard.

Allow group listing/detail reads and setting the caller's own cap to support
setup. A valid repeated join may also return the existing membership. Until
setup is complete, block other operations in that group with `409 cap-required`
after checking visibility and permissions. Membership setup in one group
does not block catalog browsing or operations in another group.

Every member must have set a cap before starting a group trip/planning flow.
A member whose own cap is set can still manage an operation they are allowed
to perform, such as the owner's invitations, while waiting for others; group
planning itself must wait. `planningReady` is computed by the backend, never
accepted from a client or model. A new join can turn it from true to false.

The matching group-readiness gate must be specified by future trip/agent
contracts. This contract reserves `409 group-not-ready` for that integration
but does not add an unlisted response or reorder checks on the existing
Save endpoint. B must document Save integration, fresh-budget validation and
any new problem before implementation, following its version policy and
preserving the existing PA#2 fixtures/tests.

## 4. Budget authority

`totalBudgetVnd` on the group is the single group-budget authority. Group-mode
trips reference the group and do not carry an independently editable group
budget. The limit applies to each complete trip schedule; it is not a wallet
balance debited by saving plans, and it is not a per-day allowance.

Only the owner changes this total. Caps are separate personal limits; their
sum need not equal the group total, and an individual cap may exceed it.
Do not automatically divide the total, add caps together or change a cap
when changing the total. A zero total/cap remains valid for free activities.

In an all-caps-set group, the backend validator follows the rubric's lowest
member-cap rule and the group-total rule. Only `compute_cost` computes actual
member/group spending. The exact line-item allocation stays governed by the
published scorer; the scorer/format guide are not present yet.

An agent run captures the budget/caps it read for audit. A later Save must
re-read current membership, readiness, total and caps in a consistent
transaction and validate the edited schedule. Lowering the total after draft
creation can therefore cause rejection. Previously saved cost snapshots and
revisions stay unchanged until another successful Save; the group's budget
change itself never edits or republishes a plan.

Individual-mode planning still needs its own amount, as required by the
brief. Its request shape belongs in the trips contract. Removing duplicate
group-budget storage does not remove that individual mode.

## 5. Errors and check order

Problem bodies have `type`, `title`, `status` and `detail`. Prefix all slugs
with `https://travel-planner.example/problems/`:

| Slug              | Status | Title                 | Use                                                                            |
| ----------------- | ------ | --------------------- | ------------------------------------------------------------------------------ |
| `unauthenticated` | 401    | Not signed in         | Missing/malformed/unknown/expired token; include `WWW-Authenticate: Bearer`.   |
| `not-found`       | 404    | Not found             | Invalid or invisible group/member/invitation, or unavailable join token.       |
| `forbidden`       | 403    | Not allowed           | Visible group but insufficient role, or trying to change another member's cap. |
| `cap-required`    | 409    | Spending cap required | Caller must complete their own cap setup for this group.                       |
| `group-not-ready` | 409    | Group not ready       | Reserved for future group planning integration when any member cap is null.    |
| `invalid-json`    | 400    | Malformed JSON        | An endpoint requiring a JSON body cannot parse it as JSON.                     |
| `validation`      | 400    | Invalid request       | Object, field, amount, token syntax or list-query validation failed.           |
| `internal`        | 500    | Internal error        | Unexpected error, with generic detail `Something went wrong on our side`.      |

For hidden/missing groups use identical detail `No such group`; malformed
group IDs get that same response. Within a visible group, missing/invalid
member resources use `No such member`; missing/invalid invitation IDs or
invitations belonging to another group use `No such invitation`. An existing
revoked invitation in this group still follows DELETE's `204` rule. A join
token that is unknown,
expired or revoked uses identical detail `Invitation is not available`.
Do not reveal another group's existence or storage details.

Only `validation` has `errors: [{ pointer, detail }]`, collecting all field
problems. Body pointers are JSON Pointers into the body, with `""` for a
non-object or an empty recognized PATCH. Listing-query pointers use
`/query/page` and `/query/pageSize` as in the places contract. Clients/tests
decide from type/pointers, not detail wording, except hidden/missing resource
responses must be identical as specified.

For group-scoped operations, check in this order:

1. Authenticate.
2. Resolve group path ID and caller membership, or return `404`.
3. For the cap route, resolve the target membership, or `404`; then require
   target user equals caller, or `403`. On owner-only routes, require owner,
   or `403`. A nonowner cannot probe invitation existence through revocation.
4. Apply the caller's cap-setup gate to owner writes, or `409 cap-required`.
5. For revoke, resolve the invitation in that group, or `404`. For endpoints
   requiring JSON, parse it, or `400 invalid-json`, then validate all fields,
   or `400 validation`.
6. Serialize/recheck the relevant state and apply the operation atomically.

Thus a member trying to change another's cap gets `403` even if their own
cap is still null or the submitted body is malformed. A nonmember gets the
same `404` as an unknown group before body inspection.

Create, list and join have no group path to authorize: authenticate first,
then parse/validate their body or query. Join next verifies the token's
availability before returning any group information.

## 6. Endpoints

### 6.1 POST /v1/groups

Required JSON object: `{ "name": string, "totalBudgetVnd": number }`.
Ignore other fields, including cap/owner/member fields. Insert the group and
creator membership in one transaction; the creator always starts with a
null cap and owner role. Return `201` with GroupDetail and
`Location: /v1/groups/{id}`. Initial group revision is 1, pending-cap IDs
contain only the creator, and `invites` is empty.

### 6.2 GET /v1/groups

Return only groups in which the caller is a member. Recognized query fields
are `page` (default 1, positive integer up to 2147483647) and `pageSize`
(default 20, integer 1-50), using canonical decimal syntax. Repeated/empty
recognized values fail validation; unknown query fields are ignored.

Return `200` with `{ items: GroupSummary[], page, pageSize, total }`, ordered
by numeric group ID ascending. Count before pagination. No memberships or
a page beyond the end returns `items: []`, not `404`. Pending-setup groups
remain visible so users can complete their caps.

### 6.3 GET /v1/groups/{groupId}

Return `200` with GroupDetail for any member, including those pending setup.
No query fields are recognized. Include all members and invitation metadata
to support cap status display and owner revocation after a page refresh.
Never return a stored token/hash or reconstruct an old invitation URL.

### 6.4 PATCH /v1/groups/{groupId}

Owner only, after own cap setup. JSON object with `name`, `totalBudgetVnd`,
or both; at least one recognized field is required. Validate each supplied
field using section 1. Omitted values stay unchanged. Unknown fields do not
modify owner, membership or caps.

Return `200` with GroupDetail. Increment group revision once if any recognized
value actually changes after normalization; a no-op leaves revision intact.
Serialize concurrent writes, apply only supplied fields, and use the last
committed value when two writes target the same field. Do not modify a plan.

### 6.5 PATCH /v1/groups/{groupId}/members/{userId}/cap

Caller must be that group member, including when the caller is the owner.
Required JSON object: `{ "capVnd": number }`. Null, a missing value and all
other invalid amounts return `400 validation` at `/capVnd`. Initial null is
system-created onboarding state only; clients cannot restore it later.

Return `200` with GroupDetail. Update only the caller's membership; preserve
their `joinedAt`. Increment group revision once when the cap changes; an
identical repeated value is a no-op. Recompute pending-cap IDs and readiness
from current memberships. Another member, including the owner, always gets
`403` when targeting an existing other member.

### 6.6 POST /v1/groups/{groupId}/invites

Owner only, after own cap setup. Required JSON object `{}`; no body fields
are recognized. Generate a cryptographically random 32-byte token encoded
as unpadded base64url (43 characters). Store only its hash with invitation
metadata. Set `expiresAt` to exactly 7 times 24 hours after the server's
creation instant. Client-supplied expiry, token or role fields are ignored.

Return `201` with invitation metadata plus `token` and `inviteUrl`. Build
the absolute URL from the configured public application origin and
`/join#token=<token>`, not from an untrusted request Host header. The fragment
lets the web app obtain the token and POST it in the join body after sign-in.
Do not put token values in application logs or model inputs. Creation's
response uses `Cache-Control: no-store`; the plaintext URL/token is returned
only on creation, not persisted for later reads or response replay.

Multiple invitations may coexist. Each is reusable by multiple accounts
until expiry/revocation; issuing a new one does not revoke existing links.
An invite grants no group-read access and does not replace authentication.

### 6.7 DELETE /v1/groups/{groupId}/invites/{inviteId}

Owner only, after own cap setup. The invitation must belong to this group.
Set `revokedAt` to the server time if not already set. Return `204` with no
body; an already revoked or expired existing invitation also returns `204`.
Repeated revocation preserves the first revocation time. Never remove group
memberships or change the group-context revision as a side effect.

### 6.8 POST /v1/groups/join

Required JSON object: `{ "token": string }`. Token syntax is exactly 43
ASCII base64url characters (`A-Z`, `a-z`, `0-9`, `_`, `-`), without padding
or whitespace. Malformed/missing tokens return `400 validation` at `/token`.
Unknown, revoked or expired well-formed tokens all return the same `404`.
The static `/join` path is not a numeric group ID.

Resolve the token by hash, then verify it remains active inside the join
transaction. The signed-in caller is the joining user; ignore identity/role/
cap fields in the body. A first join inserts a member with null cap, updates
group revision once and returns `201` with GroupDetail and a Location header
pointing to the group. The client must then show cap setup.

If already a member, return `200` with current GroupDetail. Preserve role,
cap, join time, member count and group revision. Do not reset the cap to null.
Token availability is checked even for an existing member. Membership has a
unique `(group_id, user_id)` key, so concurrent joins cannot create duplicates;
one succeeds as a new membership and the other observes existing membership.
Serialize join/revocation/expiry checks consistently so a revoked invitation
cannot admit a new member after revocation has committed.

## 7. Consistency and later planning integration

Group creation/membership, cap assignment, budget changes and joining use
database transactions. A group-context revision increments for a changed
name/total/cap or new membership, but not for reads, unchanged assignments,
repeated joins or invitation lifecycle changes. Response fields describe one
consistent snapshot; callers never observe a group without its owner member.

All writers affecting membership, caps or group total follow the same locking
protocol as future planning/Save readers. A late join or cap/total change
cannot race through a readiness/budget check on stale context. Do not hold
transactions during a model call or user confirmation. Persist the context
used by a run, but treat current DB state as authority for a later Save.

The new groups endpoint rules are specified here; trip/agent/proposal/Save
HTTP integration is subsequent contract work. In particular, do not silently
insert a new `409` into Save's existing check order or treat these policies
as permission to loosen/change its tests. Its version policy still applies.

## 8. Examples

Creating a group as user 3:

```http
POST /v1/groups
Authorization: Bearer user-3
Content-Type: application/json

{ "name": "Khám phá Sài Gòn", "totalBudgetVnd": 2000000 }
```

For illustration, if the new group ID is 2 and the clock is fixed as below:

```http
HTTP/1.1 201 Created
Content-Type: application/json
Location: /v1/groups/2

{
  "id": 2,
  "name": "Khám phá Sài Gòn",
  "ownerId": 3,
  "totalBudgetVnd": 2000000,
  "memberCount": 1,
  "myCapVnd": null,
  "setupRequired": true,
  "planningReady": false,
  "revision": 1,
  "createdAt": "2026-12-09T03:00:00.000Z",
  "members": [
    {
      "userId": 3,
      "displayName": "Member 3",
      "role": "owner",
      "capVnd": null,
      "setupRequired": true,
      "joinedAt": "2026-12-09T03:00:00.000Z"
    }
  ],
  "pendingCapUserIds": [3],
  "invites": []
}
```

The owner must first set their cap:

```http
PATCH /v1/groups/2/members/3/cap
Authorization: Bearer user-3
Content-Type: application/json

{ "capVnd": 400000 }
```

Trying to create an invitation before that cap is set returns:

```http
HTTP/1.1 409 Conflict
Content-Type: application/problem+json

{
  "type": "https://travel-planner.example/problems/cap-required",
  "title": "Spending cap required",
  "status": 409,
  "detail": "Set your spending cap for this group first"
}
```

If a group has caps 300,000, 500,000 and null, planningReady is false. Once
the last member sets a cap, planning can start, subject to the validator's
lowest-cap and group-total rules. Changing a 2,000,000 VND group budget to
1,500,000 VND after a 1,800,000 VND draft was built makes that draft exceed
the current total at Save; the budget update itself edits no plan.

## 9. Offline fixtures and contract-test requirements

After implementation, `createApp()` defaults to independent in-memory stores,
seeded fake auth and no database/network/model dependency. Preserve existing
Save fixture users 1/2/3 and tokens `user-1`/`user-2`/`user-3`, users 1/2 in
group 1, user 3 in no group, trip 1 and all existing plans/prices exactly.
Do not alter or add readiness errors to the legacy Save fixtures.

For the new groups API, enrich that group with name `PA2 test group`, owner 1,
total 2,000,000 VND, revision 1, and creation/join times
`2026-11-20T08:00:00.000Z`. Users 1/2 have caps 400,000/600,000 VND and
display names `Member 1`/`Member 2`; user 3 is `Member 3`. Invitations start
empty. Listing returns group 1 for users 1/2 and no groups for user 3.
Group 2147483647 is absent. Resolve IDs of newly created groups/invitations
from HTTP responses rather than guessing sequence values.

Use the documented `createApp({ now: () => fixedDate })` clock seam for expiry
and revocation tests; all endpoints use that same server clock. Tests use a
fixed public origin `https://travel-planner.example` for invite URLs. Capture
fresh random tokens from create responses; no real credentials are involved.

New contract tests derive expectations from this file, call the application
only through `createApp()`/`app.inject`, and check error `type`, status and
`Content-Type`. Required cases include:

- All routes authenticate first; nonmembers and absent groups have identical
  responses, including for malformed bodies and forged identity fields.
- Creation joins the owner atomically with null cap and revision 1; setup
  reads/self-cap remain available while owner writes are gated.
- Only the owner updates the total/name and creates/revokes invitations;
  nobody, including the owner, changes another member's cap (P1).
- Null/negative/fractional/string/unsafe amounts fail, zero is accepted,
  updates cannot clear caps, and all body errors are reported together.
- Group listing is caller-scoped, sorted and paginated, with empty results
  returning 200; users can belong to multiple groups with independent caps.
- Group readiness/pending IDs reflect actual memberships; joining sets the
  new cap to null, and setting the final pending cap makes the group ready.
- Invitations last exactly seven days, support a second account and multiple
  accounts, expire at the exact boundary, and can be revoked idempotently.
- Unknown/expired/revoked join tokens have identical responses; malformed
  tokens have the contracted validation error. Tokens/hashes are absent
  from group reads; creation URLs have the expected fragment and no-store.
- Repeated/concurrent joins preserve existing cap/role/join time and produce
  one membership. Revocation and join follow the transaction ordering.
- Same-value updates/revokes and repeated joins do not change group revision;
  successful budget/cap changes do not mutate or republish saved plans.
- Separate `createApp()` instances do not share state. All existing Save and
  places contracts/fixtures remain unchanged by these new endpoint tests.

Future planning tests must prove all-member cap readiness and fresh budget
checks on the backend, including a cap/budget change after draft creation.
They belong to the corresponding planning contracts, not tests that assume
these new groups endpoints already implement an agent or Save validator.

## 10. Compatibility and remaining scope

This contract adds group resources and two documented readiness problem
types without changing existing endpoint behavior. The literal 7-day expiry,
owner-only group management and mandatory onboarding are agreed product
choices; the course requires the core invitation/total/self-cap behavior.

Ownership transfer, removing/leaving groups and editing together are outside
these endpoints. Individual-trip request shape and eval cost allocation still
require the published travel-eval guide. Apply the existing version policy
before changing any specified behavior; implement this contract and update
AI-LOG in subsequent work.
