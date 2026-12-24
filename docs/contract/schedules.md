# Schedules API contract version 1

PA#5, 24 December 2026. Written before the code.

**Reason:** PA#5 asks for a manual mode, editing a saved schedule together,
reports of a problem with a stop, and the time each mode takes read from our
own events. [Save v2](save-plan-v2.md) covers Save itself, including who may
edit a saved plan. This contract covers what comes before and after it.

Conventions, identifiers, money and time follow [trips](trips.md#1-conventions).

## 1. Endpoints

| Endpoint                           | Success            | Own errors                                                                          |
| ---------------------------------- | ------------------ | ----------------------------------------------------------------------------------- |
| `POST /v2/trips/{tripId}/plans`    | 201 PlanV2         | 409 `trip-in-past`                                                                  |
| `GET /v2/plans/{planId}/events`    | 200 `{items}`      |                                                                                     |
| `POST /v2/plans/{planId}/reports`  | 201 Report         | 400 `invalid-json`, 400 `validation`, 409 `plan-not-saved`, 409 `revision-conflict` |
| `GET /v2/plans/{planId}/reports`   | 200 page of Report | 400 `validation` for a bad page                                                     |
| `GET /v2/groups/{groupId}/reports` | 200 page of Report | 400 `validation` for a bad page                                                     |

Every endpoint can also answer 401 `unauthenticated`, 404 `not-found` and 500
`internal`. Lists use the pagination of [trips](trips.md#get-v1trips). A plan
the caller cannot see answers exactly like one that does not exist.

## 2. Manual mode

`POST /v2/trips/{tripId}/plans` has no body. Whoever sees the trip may call
it, and owns the plan it creates: a private draft with no stops, to fill in on
the screen and send to Save v2. It starts no run, calls no model and does not
count towards the daily limit of runs.

The server records the trip's revision, dataset and participants with the
plan. They are not in the answer. Save compares them with the trip, as it does
for a run, and answers `stale-context` when they differ.

A manual plan has no proposal, so Save has no pinned or removed places to
check. Every other rule applies to it, and Save works out its costs.

`POST /v2/trips/100/plans` as `user-1` answers:

```json
{
  "id": 1,
  "tripId": 100,
  "ownerId": 1,
  "datasetVersionId": 1,
  "mode": "manual",
  "proposalId": null,
  "tripRevision": 2,
  "status": "draft",
  "revision": 0,
  "savedAt": null,
  "updatedBy": null,
  "requestSnapshot": null,
  "stops": [],
  "memberCosts": [
    { "userId": 1, "costVnd": 0 },
    { "userId": 2, "costVnd": 0 }
  ],
  "totalVnd": 0,
  "warning": null
}
```

## 3. Plan events

How long each mode takes is read from these events. They are kept by the
server, in the order they happened.

| Type               | Written when                                      | Payload                                  |
| ------------------ | ------------------------------------------------- | ---------------------------------------- |
| `request-opened`   | an agent run starts, or a manual draft is created | `{mode, tripId}`                         |
| `save-refused`     | the validator refused a Save                      | `{mode, codes}`                          |
| `save-accepted`    | a Save was stored; a replay writes nothing        | `{mode, revision, edits}`                |
| `problem-reported` | a member reported a stop                          | `{reportId, planRevision, stop, reason}` |

An event is `{at, level, service, type, runId, planId, payload}`. `level` is
`warn` for `save-refused` and `info` otherwise; `service` is `api`. An agent
run opens before its plan exists, so that event has a `runId` and a null
`planId`. A manual plan's events have a null `runId`.

`edits` counts how the saved stops differ from the plan's stops before this
Save: one for each stop added, removed or moved in time, and one for each stop
whose items changed. It is a net difference, not a count of clicks. On the
first Save of an agent plan it is what the user changed in the draft.

`GET /v2/plans/{planId}/events` lists the events of the plan and of its run,
to everyone who can see the plan and to the ops viewers of
[observability](observability.md#2-who-sees-what). No event holds a name, an
email address, a place, a price or the note of a report.

```json
{
  "at": "2026-12-14T03:02:10.000Z",
  "level": "info",
  "service": "api",
  "type": "save-accepted",
  "runId": 1,
  "planId": 1,
  "payload": { "mode": "agent", "revision": 1, "edits": 2 }
}
```

## 4. Reports

Whoever sees a saved plan may report one of its stops and read its reports.
The group list holds the reports on the group's plans, for its members. Both
lists are newest first.

The body is `{revision, stop, reason, note}`:

| Field      | Rule                                                               |
| ---------- | ------------------------------------------------------------------ |
| `revision` | Whole number from 0: the plan's revision the caller is looking at. |
| `stop`     | Index in `stops` of that revision.                                 |
| `reason`   | `closed`, `wrong-price`, `too-far` or `not-a-fit`.                 |
| `note`     | Optional. Null, or 1 to 500 characters after trimming.             |

If the plan changed since that revision, the answer is `revision-conflict`, so
a report never names another stop than the one the caller saw.

A Report is `{id, planId, planRevision, stop, placeId, startsAt, reason, note,
reporterId, createdAt, runId}`. `runId` is the run that made the plan, for the
link to its [trace](observability.md#trace), and null for a manual plan. The
report is also a `problem-reported` event of the run and of the plan.

```json
{
  "id": 1,
  "planId": 1,
  "planRevision": 1,
  "stop": 0,
  "placeId": "p003",
  "startsAt": "2026-12-15T02:30:00.000Z",
  "reason": "closed",
  "note": "The gate was shut at 10:00.",
  "reporterId": 2,
  "createdAt": "2026-12-15T03:05:00.000Z",
  "runId": 1
}
```

Check in this order: token, JSON, visibility, saved plan, body, revision,
range of `stop`.

## 5. New problem type

| Slug             | Status | Title              | Condition                            |
| ---------------- | ------ | ------------------ | ------------------------------------ |
| `plan-not-saved` | 409    | Plan not saved yet | The owner reports a stop of a draft. |

`revision-conflict` is defined by [Save v2](save-plan-v2.md#3-errors-and-deterministic-check-order).
