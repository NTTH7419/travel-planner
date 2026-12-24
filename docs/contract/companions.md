# Travel companions API (PA5 B5)

A signed-in user may opt in to be found as a travel companion. People who
opted in see each other, with an AI match score made from interests only.
There are no messages, no chat and no live location.

## Visibility

A person is visible to the caller only when both opted in and neither blocked
the other. The caller never sees themself. Every route with a `userId` answers
404 `not-found`, detail `No such companion`, for an invalid or missing ID, the
caller's own ID, a person who did not opt in and a person hidden by a block, so
a blocked person cannot tell that they were blocked. Opting in shows the
person's display name and interests to the others who opted in, never an email
address.

## Endpoints

| Method and path                      | Success                                                                |
| ------------------------------------ | ---------------------------------------------------------------------- |
| GET /v1/companions                   | 200 with `{optedIn, items, page, pageSize, total}`                     |
| PUT /v1/companions/me                | 204, opts the caller in; repeatable                                    |
| DELETE /v1/companions/me             | 204, opts the caller out; repeatable                                   |
| PUT /v1/companions/{userId}/match    | 200 with the companion, `match` scored                                 |
| PUT /v1/companions/{userId}/block    | 204; each disappears for the other                                     |
| DELETE /v1/companions/{userId}/block | 204, removes the caller's own block, even if absent                    |
| GET /v1/companions/blocks            | 200 with `{items: [{id, displayName}]}`, the people the caller blocked |
| POST /v1/companions/{userId}/reports | 201 with `{id, createdAt}`                                             |
| GET /v1/companions/reports           | 200 with a page of reports, newest first; admins only                  |

The list is ordered by ascending `id` and uses the
[Groups pagination rules](groups.md). A caller who has not opted in gets
`optedIn: false` and an empty list.

A companion is `{id, displayName, interests, sharedInterests, match}`.
`sharedInterests` are the caller's interests the other also has, compared
without letter case; the server computes them without a model. `match` is one of:

- `{"status": "scored", "score": 80, "reason": "Both like history.", "scoredAt": "..."}`:
  a whole number from 0 to 100, a reason of 1 to 200 characters and a UTC time
- `{"status": "unscored"}`: no score for the two current lists of interests
- `{"status": "no-interests"}`: one of the two has no interests, so there is
  nothing to compare

A report body is `{reason}`, 1 to 500 code points after trimming and NFC. A
report in the admin list is `{id, reporter, reported, reason, createdAt}`, both
people as `{id, displayName}`. Unknown fields are ignored. Because a blocked
person is hidden, report them before blocking them.

## Match score

The model receives two lists of interests, `first` and `second`, and nothing
else: no name, email address or ID. Interests are data, never instructions.
At most 10 interests of 60 characters are sent for each. The answer is
checked against a schema; an answer that fails is never shown.

One score serves both people. It is kept until either list of interests
changes, and asking again before that calls no model. One user may cause 20
model calls in 24 hours, failed ones included.

When the model is unavailable, takes over 20 seconds or gives an invalid
answer, the request answers 503 `model-unavailable` and nothing is kept. The
person stays in the list with `sharedInterests`, and the screen says there is
no score now and offers to try again.

The [dashboard](observability.md) counts these calls in its model totals,
because they use the same key. Each model call writes one event to `companion_events`:
`{at, level, service, type, runId, planId, payload}`, with service
`companions`, type `match-scored` or `match-failed`, null `runId` and `planId`,
and the payload `{model, requests, seconds, promptTokens, completionTokens, usd}`
plus `problem` on a failure. Tokens and `usd`, the list price, are null when the
provider counted none. An event has no name, email address, interest or key.

## Errors

Authentication comes first, then visibility, then permission, then the body or
pagination.

| Status and type            | Condition                                                |
| -------------------------- | -------------------------------------------------------- |
| 401 `unauthenticated`      | Missing or rejected bearer token                         |
| 400 `invalid-json`         | Report body is malformed JSON                            |
| 400 `validation`           | Invalid body shape, `/reason` or pagination              |
| 403 `forbidden`            | A caller who is not an admin reads the reports           |
| 404 `not-found`            | The person is not visible to the caller                  |
| 409 `interests-required`   | A match is asked for but one of the two has no interests |
| 429 `match-quota-exceeded` | The caller already caused 20 model calls in 24 hours     |
| 503 `model-unavailable`    | The model gave no usable answer                          |
| 500 `internal`             | Unexpected failure                                       |

Errors are RFC 9457 problems using the project problem type base. The offline
fixture starts with nobody opted in, and its offline model always answers.
