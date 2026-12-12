# Planning API contract version 1

PA#3 outline, 12 December 2026. Paths, statuses and the rules that protect the
two confirmations are fixed here; Product adds examples and test data in a
contract commit before the code.

**Reason:** [trips](trips.md) ends before planning and [Save v2](save-plan-v2.md)
starts from an existing draft. This contract covers the steps between them.

## 1. Flow

```
start a run -> proposal (proposed) -> user confirms -> proposal (confirmed)
            -> build -> private draft -> user reviews and edits -> Save v2
```

Nothing moves to the next step by itself. There is no endpoint that updates a
draft: the screen sends the edited schedule in the Save body.

Conventions, identifiers, money and time follow [trips](trips.md#1-conventions).
Responses use numeric user IDs, never run aliases.

## 2. Resources

**Run:** `{id, tripId, status, toolCalls, repairRounds, seconds, proposalId,
planId, warning, createdAt}`. Status is `proposing`, `proposed`, `building`,
`finished` or `interrupted`. `proposalId`, `planId` and `warning` are nullable.

**Proposal:** `{id, runId, tripId, status, places, dayFrame, warning, createdAt,
confirmedAt}`. Status is `proposed` or `confirmed`.

- `places` holds 8-12 entries `{placeId, selection, scores}`, best first.
  `selection` is `keep`, `pin` or `remove`, and starts as `keep`.
- `scores` has one `{userId, score, reason}` for each participant. The score
  is an integer from 0 to 10 and the reason is one sentence.
- `dayFrame` has one `{date, blocks}` for each requested date, with blocks
  `{start, end, activity}` in local time. It is a suggestion, not a schedule.

**Plan:** PlanV2 from [Save v2](save-plan-v2.md#2-request-and-response). On a
draft, `savedAt` and `requestSnapshot` are null. `memberCosts` and `totalVnd`
come from `compute_cost`.

**Warning:** null or `{code, detail}`, with the codes in Save v2.

## 3. Who sees what

| Resource               | Its owner | Another group member | Anyone else |
| ---------------------- | --------- | -------------------- | ----------- |
| Run, proposal or draft | Allowed   | 404                  | 404         |
| Saved group plan       | Allowed   | Allowed              | 404         |
| Saved personal plan    | Allowed   | 404                  | 404         |

The owner is the user who started the run. A hidden resource answers exactly
like a missing one. An owner who has left the group gets 404 as well.

## 4. Endpoints

| Endpoint                                  | Success                            | Own errors                                                                                                                                          |
| ----------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/trips/{tripId}/runs`            | 201 `{run, proposal}`              | 409 `run-in-progress`, 409 `trip-in-past`, 409 `run-interrupted`, 429 `run-quota-exceeded`, 503 `weather-unavailable`, 503 `model-unavailable`      |
| `GET /v1/runs/{runId}`                    | 200 Run                            |                                                                                                                                                     |
| `GET /v1/proposals/{proposalId}`          | 200 Proposal                       |                                                                                                                                                     |
| `POST /v1/proposals/{proposalId}/confirm` | 200 Proposal                       | 400 `invalid-json`, 400 `validation`, 409 `proposal-confirmed`, 409 `stale-context`                                                                 |
| `POST /v1/proposals/{proposalId}/build`   | 201 `{run, plan}`                  | 409 `proposal-not-confirmed`, 409 `stale-context`, 409 `run-in-progress`, 409 `run-interrupted`, 503 `weather-unavailable`, 503 `model-unavailable` |
| `GET /v2/plans/{planId}`                  | 200 Plan                           |                                                                                                                                                     |
| `GET /v2/plans`                           | 200 page of the caller's own plans |                                                                                                                                                     |
| `GET /v2/groups/{groupId}/plans`          | 200 page of saved group plans      |                                                                                                                                                     |

Every endpoint can also answer 401 `unauthenticated` and 500 `internal`. Every
path with an ID can answer 404 `not-found`. Lists use the pagination of
[trips](trips.md#get-v1trips), and answer 400 `validation` to a bad page.

### Start a run

Any current member may start a run on a group trip. The server captures the
trip revision, participants, caps, total, dataset and current local date. It
takes nothing from the body. The request stays open while the agent works.

A user has at most one working run for a trip, and a daily limit of runs. The
limit's value is configuration.

### Confirm

Body: `{"choices": [{"placeId": "p001", "selection": "pin"}]}`. List every
proposed place exactly once. At least one place must stay for each requested
date. Sending the same choices again returns the confirmed proposal; different
choices get `proposal-confirmed`.

### Build

Only a confirmed proposal can be built. The draft contains every pinned place
and no removed place, and only its owner sees it. Building again returns the
same draft with 200 and does not call the model.

### Lists

`GET /v2/plans` returns the caller's drafts and saved plans. The group list
returns saved plans only. It never includes a draft, not even the caller's
own, and its `total` does not count drafts.

## 5. Limits

Tool calls, repair rounds and active time carry over from proposing to
building. Waiting for the user is not counted.

- A limit reached while building returns the best draft with a `warning`. It
  is still a private draft.
- A limit reached while proposing returns the proposal with a `warning`, if it
  already has 8 places.
- With nothing usable, the run becomes `interrupted` and the answer is
  `run-interrupted`. The user starts a new run; a retry never resets the
  counters of an old one.

## 6. New problem types

| Slug                     | Status | Title                      | Condition                                               |
| ------------------------ | ------ | -------------------------- | ------------------------------------------------------- |
| `run-in-progress`        | 409    | Run in progress            | The caller has a working run for this trip or proposal. |
| `run-interrupted`        | 409    | Run interrupted            | The run ended with nothing to review; start a new one.  |
| `trip-in-past`           | 409    | Trip date has passed       | A requested date is before the current local date.      |
| `proposal-confirmed`     | 409    | Proposal already confirmed | The choices differ from the confirmed ones.             |
| `proposal-not-confirmed` | 409    | Proposal not confirmed     | Build was called before confirmation 1.                 |
| `run-quota-exceeded`     | 429    | Too many runs              | The caller reached the daily limit of runs.             |
| `model-unavailable`      | 503    | Model unavailable          | The model provider failed; no draft was shared.         |

`stale-context` and `weather-unavailable` keep their meaning from
[Save v2](save-plan-v2.md#3-errors-and-deterministic-check-order).

Check in this order: token, visibility, body, state (409), quota (429), then
weather and the model.
