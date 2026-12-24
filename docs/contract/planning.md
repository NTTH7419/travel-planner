# Planning API contract version 1

PA#3 outline, 12 December 2026. Paths, statuses and the rules that protect the
two confirmations are fixed here. Examples and test data added 15 December
2026 in section 7, before the code; no rule above changed.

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

A plan made by hand has no run or proposal: see
[schedules](schedules.md#2-manual-mode).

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

## 7. Examples and test data

### Test data

Contract tests use only `createApp()` and `app.inject`, with no network,
database or real model.

- **Clock.** Tests pass `now: () => new Date("2026-12-14T03:00:00.000Z")`,
  10:00 local, so `asOf` is `2026-12-14` and the forecast window is 14 to 20
  December. The published `data/weather.json` covers it.
- **People.** The seeded tokens `user-1`, `user-2` and `user-3`. Group 1 has
  users 1 (cap 400,000) and 2 (cap 600,000) and a total of 2,000,000. User 3
  is not a member. In a run on a group 1 trip, user 1 is `m1` and user 2 is
  `m2`, whoever starts the run.
- **Trip.** Seeded trip 100 is dated 12 December, outside the forecast. Tests
  first send, as `user-1`, `PATCH /v1/trips/100` with
  `{"days":[{"date":"2026-12-15","startTime":"09:00","endTime":"20:00","startPlaceId":"p017"}]}`.
  The trip is then at revision 2.
- **Agent.** By default `createApp()` runs the real agent with an offline
  model that gives fixed answers, and the weather file in `data/`. Its
  proposal is not specified, so tests read the places from the response.
  `createApp()` also accepts an `agent` (the `Agent` interface of
  `src/agent/agent.ts`), for a fake that reaches a limit or stops, and
  `runsPerDay`, the daily limit of runs per user, which defaults to 10.

### Start a run

`POST /v1/trips/100/runs` as `user-1`, with no body. Answer `201`:

```json
{
  "run": {
    "id": 1,
    "tripId": 100,
    "status": "proposed",
    "toolCalls": 4,
    "repairRounds": 0,
    "seconds": 9.2,
    "proposalId": 1,
    "planId": null,
    "warning": null,
    "createdAt": "2026-12-14T03:00:00.000Z"
  },
  "proposal": {
    "id": 1,
    "runId": 1,
    "tripId": 100,
    "status": "proposed",
    "places": [
      {
        "placeId": "p003",
        "selection": "keep",
        "scores": [
          {
            "userId": 1,
            "score": 10,
            "reason": "A fine arts museum matches art directly."
          },
          { "userId": 2, "score": 3, "reason": "There is no food here." }
        ]
      },
      {
        "placeId": "p054",
        "selection": "keep",
        "scores": [
          { "userId": 1, "score": 3, "reason": "There is no art here." },
          {
            "userId": 2,
            "score": 1,
            "reason": "There is no food here."
          }
        ]
      }
    ],
    "dayFrame": [
      {
        "date": "2026-12-15",
        "blocks": [
          { "start": "09:00", "end": "11:30", "activity": "Museum" },
          { "start": "11:30", "end": "13:00", "activity": "Lunch" },
          {
            "start": "13:00",
            "end": "16:30",
            "activity": "Gallery and coffee"
          },
          { "start": "16:30", "end": "20:00", "activity": "Shopping" }
        ]
      }
    ],
    "warning": null,
    "createdAt": "2026-12-14T03:00:00.000Z",
    "confirmedAt": null
  }
}
```

The example shows 2 of the places to keep it short; a real answer has 8 to 12. The places in this section are those of dev request d03, which proposes
p003, p095, p067, p063, p139, p001, p097, p077 and p054.

### Confirm

`POST /v1/proposals/1/confirm` as `user-1`. Every proposed place appears
once. Here p063 is pinned, p054 is removed, and the rest are kept:

```json
{
  "choices": [
    { "placeId": "p003", "selection": "keep" },
    { "placeId": "p095", "selection": "keep" },
    { "placeId": "p067", "selection": "keep" },
    { "placeId": "p063", "selection": "pin" },
    { "placeId": "p139", "selection": "keep" },
    { "placeId": "p001", "selection": "keep" },
    { "placeId": "p097", "selection": "keep" },
    { "placeId": "p077", "selection": "keep" },
    { "placeId": "p054", "selection": "remove" }
  ]
}
```

Answer `200` with the proposal, `status: "confirmed"`, these selections and
`confirmedAt` set.

### Build

`POST /v1/proposals/1/build` as `user-1`, with no body. Answer `201`:

```json
{
  "run": {
    "id": 1,
    "tripId": 100,
    "status": "finished",
    "toolCalls": 9,
    "repairRounds": 1,
    "seconds": 21.4,
    "proposalId": 1,
    "planId": 1,
    "warning": null,
    "createdAt": "2026-12-14T03:00:00.000Z"
  },
  "plan": {
    "id": 1,
    "tripId": 100,
    "ownerId": 1,
    "datasetVersionId": 1,
    "mode": "agent",
    "proposalId": 1,
    "tripRevision": 2,
    "status": "draft",
    "revision": 0,
    "savedAt": null,
    "updatedBy": null,
    "requestSnapshot": null,
    "stops": [
      {
        "placeId": "p003",
        "startsAt": "2026-12-15T02:30:00.000Z",
        "endsAt": "2026-12-15T04:00:00.000Z",
        "items": [
          {
            "itemId": "p003-m1",
            "qty": 1,
            "forUserIds": [1, 2],
            "priceVnd": 60000
          }
        ]
      },
      {
        "placeId": "p095",
        "startsAt": "2026-12-15T04:45:00.000Z",
        "endsAt": "2026-12-15T05:45:00.000Z",
        "items": [
          {
            "itemId": "p095-m1",
            "qty": 1,
            "forUserIds": [1],
            "priceVnd": 85000
          },
          {
            "itemId": "p095-m2",
            "qty": 1,
            "forUserIds": [2],
            "priceVnd": 95000
          }
        ]
      },
      {
        "placeId": "p063",
        "startsAt": "2026-12-15T06:30:00.000Z",
        "endsAt": "2026-12-15T08:00:00.000Z",
        "items": [
          { "itemId": "p063-m1", "qty": 1, "forUserIds": [1, 2], "priceVnd": 0 }
        ]
      },
      {
        "placeId": "p139",
        "startsAt": "2026-12-15T08:30:00.000Z",
        "endsAt": "2026-12-15T09:30:00.000Z",
        "items": [
          {
            "itemId": "p139-m1",
            "qty": 1,
            "forUserIds": [1, 2],
            "priceVnd": 40000
          }
        ]
      },
      {
        "placeId": "p067",
        "startsAt": "2026-12-15T10:00:00.000Z",
        "endsAt": "2026-12-15T11:30:00.000Z",
        "items": [
          { "itemId": "p067-m1", "qty": 1, "forUserIds": [1, 2], "priceVnd": 0 }
        ]
      }
    ],
    "memberCosts": [
      { "userId": 1, "costVnd": 185000 },
      { "userId": 2, "costVnd": 195000 }
    ],
    "totalVnd": 380000,
    "warning": null
  }
}
```

Local times are 09:30-11:00, 11:45-12:45, 13:30-15:00, 15:30-16:30 and
17:00-18:30. User 1 spends 60,000 + 85,000 + 40,000 = 185,000 and user 2
spends 60,000 + 95,000 + 40,000 = 195,000. The pinned p063 is in and the
removed p054 is not. A limit reached while building gives the same answer
with a `warning` such as
`{"code": "time-limit", "detail": "The agent ran out of time, so this is its best draft so far."}`,
and the plan is still a draft.

The owner then reviews and edits the schedule on the screen and sends it to
[Save v2](save-plan-v2.md#post-v2plansplanidsave) with an `Idempotency-Key`.

### Acceptance cases

Each case starts from the test data above. "Hidden" means `404` with type
`not-found`, exactly as for an ID that does not exist.

| Case                                                           | Required outcome                                                     |
| -------------------------------------------------------------- | -------------------------------------------------------------------- |
| Any planning endpoint with no token                            | 401 `unauthenticated`                                                |
| `user-2` starts a run on trip 100                              | 201; user 2 owns the run, and user 1 is still `m1`                   |
| `user-3` starts a run on trip 100                              | Hidden                                                               |
| A second run by the same user on trip 100 while one is working | 409 `run-in-progress`                                                |
| A run with the clock at `2026-12-16T03:00:00.000Z`             | 409 `trip-in-past`                                                   |
| The next run after `runsPerDay` runs on the same local date    | 429 `run-quota-exceeded`                                             |
| The agent stops with nothing to review                         | 409 `run-interrupted`; the run is `interrupted`                      |
| `user-2` reads run 1, proposal 1 or plan 1 of `user-1`         | Hidden, also after build                                             |
| `user-2` confirms or builds proposal 1                         | Hidden                                                               |
| Confirm with a place missing, repeated or not proposed         | 400 `validation`                                                     |
| Confirm that removes every place                               | 400 `validation`                                                     |
| Confirm again with the same choices                            | 200, the same confirmed proposal                                     |
| Confirm again with other choices                               | 409 `proposal-confirmed`                                             |
| Build before confirm                                           | 409 `proposal-not-confirmed`                                         |
| Build after confirm                                            | 201; every pinned place is in, every removed place is out            |
| Build again                                                    | 200, the same draft, and the agent is not called                     |
| Confirm or build after `PATCH /v1/trips/100` changes the trip  | 409 `stale-context`                                                  |
| `GET /v2/plans` as `user-1` after build                        | The draft is listed                                                  |
| `GET /v2/groups/1/plans` as `user-1` or `user-2` after build   | `items: []` and `total: 0`                                           |
| The same list after `user-1` saves plan 1                      | One plan for both users; saving again with a new key still lists one |
| `GET /v2/plans/1` as `user-2` after Save                       | 200, the saved plan                                                  |
| `GET /v2/groups/1/plans` as `user-3`                           | Hidden                                                               |
