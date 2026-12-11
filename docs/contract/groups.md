# Groups API contract version 1

PA#3 draft revised 10 December 2026, before implementation.

**Reason for revision:** the published [eval contract](eval.md) allows absent
or null caps. This explicitly supersedes the 9 December draft's mandatory
cap onboarding, all-caps-set gate and cap-related 409 errors. The group
endpoints have not been implemented; the frozen PA#2 Save API/tests do not
change. Owner-managed totals/invitations and self-only cap writes remain.
The [data README](../../data/README.md), actual catalog and published eval
requests were inspected; group authorization is not inferred from prices.

## 1. Conventions

- Authenticate every endpoint with `Authorization: Bearer <token>`. Derive
  the caller from the token; supplied owner/caller/role IDs grant no rights.
- IDs are positive integers through 2147483647. Path/query spellings are
  canonical decimal without leading zeros. Invalid resource IDs return 404;
  malformed recognized query values return 400.
- Money is nonnegative safe integer VND through 9007199254740991, exactly
  converted from storage. Zero is real zero, not missing. Caps additionally
  allow null, meaning no cap; group totals never allow null.
- Trim names, normalize to Unicode NFC and require 1-100 Unicode code points.
  Timestamps are UTC ISO 8601 with milliseconds. Ignore unknown body/query
  fields; PATCH still needs a recognized field. Unknown fields cannot change
  identity, role, membership or computed values.
- POST/PATCH JSON bodies must be objects with `Content-Type: application/json`.
  Successful responses are JSON except bodyless 204. GET/DELETE have no
  defined body. Errors use `sendProblem` and `application/problem+json`.
- No `Idempotency-Key` requirement on these endpoints. Each successful group
  or invitation creation may create a new resource. Join/cap/revoke have the
  retry behavior below; they do not use or alter Save's idempotency records.

## 2. Resources

GroupSummary has all of these fields, with only the two caps nullable:

| Field            | Meaning                                                                            |
| ---------------- | ---------------------------------------------------------------------------------- |
| `id`, `name`     | Numeric group ID and normalized name.                                              |
| `ownerId`        | Fixed creator's numeric user ID.                                                   |
| `totalBudgetVnd` | Group limit for one complete trip schedule across all dates.                       |
| `memberCount`    | Positive count including owner.                                                    |
| `myCapVnd`       | Caller's optional cap, null if absent.                                             |
| `lowestCapVnd`   | Minimum non-null cap, or null if none are set; the effective cap for every member. |
| `revision`       | Positive group-context revision, initially 1.                                      |
| `createdAt`      | Creation timestamp.                                                                |

GroupDetail adds `members` (nonempty, sorted by userId ascending) and `invites`
(metadata, sorted by invitation ID ascending). Member is
`{userId, displayName, role, capVnd, joinedAt}`; role is derived as owner or
member, cap is nullable money. Names may be shown to members, never the model.
There are no `setupRequired`, `planningReady` or `pendingCapUserIds` fields:
null caps are valid, not unfinished onboarding.

Application user/group IDs in this contract remain numeric, including
members[].userId, ownerId and the cap endpoint path. An alias such as m1 is
not a group member ID or a valid substitute for a numeric userId. Do not add
alias to GroupDetail.members or store a global alias on group_members.
The [run-local mapping](eval.md#application-ids-and-member-aliases) is created
only after authorizing a planning run; membership/caps feed that trusted map,
not the reverse. A model alias never authorizes cap edits or joining.

Invitation metadata is `{id, groupId, createdBy, createdAt, expiresAt,
revokedAt, status}`. All IDs are numeric and createdBy is the owner. All times
are timestamps except nullable revokedAt. Status is revoked if revoked,
otherwise expired at `now >= expiresAt`, otherwise active. Group reads never
include token, token hash or invitation URL. Creation additionally returns
`token` and `inviteUrl` once.

## 3. Permissions and optional caps

| Operation                   | Owner         | Other member  | Nonmember     |
| --------------------------- | ------------- | ------------- | ------------- |
| Read group and member caps  | Allowed       | Allowed       | 404 not-found |
| Change name/total           | Allowed       | 403 forbidden | 404 not-found |
| Create/revoke invitations   | Allowed       | 403 forbidden | 404 not-found |
| Set/change/clear own cap    | Allowed       | Allowed       | 404 not-found |
| Change another member's cap | 403 forbidden | 403 forbidden | 404 not-found |

Creation/join inserts null cap. Members may leave it null, set an amount or
clear it to null. No cap gate applies to invitations, group/trip reads or
writes, planning or Save. Zero is a binding cap of zero. Never fill missing
caps automatically. The group's owner cannot set another person's cap.
A new join changes current participants; it does not create cap readiness.

## 4. Budget authority

The group total is the single group-mode budget authority; trips reference
it rather than store another editable amount. It covers a complete schedule,
not each day, and is not a wallet debited by Save. Only the owner changes it.
Caps need not sum to the total and may individually exceed it.

Find the minimum defined cap, ignoring null. If one exists, every member's
spending must be within it, including members with higher or absent caps.
With all caps null, only the group total binds. Do not divide the total,
sum caps or use a member's own larger cap as their spending limit.
Only `compute_cost` computes money using [eval item allocation](eval.md#4-cost-computation).

Capture context for run audit, but re-read current membership, caps and total
at Save v2 in a consistent transaction. A lower total/minimum cap may reject
an edited draft. Changes never rewrite saved snapshots or publish a draft.
A changed participant set requires a new proposal/run context; null alone
is never a reason to reject planning. Personal trips use their own amount
and do not inherit group budgets, caps or visibility.

## 5. Errors and check order

Types use `https://travel-planner.example/problems/` plus a slug:

| Slug              | Status | Title           | Use                                                                            |
| ----------------- | ------ | --------------- | ------------------------------------------------------------------------------ |
| `unauthenticated` | 401    | Not signed in   | Invalid/missing token; include WWW-Authenticate: Bearer.                       |
| `not-found`       | 404    | Not found       | Missing/hidden/invalid path group/member/invitation or unavailable join token. |
| `forbidden`       | 403    | Not allowed     | Visible group but wrong role or changing another member's cap.                 |
| `invalid-json`    | 400    | Malformed JSON  | Unparseable JSON.                                                              |
| `validation`      | 400    | Invalid request | Invalid body/query/token syntax.                                               |
| `internal`        | 500    | Internal error  | Unexpected failure.                                                            |

Do not return `cap-required` or `group-not-ready`. Missing/hidden/malformed
groups share detail `No such group`. Within a visible group, missing/invalid
members use `No such member`, invitations use `No such invitation`.
Unknown/expired/revoked well-formed join tokens share 404 and detail
`Invitation is not available`. Internal detail is `Something went wrong on
our side`. No DB errors, token hashes or hidden-resource existence leaks.
Only validation includes `errors: [{pointer,detail}]`, all applicable errors,
using body pointers, `/query/...` for queries and empty pointer for non-object
or empty recognized PATCH. Clients rely on type/status, not error wording.

For group-scoped endpoints: authenticate; resolve group and caller membership
or 404; on cap route resolve target member or 404 then require self or 403;
on owner routes require owner or 403; on revoke resolve invitation in that
group or 404; then parse/validate applicable body; serialize/recheck and write.
Thus another member's cap cannot be probed through a malformed body before
authorization. A nonmember gets the same 404 as for a nonexistent group.
Create/list/join authenticate first then parse/validate input; join verifies
token availability before disclosing group data.

## 6. Endpoints

### POST /v1/groups

Required `{name: string, totalBudgetVnd: number}`. Ignore owner/cap/member
fields. Insert group and creator membership atomically with null cap, owner
role and revision 1. Return 201 GroupDetail and `Location: /v1/groups/{id}`.
Initially lowestCapVnd is null and invites is empty. Owner may immediately
invite or create a trip without setting a cap.

### GET /v1/groups

List only groups containing the caller. Query page defaults to 1, positive
through 2147483647; pageSize defaults to 20, 1-50. Require canonical decimal;
repeated/empty recognized values fail. Ignore unknown queries. Return 200
`{items: GroupSummary[], page, pageSize, total}`, ascending numeric group ID.
Empty/out-of-range pages have empty items. Null caps do not affect visibility.

### GET /v1/groups/{groupId}

Return 200 GroupDetail for any current member; no recognized query parameters.
Include caps and invitation metadata, never token/hash/old URL.

### PATCH /v1/groups/{groupId}

Owner only. Body contains name, totalBudgetVnd or both; require at least one
recognized field. Validate each present value. Retain omitted fields and
ignore unknown fields. Return 200 GroupDetail. Increment revision once only
for actual normalized change, serialize against latest stored values and
never mutate a saved plan as a side effect.

### PATCH /v1/groups/{groupId}/members/{userId}/cap

Self only. Required `{capVnd: number | null}`. Null clears; zero sets zero.
Missing/invalid value returns 400 validation at `/capVnd`. Update only the
caller's membership and preserve joinedAt. Return 200 GroupDetail; increment
revision once for actual change, not a repeated value, and recompute lowest
cap excluding null. No one, including owner, changes another member's cap.

### POST /v1/groups/{groupId}/invites

Owner only. Require JSON object `{}`; unknown fields cannot set expiry,
role, token or caller. Generate random 32-byte unpadded base64url token (43
characters); store only hash and metadata. Expiry is exactly seven times
24 hours after creation. Return 201 metadata plus token and inviteUrl, with
`Cache-Control: no-store`. Build URL from configured public origin and
`/join#token=<token>`, never untrusted Host. Fragment is posted by client to
join after sign-in. Do not log tokens or send them to the model.

Multiple invitations may coexist and be reused by multiple accounts until
expiry/revocation. New invitations do not revoke old ones. The plaintext
URL/token is returned only at creation; reads cannot reconstruct it.

### DELETE /v1/groups/{groupId}/invites/{inviteId}

Owner only. Set revokedAt if not already set; return bodyless 204, including
already revoked/expired invitations. Preserve original revocation time on
repeat. Never remove membership or alter group-context revision for revocation.

### POST /v1/groups/join

Required `{token: string}`: exactly 43 ASCII base64url characters, no padding
or whitespace. Missing/malformed syntax is 400 validation at `/token`.
Well-formed but unknown/expired/revoked is the same 404 defined above.

Resolve hash and verify availability inside the join transaction. Caller
comes from auth, not submitted user/role/cap. First join inserts null cap,
updates group revision once and returns 201 GroupDetail and group Location.
Repeated join through a still-active token returns 200 current GroupDetail,
preserving existing cap/role/join time/revision. Verify the token even for
existing members. No cap-setup step is required. Unique membership and
consistent serialization of join/revoke/expiry prevent duplicate memberships
and joining after revocation has committed. Static /join is not a numeric ID.

## 7. Consistency and Save integration

Creation, membership, cap/total changes and join are transactional. Group
revision increments for actual name/total/cap/membership changes, not reads,
no-ops, repeated joins or invitation lifecycle. No reader sees a group
without its creator membership. All membership/budget writers follow the
same locking protocol as Save v2; run snapshots cannot override fresh data.
Do not hold a DB transaction across model calls or human confirmation.
The new planning flow uses [Save v2](save-plan-v2.md); frozen v1 keeps its
original check order, fixtures and idempotency semantics.

## 8. Examples and offline acceptance

| Caps                                       | Effective cap for every member          |
| ------------------------------------------ | --------------------------------------- |
| 200000 / 400000 / null (d03)               | 200000, plus group total.               |
| 100000 / 150000 / null / null / null (d08) | 100000, plus group total.               |
| All null (d04/d11)                         | Group total only.                       |
| 0 / null                                   | 0; free-item schedules remain possible. |

When implemented, default createApp uses independent in-memory stores and
seeded tokens with no network/model/DB. Keep existing Save users 1/2/3,
group 1 membership 1/2, trip 1 and all plans/prices unchanged. Enrich group 1
with name PA2 test group, owner 1, total 2000000, revision 1, timestamps
2026-11-20T08:00:00.000Z, members 1/2 caps 400000/600000 and display names
Member 1/Member 2. User 3 is Member 3 without groups; invites start empty.
Group 2147483647 is absent. Newly allocated IDs/tokens come from responses.
Use createApp's injected now for deterministic expiry and a configured test
origin https://travel-planner.example. Never require real credentials.

Contract tests derive from this document, use createApp/app.inject and check
status, problem type and Content-Type. Cover hidden/missing equality, auth
before body inspection, owner/self authorization with null caps, create/join
atomicity, multiple groups, null clearing versus zero, invalid totals/caps,
lowest-cap response calculation, listing/pagination, exact expiry boundary,
reusable/revoked/unknown tokens, no secret in reads, repeated/concurrent joins,
revision no-ops, fresh-instance isolation and unchanged legacy Save fixtures.
Also verify numeric userId/cap-route identity and absence of run aliases in
group responses; an alias path cannot resolve to an existing numeric user.
Planning tests additionally cover optional caps, minimum cap, total changes
after drafting and participant changes; do not claim these APIs exist yet.

## 9. Compatibility and remaining scope

This revises only the unimplemented group specification. Optional/clearable
caps replace mandatory onboarding; setup/readiness flags and their 409
responses are removed. Invitation lifetime, owner-only management and self
cap authorization remain. Ownership transfer, leaving/removing members and
collaborative editing are outside this contract. Implement/tests follow in
separate changes; do not modify published inputs or legacy tests to fit it.
