# Profile API contract version 1

PA#3 outline, 12 December 2026. Paths, fields and statuses are fixed here;
Product adds examples and test data in a contract commit before the code.

**Reason:** `get_profile` needs each member's interests and visited places, and
the web needs the signed-in user's numeric ID. No contract covered either.

## 1. Sign-in

The browser signs in with Supabase Auth and sends its access token as
`Authorization: Bearer <token>`. This API has no password or sign-in endpoint.
The server verifies the token and maps its subject to a numeric user ID. The
first valid request from a new subject creates the user.

The fixed tokens `user-1` to `user-5` exist only in `createApp()`'s default
test setup. The deployment must refuse them with `401`.

## 2. Resource

| Field             | Rule                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `id`              | Numeric user ID, read-only.                                                               |
| `displayName`     | 1-100 code points after trimming and NFC. A new user gets `User {id}`, never their email. |
| `interests`       | Up to 20 distinct strings of 1-100 code points after trimming; may be empty.              |
| `visitedPlaceIds` | Distinct published place IDs in the active release from declared visits and check-ins.      |

Interests are free text, as in the eval requests. They are untrusted data for
the model and never instructions. The API never returns an email address, and
neither a name nor an email address reaches the model.

## 3. Endpoints

| Endpoint       | Success                   | Errors                                                      |
| -------------- | ------------------------- | ----------------------------------------------------------- |
| `GET /v1/me`   | 200 with the resource     | 401 `unauthenticated`                                       |
| `PATCH /v1/me` | 200 with the new resource | 401 `unauthenticated`, 400 `invalid-json`, 400 `validation` |

PATCH needs at least one of `displayName`, `interests` and `visitedPlaceIds`.
Each supplied list replaces its editable values. Declared visits keep their
order. [PA5 check-ins](your-places.md) also appear in `visitedPlaceIds`,
appended in ordinal place ID order when absent from the declared list.
Profile PATCH changes declared visits only. This keeps PA3 data readable
and ensures the planner also sees check-ins for the trip's pinned release.
Check the token, then the JSON,
then the fields. Unknown fields are ignored. There is no endpoint for reading
another user's profile. A profile edit affects later runs, not a run that has
already started.

## 4. Validation and errors

Error types use `https://travel-planner.example/problems/` plus the slug in
section 3; `internal` (500) covers an unexpected failure. A 401 includes
`WWW-Authenticate: Bearer`. Only `validation` has `errors`, with one
`{pointer, detail}` for every invalid field:

| Pointer                | When                                                              |
| ---------------------- | ----------------------------------------------------------------- |
| `""`                   | The body is not an object, or has no recognized field.            |
| `/displayName`         | Not a string, or not 1-100 code points after trimming.            |
| `/interests`           | Not an array, or more than 20 entries.                            |
| `/interests/{i}`       | Not a string, wrong length, or equal to an earlier entry.         |
| `/visitedPlaceIds`     | Not an array, or more than 150 entries.                           |
| `/visitedPlaceIds/{i}` | Not a place ID in the active release, or equal to an earlier one. |

Text is trimmed and normalized to NFC before it is compared, stored and
returned. Control character U+0000 and unpaired surrogates are invalid,
because the database cannot store them. Lists keep the order they were sent in.

## 5. Examples and test data

`PATCH /v1/me` with `{"interests": [" history ", "street food"]}` returns 200:

```json
{
  "id": 1,
  "displayName": "Member 1",
  "interests": ["history", "street food"],
  "visitedPlaceIds": ["p001"]
}
```

`{"visitedPlaceIds": ["p001", "p001"]}` returns 400 `validation` with the
pointer `/visitedPlaceIds/1`.

`createApp()` starts with these profiles. The active release is the published
catalog, as release 1.

| Token    | `id` | `displayName` | `interests`           | `visitedPlaceIds` |
| -------- | ---- | ------------- | --------------------- | ----------------- |
| `user-1` | 1    | Member 1      | `["history", "cafe"]` | `["p001"]`        |
| `user-2` | 2    | Member 2      | `["food"]`            | `[]`              |
| `user-3` | 3    | Member 3      | `[]`                  | `[]`              |
| `user-4` | 4    | Business      | `[]`                  | `[]`              |
| `user-5` | 5    | Admin         | `[]`                  | `[]`              |

## 6. Account roles (PA#5 B1)

Posts and moderation need a trusted account role independent of group
ownership. To preserve the PA#3 profile response, the web reads the role
from a separate resource. `GET /v1/me/role` returns 200, application/json,
with exactly one field, for example `{"role":"member"}`. Missing or invalid
bearer credentials receive the same 401 problem as GET /v1/me.

The server looks up the authenticated user's account role in PostgreSQL.
Existing and newly registered accounts are members unless provisioned as
`business` or `admin` by the database operator. The API login has read-only
access to role assignments. Profile PATCH keeps its existing unknown-field
semantics for `role`. No HTTP endpoint assigns roles. Group ownership and
ops access remain separate permissions. Roles are never part of tool inputs.

In the isolated test fixtures users 1–3 are members, user 4 is business
and user 5 is admin. Production uses dedicated Supabase marking accounts.
Migration 005_account_roles.sql follows 004_planning.sql.
