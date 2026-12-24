# Observability API contract version 1

PA#5, 23 December 2026. Written before the code.

**Reason:** PA#5 criterion 3 asks for the log lines of a run by one id, a trace
with every step, a dashboard, and an SLO with an alert. No earlier contract
covers them. This one only adds endpoints; none of the others changes.

Conventions, identifiers and problem details follow
[planning](planning.md). Times are UTC, ISO 8601.

## 1. Events

Every run keeps its events in order, across the propose, build and Save
requests. The id is the run's id.

| Type                 | Service     | Written when                                         |
| -------------------- | ----------- | ---------------------------------------------------- |
| `run-started`        | `api`       | a run starts                                         |
| `tool-call`          | `agent`     | a tool answered                                      |
| `model-call`         | `agent`     | the model answered, or its call failed               |
| `answer-refused`     | `agent`     | a model answer did not match its schema              |
| `order-from-ranking` | `agent`     | code ordered the places, as the model gave no order  |
| `proposal-ready`     | `api`       | the proposal is stored                               |
| `proposal-confirmed` | `api`       | the user confirmed the places                        |
| `build-started`      | `api`       | the build starts                                     |
| `repair-round`       | `agent`     | a repair round starts, with the codes that caused it |
| `draft-ready`        | `api`       | the private draft is stored                          |
| `run-interrupted`    | `api`       | the run ended with nothing to review                 |
| `save-validated`     | `validator` | Save ran the validator in the backend, passed or not |
| `plan-saved`         | `api`       | the plan was saved                                   |
| `problem-reported`   | `api`       | a member reported a stop of the plan                 |

`problem-reported` was added on 24 December 2026 with
[schedules](schedules.md#4-reports).

Runs from before this contract lack some of these events and durations; a
missing duration is `null`, never 0.

**Privacy.** No answer in this contract holds a prompt, a model's answer, an
interest, a score, a stop of a schedule, a name, an email address or a key. Text that comes from a
provider or a schema is cut to 300 characters, with anything shaped like an
email address or a key replaced by `[removed]`, and place ids by `[place]`.

## 2. Who sees what

- **Trace and logs of a run:** the run's owner; every member who can see the
  run's plan, so after Save the group; and an ops viewer.
- **Dashboard and SLO status:** anyone, without an account. They hold totals,
  and the ids, times and outcomes of the latest runs: nothing about a person,
  a trip or a place.

Ops viewers are the user ids in the server setting `OPS_VIEWER_IDS`. Anyone
else who asks for a run gets 404 `not-found`, the same answer as for a run that does not exist.

## 3. Endpoints

| Endpoint                          | Success       | Own errors                                 |
| --------------------------------- | ------------- | ------------------------------------------ |
| `GET /v1/runs/{runId}/trace`      | 200 Trace     | 404 `not-found`                            |
| `GET /v1/runs/{runId}/logs`       | 200 log lines | 404 `not-found`                            |
| `GET /v1/ops/dashboard`           | 200 Dashboard | none                                       |
| `GET /v1/slo`                     | 200 SLO       | 400 `validation`                           |
| `GET /v1/trips/{tripId}/forecast` | 200 Forecast  | 404 `not-found`, 503 `weather-unavailable` |

All but the dashboard and the SLO answer 401 `unauthenticated` without a token.

### Trace

`{runId, tripId, planId, status, startedAt, toolCalls, repairRounds, seconds,
warning, model, steps}`.

- `model` is `{calls, promptTokens, completionTokens, costUsd}`.
- `steps` is in order. A step is `{at, kind, name, durationMs, ok, detail,
model}`. `kind` is `tool`, `model`, `repair`, `validator` or `event`.
- For a tool, `ok` says whether the tool accepted the structure of its call.
  For a model call, whether the provider answered. For the validator, whether
  the schedule passed. Otherwise it is `null`.
- `model` on a step is `null`, or `{name, promptTokens, completionTokens,
costUsd, finishReason, requests}` with nulls for what the provider did not
  say. `requests` counts the retries inside the call.

### Logs

`{items}`, each `{time, level, service, runId, planId, type, message}`. `level`
is `info`, `warn` or `error`.

### Dashboard

The last 7 days, `{from, to, runs, plansPerHour, planSeconds, toolCalls,
repairRounds, validator, stopped, model, slo, recentRuns}`. Runs count by when
they started, and calls and Saves by when they happened. Runs refused by the
daily quota are left out. The answer may be 15 seconds old.

- `plansPerHour` lists each hour with a finished plan, by the hour its run
  started.
- `planSeconds` is `{count, p50, p90}` of active agent time over finished runs,
  by nearest rank, or nulls with none.
- `stopped` is `{toolLimit, timeLimit, repairLimit, other}`.
- `validator` counts the refused Saves and their violations by code.
- `model.costUsd` is the list price of the counted tokens. `model.billedVnd`
  and `model.capVnd` are 0: the key has no billing account. What can run out is
  the free quota, so `requestsLastDay` stands against `freeRequestsPerDay`.

### SLO

90% of plans are returned within 60 seconds of agent time, over 7 days:
`{target, withinSeconds, windowDays, ended, good, ratio, status, lastMissAt,
checkedAt}`.

- A run counts once it has ended: finished, or interrupted. It is good when it
  finished within the limit. A run whose request died reads as interrupted once
  its lease expires, here, on the dashboard and in its trace. A run
  refused by the daily quota never started work and does not count, nor does
  one still waiting for the user.
- `status` is `ok`, `breached`, or `no-data` with fewer than 3 ended runs.
- The answer may be 15 seconds old.
- `?withinSeconds=` takes a whole number from 1 to 60, to rehearse the alert
  with a tighter limit on the same real runs.

### Forecast

`{days}`, each `{date, holiday, inForecast, rainyHours}`: the holiday's name or
null, whether the date is within the 7-day forecast, and the local hours with a
chance of rain above 60%, when the validator refuses an outdoor stop. Whoever
can see the trip can read it.
