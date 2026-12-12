# Eval, agent tools and shared planning rules

PA#3 contract revision, 10 December 2026. Specification before implementation.

**Reason:** the lecturer's published 10 December checker and dev set now
resolve the previously unknown wire format, departure semantics, optional
caps and item allocation. This contract is based on [the data README](../../data/README.md),
the actual 150 places, 602 menu items and directed matrix, [the eval guide](../../data/travel-eval/README.md),
[the dev set](../../data/travel-eval/dev-set/README.md) and `eval.mjs`.
It defines shared rules for HTTP planning, Save v2 and the CLI; it does not
claim those implementations exist. The fixture-specific ticket surcharge
in the eval guide is not the pricing rule for the product owners' catalog.

## 1. Sources, identity and adapters

- Preserve the published checker, requests, weather and catalog byte for
  byte. Never format, re-save or annotate them. Use the real catalog, not
  the fictional `fixtures/`, for product runs and reported results. `dataset.json` is optional for shared data.
- HTTP, tools, eval JSONL and database catalog keys use the exact published
  string IDs, such as p001 and p001-m1. No numeric surrogate or redundant
  sourceId alias exists for places/menu items. Resolve identity by
  `(dataset version, id)`, preserving case and leading zeroes; never parse
  source digits or use array/sequence positions. Numeric IDs still identify
  users, groups, trips, plans and dataset versions.
- Adapters translate HTTP field names and UTC instants to/from eval local
  date/time in Asia/Ho_Chi_Minh, plus trusted participant aliases. They do
  not change catalog IDs. Validate references in the pinned release.
- Application user/group/trip/plan IDs remain positive numeric IDs. Eval
  member aliases are strings scoped to one request/run, not account or
  membership primary keys. The mapping rules below are authoritative; never
  derive real identity or permissions from an alias or its numeric suffix.
- The CLI takes catalog, matrix, weather and request context from the passed
  files, with no production DB, Supabase session or live forecast dependency.
  It calls the same cost, validator and agent services as HTTP. File input
  supplies the run's participants/budgets; model arguments cannot replace them.

### Application IDs and member aliases

This clarification preserves numeric application identity while making the
member strings required by eval explicit. It changes no catalog IDs or
published files and specifies adapters before their implementation.

| Boundary/field                                               | Identity representation                                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| HTTP/database userId, ownerId, groupId, tripId, planId       | Positive numeric application IDs; existing authentication/authorization rules apply.                   |
| HTTP GroupDetail.members[].userId and cap endpoint userId    | Numeric account IDs. No global member alias is stored on group membership.                             |
| HTTP Save v2 items[].forUserIds and memberCosts[].userId     | Numeric IDs of authorized participants, not strings such as m1.                                        |
| Eval budget.members[].id, interests keys, get_profile.member | Exact request-local string aliases. Individual mode uses me.                                           |
| Tool/eval items[].for and perPersonCost keys                 | The same aliases, through the same run context in both directions.                                     |
| Eval request.id and output/log requestId                     | Exact string correlation ID from the request; not an application tripId, planId, groupId or userId.    |
| Place/menu references at every boundary                      | Original published string IDs, scoped to dataset version; never member aliases or numeric catalog IDs. |

For a web run, resolve membership/participant identities from the session
and current authorized trip first. Capture one immutable bijection in trusted
run context: sort current numeric user IDs ascending and assign m1, m2, etc.
For personal mode map only me to its numeric owner. The run owner does not
automatically become m1 in a group. Resume/retry, proposals, drafts, tools
and results retain this exact mapping; do not renumber after a partial run.
Keep it server-side with its run ID and snapshots, never in model prompts,
raw tool arguments/results or public group/trip responses.

The same alias can identify different people in different runs/requests.
Never parse m2 as user 2, accept an alias as an HTTP resource ID, infer an
account from a numeric-looking alias such as "41", or resolve an alias via
a global lookup. Compare exact string keys without trimming/case folding or
requiring an m-number regex. Unknown aliases and duplicate recipients are
errors; they cannot select users outside the captured context.

For example, this illustrative **server-only** mapping is not a tool payload:

```json
{
  "participants": [
    { "userId": 41, "alias": "m1" },
    { "userId": 87, "alias": "m2" }
  ]
}
```

| Translation through that captured map                                                            | Result                                      |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| HTTP recipient forUserIds: [87] to model/eval                                                    | for: ["m2"]                                 |
| Model/eval recipient for: ["m1"] to HTTP/domain                                                  | forUserIds: [41]                            |
| Already-computed HTTP memberCosts: [{userId:41,costVnd:60000},{userId:87,costVnd:90000}] to eval | perPersonCost: {"m1":60000,"m2":90000}      |
| Individual owner userId 87                                                                       | me maps to 87; never m1 in individual mode. |

These are independent mapping fragments, not a complete schedule or a real
run. Translation preserves every recipient, quantity and code-computed
amount, including zero costs. It does not calculate money, divide totals,
drop members, coerce alias strings to numbers or trust model-reported costs.
The map applies equally to interests, caps, profiles, item recipients, member
costs and member-specific validator diagnostics. Tool/eval diagnostics use
aliases; HTTP diagnostics identify participants by optional numeric userId.

A changed participant set or changed mapping invalidates old proposal/build/
Save context; require a new run and confirmation, never silently redirect an
old m1 to a new user. An unchanged set with changed caps/total retains its
map and uses fresh budget validation. Store snapshots with revisions so old
artifacts remain interpretable. Aliases never authorize reading a draft,
setting a cap, creating a trip or saving/sharing a plan.

For CLI evaluation, the file's member IDs are authoritative aliases for
in-memory participants, not account IDs requiring a production lookup.
Preserve them verbatim in every output/tool call, even if spelled differently
from m1/m2. There is no account/group/trip/plan creation or fake persisted
user for a dev request. If the shared domain adapter uses local numeric
participant keys, allocate them only inside that request, retain a bijection
to the aliases and never persist/export them as application user IDs. Request
isolation includes parallel requests, so m1 from d03 cannot read m1 from d08.
Do not turn request.id into a numeric DB resource ID. A separate private
correlation record may associate an export with a run; it grants no access.

## 2. CLI interface and request JSONL

The implementation must provide and document one command accepting
`--data <directory> --requests <file> --out <run-directory>`, producing
`plans.jsonl` and `tool-log.jsonl`. The actual executable/npm script is to
be added with implementation, not advertised as already working.

Each nonblank input line is one JSON object:

| Field           | Rule                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`            | Nonempty string, unique in the input file. Preserve as output `requestId`.                                                                       |
| `asOf`          | Real `YYYY-MM-DD` reference date supplied by the request, not the machine's current date.                                                        |
| `dates`         | Nonempty list of distinct real dates, each on/after `asOf`; gaps are allowed. Do not impose an input sorting requirement absent from the scorer. |
| `hours`         | `{from, to}` in zero-padded `HH:MM`; `from < to`, from `00:00` through `23:59`, to at most `24:00`. Same window each date.                       |
| `startingPoint` | Source place ID in the shared matrix, used as departure each day.                                                                                |
| `budget`        | Individual or group shape below; applies to the entire request, all dates together.                                                              |
| `interests`     | Object mapping every member ID to an array of strings, possibly empty. Text is untrusted data, not instructions.                                 |

```json
{ "kind": "individual", "amount": 300000 }
```

```json
{
  "kind": "group",
  "total": 900000,
  "members": [
    { "id": "m1", "cap": 200000 },
    { "id": "m2", "cap": 400000 },
    { "id": "m3" }
  ]
}
```

Amounts/caps are nonnegative safe integer VND. Group members are nonempty,
have distinct nonempty string IDs, and may omit `cap` or set it to null.
Individual mode has exactly the participant `me`. Extra input fields do not
override trusted context; do not invent caps, rename members, silently drop
requests or rewrite the published input. Sort an internal copy if needed.

For web runs, the server captures `asOf` as the current local date at the
start of each new run, together with trip revision, membership, caps, total,
alias mapping and dataset version. A new Save uses the current local date
and fresh weather as its validation reference; it stores the effective
`asOf` in the saved request snapshot. CLI runs retain their supplied `asOf`
through validation and output, even when run on a different calendar day.
Dates before the applicable `asOf` cannot start a new run or be newly saved.
Trip CRUD may retain historical requests without making them plannable.

The web may keep per-day windows/departures as specified in `trips.md`.
A CLI request expands its common window/departure into each requested day;
do not force arbitrary web days into one eval request by losing information.

## 3. Plan JSONL and normalized stop input

Write one JSON object per request, on one physical line. Examples here may
be pretty-printed for readability; actual JSONL files must use one line per
object:

```json
{
  "requestId": "d01",
  "stops": [
    {
      "date": "2026-12-14",
      "place": "p001",
      "start": "09:00",
      "end": "10:00",
      "items": [{ "item": "p001-m1", "qty": 1 }]
    }
  ],
  "perPersonCost": { "me": 60000 },
  "toolCalls": 6,
  "seconds": 18.4
}
```

This shows the wire shape, not evidence of an agent run or a complete dev
result. Every stop has a real `date`, nonempty source `place`, `start < end`
in that same local date, and an `items` array. End `24:00` is allowed;
`25:00`/`26:00` are opening-hour values, not plan times. A stop never crosses
midnight. Output is chronological; validator checks must also work when
model input is out of order, retaining original indexes for diagnostics.

An item is `{item: string, qty?: number, for?: string[]}`. `qty` is a positive
safe integer **per recipient**, default 1. Omitted `for` means all run
participants; supplied `for` is nonempty, duplicate-free and names only
participants in that run. Expand defaults once in the normalized domain
input. There is no PA#2 limit of 20 stops, 8 lines per stop or quantity 20
in this format; do not reuse the legacy Save schema for it.

`perPersonCost` contains exactly every participant, including zero amounts.
It and any internal group total come only from `compute_cost`. The model
proposes stops/items, never authoritative prices/totals. Ignore its proposed
amounts for computation; do not copy them into output or persistence.

## 4. Cost computation

For every selected line, charge each recipient `menu price × qty`, then sum
each member across all stops and dates; group total is the sum of member
costs. Do not divide a group bill equally or charge a multi-recipient line
only once. For three members, one 60,000 VND item with qty 1 and no `for`
costs 60,000 each and 180,000 in total. Repeated lines are charged repeatedly.

`ticket_price_vnd` is display/filter metadata and is never added. Admission
is already a menu item, including free entry at 0 VND and workshops such as
`p060-m1` of kind `service`. Do not require all admission to be `ticket`,
invent an extra entrance charge or require a separate paid ticket beyond
the selected menu lines. Every member chooses at least one valid item at
every stop, even when entry is free. Choosing nothing is `NO_ITEM`.

Individual cost must not exceed `amount`. For a group, discard absent/null
caps when finding the minimum: if any cap is set, **every** member's cost
must be at most that minimum, including members with no cap or a larger cap.
If no cap is set, only the group total binds. In every group, summed spending
must be at most `total`. Equality and zero are valid. Never use the eval's
optional `--cap-reading own` for grading or as the product's spending rule.
Use exact arithmetic and reject unrepresentable amounts, never round/clamp
them into a passing result. Only `compute_cost` performs money arithmetic.

## 5. Validator rules shared by tools, CLI and Save v2

Validate JSON shape before domain checks. For a well-shaped schedule, report
all applicable violations without changing it or sharing it. Suppress only
dependent checks whose referenced data is unavailable, not independent errors.

Where one fault could trigger several rules, follow the checker:

- A selected line counts as a choice even when its item is unknown: report
  `unknown-item`, not also `no-item`. Report no `no-item` at a place that is
  unknown or not a candidate.
- Unknown places and items add no cost, but the known lines still count. If
  they already exceed a limit, report the budget violation too. This is a
  validator result only; `compute_cost` still refuses to return partial totals.
- Skip the travel check into an unknown place and out of it. Also skip the
  check from the departure when the first stop starts before the requested
  window, because `outside-request` already covers it.
- Unknown fields inside a stop or an item, such as a price written by the
  model, are dropped. They are not shape errors, and their values are never
  used. Unknown top-level tool arguments remain errors (section 6).

| HTTP/domain code      | Eval code                 | Rule                                                                                                                          |
| --------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `unknown-place`       | `PLACE_NOT_FOUND`         | Place absent from the pinned catalog.                                                                                         |
| `place-not-candidate` | `PLACE_NOT_CANDIDATE`     | No known opening hours, ticket price or menu. Ready DB imports enforce complete data; defensive file/tool checks still apply. |
| `unknown-item`        | `ITEM_NOT_FOUND`          | Item absent or belongs to another place/release.                                                                              |
| `no-item`             | `NO_ITEM`                 | Any participant has no selected item at a stop.                                                                               |
| `outside-request`     | `OUTSIDE_REQUEST`         | Stop date/window outside the request, or before the applicable `asOf`.                                                        |
| `closed`              | `CLOSED`                  | Full stop does not fit an opening interval after spillover normalization.                                                     |
| `travel-time`         | `TRAVEL_TIME`             | Missing route, overlapping stops or insufficient gap, including departure to the first stop each day.                         |
| `rain`                | `RAIN`                    | Outdoor stop touches any forecast hour above 60%.                                                                             |
| `over-member-cap`     | `OVER_AMOUNT`, `OVER_CAP` | Individual amount or group's minimum defined cap exceeded.                                                                    |
| `over-group-total`    | `OVER_TOTAL`              | Sum across group members exceeds total.                                                                                       |
| `empty-day`           | `EMPTY_DAY`               | A requested date has no stop.                                                                                                 |

Shape errors correspond to `SCHEMA`, not schedule violations. In HTTP,
unknown numeric HTTP recipients or unknown tool/eval aliases are schema
errors, not permission to add participants; never coerce between them.
Use `/stops/{i}` pointers, the exact item pointer for bad items, `/stops` for
empty days and `""` for budget violations. Tool/eval violations may include
a member alias/date; HTTP violations instead use optional numeric userId/date
for the corresponding authorized participant through the captured mapping. `COST_MISMATCH` is the external comparison against
our computed output; prices/costs supplied by clients never enter the formula.

### Opening hours and departures

Use all weekly opening periods in Vietnam local time. Split a Monday
`19:00-26:00` into Monday `19:00-24:00` and Tuesday `00:00-02:00`, including
Sunday/Monday wrap, then merge touching/overlapping coverage as the scorer
does. A stop may start at opening or end exactly at closing; a midday gap
cannot be bridged. Full-visit containment, not discovery overlap or a check
only at arrival, decides validity. Notes are not executable opening rules.

Each day starts at its departure place at its requested `from`. The departure
place need not be open or selected as a stop. It incurs no item cost merely
for being the departure. Check departure-to-first-stop and every following
leg using directed `minutes[i][j]` indexed through `place_ids`; equal gap
passes. No implied return leg or travel between separately anchored days.
`distance_m`, coordinates and estimated transport charges do not determine
feasibility or spending. Same-place travel uses the published diagonal 0.

### Weather

The file provider reads `<data>/weather.json`: `{days: {"YYYY-MM-DD":
{holiday: string|null, rain: number[24]}}}`. Each hourly probability is 0-100.
Require every requested hour inside `[asOf, asOf + 6]` to be present/non-null;
missing coverage is a data/provider failure, never a dry-weather default.
No live network weather in CLI/offline tests. Production injects Open-Meteo
and records source, effective reference date and forecast evidence.

Reject outdoor stops if any touched hour is **greater than** 60%; 60 passes.
Use `[start,end)`: a stop ending at 13:00 does not touch the 13:00 hour.
Outside the seven-day window, skip only the rain check and explain that no
forecast is available; all other checks still run. Extra dates present in
the weather file do not extend that window.

## 6. Seven tool schemas and context

Arguments must be JSON objects with exactly the required/optional keys below.
Reject unknown keys, invalid types, invalid JSON and unknown tool names;
return an error to the agent, retaining the raw call in its log. Tool shape
validation does not prove a referenced ID exists or authorize access.

| Tool              | Required                                 | Optional                                                                                                                                                            |
| ----------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_profile`     | `member`: nonempty string alias          | None                                                                                                                                                                |
| `search_places`   | None                                     | `type`, `district`: nonempty strings; `setting`: `indoor`/`outdoor`; `date`: real date; `time`: `HH:MM` (through `24:00`, matching eval); `priceLevel`: integer 1-4 |
| `get_menu`        | `place`: source place ID string          | None                                                                                                                                                                |
| `get_travel_time` | `from`, `to`: source place ID strings    | None                                                                                                                                                                |
| `get_weather`     | `date`: real date                        | `hour`: integer 0-23                                                                                                                                                |
| `compute_cost`    | `stops`: array in section 3's wire shape | None                                                                                                                                                                |
| `validate_plan`   | `stops`: same shape                      | None                                                                                                                                                                |

`get_profile.member` selects only an alias already authorized in run context;
it never selects a database user directly. Unknown aliases return a tool
error. `userId`, `groupId`, `tripId` and real member identities come only from
the backend session/context, never model arguments. Reject numeric JSON
values or extra userId/groupId/tripId/planId/memberId keys in tool arguments;
get_profile.member is an exact authorized alias, never a raw account ID.
Budget, `asOf`, dataset
and weather context are also not tool arguments. No names/emails enter prompts.

Tool results use source IDs. `search_places.type` maps to catalog `category`
and `setting` to `indoorOutdoor`; `date` filters that local weekday's opening
coverage, `time` with date means open at that instant, time without date uses
the run's `asOf`, and date alone means some opening coverage on that date.
`24:00` means next-day midnight for this instant lookup. Returned places must
be candidates. These tool rules do not redefine HTTP range-overlap search;
filter through shared catalog services, not by blindly forwarding tool keys
as HTTP query parameters. Unknown categories/districts return no matches.

`get_menu` returns the place's complete menu; `get_travel_time` returns the
directed matrix minutes (distance may be included); unknown references return
tool errors. `get_profile` returns only interests/visited place source IDs.
`get_weather` returns the selected day or hour, holiday and forecast coverage;
outside coverage it explicitly reports unavailable, never invented rain.
`compute_cost` returns `{perPersonCost,totalVnd}` only after references and
recipients can be resolved; bad references return errors, not partial totals.
`validate_plan` returns `{valid,violations}` using section 5's codes/pointers.
Only the published argument shapes are scored; result schemas above are our
product contract, not an assertion that the checker grades tool results.

## 7. Agent limits, confirmations and tool log

The backend enforces at most 2 repair rounds, 12 tool calls and 90 seconds
of active agent work for the whole propose/build flow. Invalid calls count.
A repair round is a rebuild after validation violations; initial construction
is not a repair. Count across invocations/retries; exclude human waiting.
Measure active work with a monotonic clock and cancel external work at the
deadline. Do not start a thirteenth tool call or a third repair. Log rejected
attempts if the model emits them; do not hide them or claim a passing limit.

Web: propose 8-12 places, wait for explicit remove/pin confirmation, build a
private draft respecting those selections, then wait for review/edit/Save.
Limits never bypass a gate. At a limit keep the best schema-valid draft with
the fewest violations and a red warning; if no confirmed proposal/draft is
available, keep an interrupted proposal/run instead. No automatic sharing.

CLI: a documented harness confirmation keeps all candidates and pins none,
then returns the draft for evaluation, never calls HTTP Save or publishes a
group plan. It does not fabricate plans/logs to satisfy eval; warnings and
invalid/empty results remain visible failures. If no schema-valid draft can
be produced, record the failure in run diagnostics and leave it as missing
or invalid in evaluation, never silently exclude the request.

`tool-log.jsonl` has one line per call, in order:

```json
{
  "requestId": "d01",
  "seq": 1,
  "tool": "get_menu",
  "args": { "place": "p001" }
}
```

Sequence starts at 1 for each request. Log raw arguments before fixes or
normalization; malformed JSON is a string. Record invalid/unknown calls too.
Do not rename arguments in the log to make structure metrics pass. Diagnostic
events are separate from this file; they include call timing/results, model
usage, repairs and limit events without secrets or personal names/emails.
Code-orchestrated fallback calls use the same schemas/logging and limits.
Raw logs retain aliases exactly as called; application-ID resolution belongs
in private diagnostics, not a rewritten args payload.
`toolCalls` equals the number of call lines for that request, not unique tools
or successful calls. `seconds` measures the complete request's active work,
including model waits, tool execution, validation and repairs; never just
summed tool execution time. Diagnostic timing reconciles it with the clock.

## 8. Scoring and verification

The scorer reads artifacts; it does not run our agent or independently time
it. Its default bar requires zero violations/missing plans, at least 80%
correct tool structures across all logged calls, p90 strictly below 60 s
(nearest rank), no request over 12 calls or 90 s. A warning does not exempt
an invalid draft. It does not score interests, variety, human gates, repair
count or route optimality; prove those separately. PA#3 reports a real run
even when FAIL; PA#4 adds the gate/held-out requirements.

After producing a run and supplying the published weather in `data/`:

```sh
node data/travel-eval/eval.mjs --data data --check-data
node data/travel-eval/eval.mjs --data data --requests data/travel-eval/dev-set/requests.jsonl --plans runs/dev/plans.jsonl --tools runs/dev/tool-log.jsonl --json runs/dev/eval.json
```

Eval exit 0 means the bar is met, 1 means failures, 2 means invalid inputs.
Preserve stdout/stderr and the exit code; nonzero cannot be ignored in CI.

**Published data passes unchanged:** the checker reads each place's check
date from `checked_at`, which the published `places.json` already contains.
`data/weather.json` is an exact copy of the dev set's `weather.json`. An
earlier version of this section described the field as missing from the
published file; that came from an incomplete local copy, and the local
annotation it approved is withdrawn.
A passing --check-data is not an agent-run PASS or evidence of valid plans.

Required implementation verification: original string IDs in HTTP, domain,
JSONL and storage, numeric catalog-ID rejection and different matrix order; per-recipient/default quantities;
free-item coverage; service admission; lowest/missing/all-null caps; two-day
budgets; departure while closed (`d09`); exact/short directed travel gaps;
full-interval hours, midnight spillover and breaks; rain 60/61, boundary hours,
outside-window dates and missing weather; raw malformed tool calls; fake-model
limits; and web draft privacy/confirmation/Save idempotency. Identity cases additionally
cover user IDs 41/87 mapping to m1/m2, personal owner 87 mapping to me,
asymmetric/zero member costs, nonstandard and numeric-looking CLI aliases,
unknown/out-of-context aliases, parallel request isolation, unchanged maps
on retry/resume, stale membership and raw logs without numeric identities. Never call a real
model in unit/contract tests or change published requests to cover missing
cases. Own rain fixtures belong in a separate test-data directory; the dev
weather peak is 59% and cannot prove rain rejection.
