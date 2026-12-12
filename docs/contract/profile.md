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

The fixed tokens `user-1` to `user-3` exist only in `createApp()`'s default
test setup. The deployment must refuse them with `401`.

## 2. Resource

| Field             | Rule                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `id`              | Numeric user ID, read-only.                                                               |
| `displayName`     | 1-100 code points after trimming and NFC. A new user gets `User {id}`, never their email. |
| `interests`       | Up to 20 distinct strings of 1-100 code points after trimming; may be empty.              |
| `visitedPlaceIds` | Up to 150 distinct published place IDs in the active release; may be empty.               |

Interests are free text, as in the eval requests. They are untrusted data for
the model and never instructions. The API never returns an email address, and
neither a name nor an email address reaches the model.

## 3. Endpoints

| Endpoint       | Success                   | Errors                                                      |
| -------------- | ------------------------- | ----------------------------------------------------------- |
| `GET /v1/me`   | 200 with the resource     | 401 `unauthenticated`                                       |
| `PATCH /v1/me` | 200 with the new resource | 401 `unauthenticated`, 400 `invalid-json`, 400 `validation` |

PATCH needs at least one of `displayName`, `interests` and `visitedPlaceIds`.
Each supplied list replaces the whole list. Check the token, then the JSON,
then the fields. Unknown fields are ignored. There is no endpoint for reading
another user's profile. A profile edit affects later runs, not a run that has
already started.
