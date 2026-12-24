# Agent against manual mode

Does the agent reach a saved schedule with no violations in at most half the
time a person takes by hand? Measured on 24 December 2026 on
https://travelplanner-fit.vercel.app.

## Result

**Missed.** The median of agent time ÷ manual time is **0.60**; the target is at
most 0.50. The agent was faster in 8 of 10 requests, and in 4 of them it took at
most half the time. Nobody edited an agent schedule before Save.

| Request | First  | Agent (s) | Manual (s) | Agent ÷ manual | Violations blocked, agent / manual | Edits, agent / manual | Plans, agent / manual |
| ------- | ------ | --------- | ---------- | -------------- | ---------------------------------- | --------------------- | --------------------- |
| r01     | agent  | 86.4      | 427.0      | 0.20           | 0 / 18                             | 0 / 2                 | 6 / 9                 |
| r02     | agent  | 19.7      | 43.7       | 0.45           | 0 / 0                              | 0 / 2                 | 8 / 22                |
| r03     | manual | 37.5      | 28.6       | 1.31           | 0 / 0                              | 0 / 2                 | 17 / 14               |
| r04     | manual | 23.0      | 40.4       | 0.57           | 0 / 0                              | 0 / 2                 | 27 / 25               |
| r05     | agent  | 40.4      | 61.8       | 0.65           | 0 / 2                              | 0 / 1                 | 18 / 19               |
| r06     | manual | 66.6      | 100.4      | 0.66           | 0 / 2                              | 0 / 1                 | 32 / 15               |
| r07     | agent  | 43.0      | 67.2       | 0.64           | 0 / 1                              | 0 / 3                 | 30 / 31               |
| r08     | manual | 40.0      | 129.5      | 0.31           | 0 / 1                              | 0 / 3                 | 20 / 16               |
| r09     | agent  | 126.0     | 52.6       | 2.40           | 0 / 0                              | 0 / 4                 | 23 / 24               |
| r10     | manual | 28.1      | 89.2       | 0.31           | 0 / 0                              | 0 / 5                 | 29 / 26               |

Printed by `npm run compare:modes` from the raw events.

## How it was measured

- **Time** is from `request-opened` to the first `save-accepted`, both written
  by our server ([contract](contract/schedules.md#3-plan-events)). The first is
  written when the person presses "Propose places" or "Plan it yourself", the
  second when Save is stored. Nobody used a stopwatch or typed a time.
- **Violations** are the rule codes in every `save-refused` event before that
  Save. Both modes go through the same validator.
- **Edits** is the `edits` field of the first accepted Save: how far the saved
  stops differ from the plan before it. It is a net difference, not a count of
  clicks. For an agent plan that is what the person changed in the agent's
  schedule; for a manual plan it is the number of stops added.
- **Order:** the mode that went first was planned to alternate. The table shows
  the order that really happened, checked against the events.
- **Smallest manual schedule:** a one-stop day would make manual mode look
  faster than it is, so a manual plan needs at least 2 stops for the short
  requests (r01, r03, r04, r06), 3 for the others and 2 a day for r10. It was 3,
  4 and 4 a day at first. It was lowered during r01, after Save had refused the
  person four times: with the default times, a third stop of r01 ends after the
  request does.

To work out the table again from the raw lines:

```sh
npm run compare:modes
```

To repeat a request, sign in, create a trip with the values below, press one of
the two buttons on it and Save. "Events of this plan" on the plan page shows the
time and the raw lines.

## The ten requests

All are taken from the published dev set (`data/travel-eval/dev-set/`), with
two changes. The dates moved to the same weekday from 25 December on, as the
deployment refuses a trip in the past. The group requests use our "PA3 test
group": four members, total 2,000,000 ₫, caps 300,000 / 400,000 / 500,000 /
none. The agent used the interests in the profile of the account, not those of
the dev set.

| Id  | Dev set | Dates (2026)              | Hours       | Starting point                                | Budget                |
| --- | ------- | ------------------------- | ----------- | --------------------------------------------- | --------------------- |
| r01 | d12     | Fri 25 Dec                | 07:30–11:30 | Chùa Bà Thiên Hậu (Tuệ Thành Hội Quán) (p030) | one person, 100,000 ₫ |
| r02 | d01     | Mon 28 Dec                | 08:00–18:00 | Bưu điện Trung tâm Sài Gòn (p014)             | one person, 300,000 ₫ |
| r03 | d05     | Fri 25 Dec                | 17:00–23:30 | Phố đi bộ Nguyễn Huệ (p017)                   | one person, 600,000 ₫ |
| r04 | d06     | Wed 30 Dec                | 07:00–12:00 | Hồ Con Rùa (Công trường Quốc tế) (p020)       | PA3 test group        |
| r05 | d02     | Sat 26 Dec                | 09:00–21:00 | Chợ Bến Thành (p079)                          | one person, 150,000 ₫ |
| r06 | d11     | Sat 26 Dec                | 17:00–22:00 | Phố đi bộ Nguyễn Huệ (p017)                   | PA3 test group        |
| r07 | d09     | Thu 31 Dec                | 13:00–22:00 | Phố ẩm thực Vĩnh Khánh (p099)                 | one person, 350,000 ₫ |
| r08 | d07     | Thu 31 Dec                | 09:00–17:00 | Nhà hát Thành phố Hồ Chí Minh (p016)          | one person, 500,000 ₫ |
| r09 | d03     | Tue 29 Dec                | 09:00–20:00 | Phố đi bộ Nguyễn Huệ (p017)                   | PA3 test group        |
| r10 | d10     | Mon 28 Dec and Tue 29 Dec | 08:00–17:00 | Bảo tàng Thành phố Hồ Chí Minh (p004)         | one person, 700,000 ₫ |

## Who ran them

- **r01 to r05 and r07:** Lê Huy Toàn, who had seen the list of requests before
  the runs.
- **r06:** Phùng Ngọc Tuấn.
- **r08, r09 and r10:** Hồ Tấn Quốc.

All three are members of the team. Each request was run in both modes by the
same person. Tuấn and Quốc were given their requests, with a short guide to both
modes, during the evening, before running them.

They used our marking accounts Member 3 and Member 4, and Member 1 for the
manual run of r06. An AI assistant wrote the request list, created the trips and
read the logs between runs. It ran neither mode.

## Runs that are not in the table

Every start in the evening is in the raw events or listed here.

| Request | What                  | Time      | Why it is not in the table                                                                     |
| ------- | --------------------- | --------- | ---------------------------------------------------------------------------------------------- |
| r01     | manual, plan 7        | not saved | Left empty after a few minutes; started again as plan 9                                        |
| r02     | agent, plan 10        | not saved | Started twice by mistake                                                                       |
| r02     | manual, plan 11       | 29.9 s    | One stop for a ten-hour day, below the minimum; done again                                     |
| r03     | manual, plan 12       | 552.7 s   | The person stopped for minutes to ask the AI assistant, which suggested two places; done again |
| r06     | manual, plan 13       | not saved | Left empty; started again as plan 15                                                           |
| r06     | manual, plan 21       | 77.7 s    | An unneeded repeat; plan 15 had been chosen before its time was known                          |
| r06     | agent, runs 26 and 27 | no plan   | 26 was left at the proposal; 27 was interrupted while building                                 |
| r07     | agent, plan 28        | 199.9 s   | Overlaps with r10 on the same account. Toàn, who ran r07, made plans 30 and 31                 |
| r08     | agent, run 23         | no plan   | Left at the proposal; started again as run 24                                                  |

These choices do not decide the verdict. With plan 28 for r07, the median is
0.61.

Some runs in the table were not clean either:

- **Two plans open at once.** Tuấn and Quốc shared the account Member 4, and its
  events overlap: r09's agent run with plan 21, and r10's manual run with plan
  28 and run 27. The events name no person, so they cannot show whether one
  person was doing both. If so, r09 leans against the agent and r10 in its
  favour. The six requests Toàn ran, r01 to r05 and r07, do not overlap; their
  median is also 0.60.
- **First Save before the schedule was full.** Three manual runs saved early and
  then added stops: r02 had 2 of 3 stops, r05 had 1 of 3 and r06 had 1 of 2.
  The table keeps the first Save, as defined above, which works against the
  agent. Until the last stop was in, r05 took 94.9 seconds and r06 145.0.
- **The agent's schedules were not always longer.** For r03 the agent's had one
  stop, for r01, r06 and r08 two.
- r01's agent run was on trip 5, an exact copy of trip 8 that was created by
  mistake.

## Where the agent lost

The agent itself was never the slow part: it worked between 4 and 13 seconds per
request, as the [trace](contract/observability.md) of each run shows. The rest is
the person choosing places and reading the schedule.

- **r09, 126.0 s against 52.6 s.** The agent worked 11.5 seconds. The proposal of
  10 places then waited 107 seconds to be confirmed, and for 78 of those another
  plan was open on the same account. Manual mode has no such
  confirmation, so it cannot wait there.
- **r03, 37.5 s against 28.6 s.** The agent worked 5.2 seconds; choosing took 9.8
  and reading the schedule 21.5. The manual run was the person's second attempt
  at r03. They already knew which places are open on a Friday evening, and two
  had been suggested to them. The first attempt had taken 552.7 seconds.

What this says about the product: when the person already knows where to go, two
confirmations cost more than adding two or three stops by hand. The agent gains
most when the rules get in the way. In r01, Save refused the manual schedule 11
times, and the agent's was accepted at once.

## Limits

- One person per request, and all three know the product.
- The second mode of a request benefits from the first. Alternating spreads
  that over both modes; it does not remove it.
- Manual time includes learning the rules by being refused. Someone who plans
  by hand every day would be faster.
- Agent time depends on the model provider's speed on that evening.

## Raw events

Unchanged lines of `GET /v2/plans/{id}/events`:
[events.jsonl](evidence/manual-vs-agent/events.jsonl). Which plan belongs to
which request: [requests.json](evidence/manual-vs-agent/requests.json).
