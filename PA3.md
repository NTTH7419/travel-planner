# PA#3 submission

Team: 23127303 Hồ Tấn Quốc, 23127499 Lê Huy Toàn, 23127510 Phùng Ngọc Tuấn.
The marks we claim, with evidence, are in
[SELF_ASSESSMENT_REPORT.md](SELF_ASSESSMENT_REPORT.md).

## Deployment

**URL:** https://travelplanner-fit.vercel.app

The API (`/v1`, `/v2`) and the web app are served from this one origin. The
deployment never registers Save v1 or the fixed PA#2 test tokens; sign-in is
Supabase Auth email and password. The model key stays in the backend;
`npm run check:bundle -- --url https://travelplanner-fit.vercel.app` searches
the JavaScript the site serves for it.

## Test accounts

Four members of one group, **PA3 test group** (group id 2), with a group
total of **2,000,000 VND**. They hold no real data, and anyone who reads this
repository can use them. Each account can start at most 10 agent runs a day
(`RUNS_PER_DAY`, default 10); the next one answers `429 run-quota-exceeded`.

| Account                     | Password | Role in the group | Own cap (VND) |
| --------------------------- | -------- | ----------------- | ------------: |
| member1@travel-planner.test | 123456   | owner             |       300,000 |
| member2@travel-planner.test | 123456   | member            |       400,000 |
| member3@travel-planner.test | 123456   | member            |       500,000 |
| member4@travel-planner.test | 123456   | member            |        no cap |

The lowest cap, 300,000 VND, binds every member, and the group as a whole stays
within its total. Each member can change only their own cap.

A fifth account, member5@travel-planner.test (password 123456), belongs to no
group. Use it to check that an outsider sees nothing of the group or its
drafts.

## Place data

We use the shared set published by the product owners, unchanged: commit
[`08efff7`](https://github.com/DuyITLOR/ai-travel-planner/tree/08efff7/data)
of DuyITLOR/ai-travel-planner, checked on 24 November 2026: 150 places, 602
menu items and the 150 × 150 motorbike matrix. The publisher gives no separate
release version, so the commit names it. The files and their SHA-256 hashes
are listed in the [README](README.md#published-data);
`data/travel-eval/` (with `eval.mjs`, the dev set and its weather) is the
published copy byte for byte. Check it with:

```sh
node data/travel-eval/eval.mjs --data data --check-data
```

## Agent command

```sh
npm run agent -- --data data \
  --requests data/travel-eval/dev-set/requests.jsonl --out runs/<date>
```

It writes `plans.jsonl`, `tool-log.jsonl` and `run-log.jsonl` to the output
folder, and reads weather from the data folder, never from the live forecast.
It calls the same `propose` and `build` as the web app. The model is
`gemini-3.5-flash-lite`; its settings come from `MODEL_BASE_URL`, `MODEL_NAME`
and `MODEL_API_KEY` in the environment. See the
[README](README.md#run-the-agent-on-a-requests-file) for the cost of one plan.

## Committed run and its eval result

**Folder:** [runs/2026-12-15/](runs/2026-12-15/), a real run on the 12
requests of the published dev set.

Re-score it with:

```sh
node data/travel-eval/eval.mjs --data data \
  --requests data/travel-eval/dev-set/requests.jsonl \
  --plans runs/2026-12-15/plans.jsonl \
  --tools runs/2026-12-15/tool-log.jsonl
```

**Result** ([eval-stdout.txt](runs/2026-12-15/eval-stdout.txt),
[eval.json](runs/2026-12-15/eval.json)): **PASS**. 12 of 12 plans,
0 violations, 0 plans over a cap or the group total, 61 of 61 tool calls well
formed, p90 7.563 s, slowest plan 8.002 s, at most 8 tool calls in a plan.

## Screen recording

[Recording on Google Drive](https://drive.google.com/file/d/1FH4cc1rfNZPSu-Q7xO43bGAfOma0wmcg/view?usp=drive_link):
one group plan on the deployment, from the request to Save, in at most 5
minutes.
