# Your places API (PA5 B3)

The account can bookmark places, check in, and review a place it checked in to.
PA3 stored an editable visited list, so a separate check-in record supplies the
review gate without treating an older profile entry as a check-in.

## Identity and catalog version

All routes require a bearer token. The server resolves the account from that
token. Bookmarks, check-ins and reviews use the exact published place ID
(for example, `p001`) and a dataset version. The optional
`datasetVersionId` query parameter uses the [Places API](places.md) rules.
Omit it for the active release. Place and release identifiers are case
sensitive where applicable. A record in one release does not apply to
another release. Bookmarks and individual check-ins belong to the caller.

## Endpoints

| Method and path | Success |
| --- | --- |
| GET /v1/me/places | 200 with the caller's collections |
| GET /v1/me/places/{placeId} | 200 with the caller's activity and the rating summary |
| PUT /v1/me/places/{placeId}/want-to-go | 204, bookmarks the place once |
| DELETE /v1/me/places/{placeId}/want-to-go | 204, removes the bookmark even if absent |
| PUT /v1/me/places/{placeId}/check-in | 200 with `{"checkedInAt":"2026-12-24T10:30:00.000Z"}` |
| PUT /v1/me/places/{placeId}/review | 200 with `{"stars":5}` |

The collection response is `{datasetVersionId, wantToGo, checkIns}`. The
two lists are in ordinal place ID order. A bookmark is
`{id, name, lat, lon}`. A check-in has the same fields and `checkedInAt`.
Coordinates are the published WGS84 place coordinates used on the map.

The single-place response is
`{datasetVersionId, wantToGo, checkedInAt, myStars, rating}`.
`wantToGo` is a boolean. `checkedInAt` and `myStars` are null when absent.
`rating` is `{count, averageStars}`, for all saved reviews of that place
and release. The mean is numeric or null when count is zero.

Check-in records the server time of the first request for this place, account
and release. Retrying or submitting again returns that same UTC timestamp.
It is independent of bookmarking. A review body is a JSON object with an
integer `stars` from 1 through 5. A later review replaces the caller's stars.
Ratings and aggregates are kept outside the planning context and agent tools.

The fixture starts with no bookmarks, check-ins or ratings. PA3 profile
fixtures may already contain visited place IDs.

## Errors and order

Authenticate first, then resolve the version and place, then parse and validate
the review body, then require the caller's check-in. Errors are RFC 9457
problems using the project type base.

| Status and type | Condition |
| --- | --- |
| 401 `unauthenticated` | Missing or rejected token |
| 400 `invalid-json` | Review body has invalid JSON |
| 400 `validation` | Invalid version query or review fields, with `/stars` for absent or invalid stars |
| 404 `not-found` | Requested release is missing or unpublished, or the place is absent in it |
| 409 `check-in-required` | Valid review submitted before the caller's check-in for that place and release |
| 500 `internal` | Active catalog missing or unexpected failure |

Unknown request fields convey no authority. A check-in by another account,
a check-in in another release or an editable profile visit cannot qualify a
review.
