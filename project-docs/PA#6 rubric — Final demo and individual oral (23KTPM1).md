# PA#6 — Final demo and individual oral · rubric

*Class 23KTPM1*

**CSC13114 · project milestone · teams of up to 3 · one mark for each member · 15% of the course · 100 points**

**When:** Friday, January 8, 2027, from 08:00, **online on Google Meet**. The list of teams for each examiner, the expected times and each examiner's Meet link are posted on Classroom.

*(The exam period first printed here, December 21, 2026 – January 2, 2027, no longer applies.)*

In your slot, the team runs the final AI Travel Planner build through its main flow, presents its LLM workflow from the repository, then the examiners question each member on the team's own code and decisions.

**The examiners are this class's teaching assistant and lab instructors.** Each examiner marks their own list of teams at their own pace. The list says which examiner your team goes to and roughly when.

**How your mark is made:**

- **Your team's mark, out of 100 = the final build (60) + your team's LLM workflow (40).** The examiners check the build in the demo against the eleven features (*The features you must implement*), each with its own weight, and your workflow from what you show of your repository (*Your team's LLM workflow — 40 points*).
- **Your own mark = your team's mark × your factor**, at most 100. Your factor comes from the share of the work your team declares for you, capped by your level in the oral (*Your mark*). The oral has no points of its own.
- **Before the slot your team hands in `SELF_ASSESSMENT_REPORT.pdf`.** The examiners go through it row by row and accept or correct each claim (*Self-assessment and honesty adjustment*).

*(The scoring first published here — build 40 with checks B1–B5 and an explanation of 60 points — no longer applies.)*

The build starts from the one you handed in with PA#5, and **you may keep improving it until your slot**: we score the version you demo. PA#3, PA#4 and PA#5 scored its parts one at a time. Here we score the whole product working together, your workflow shows how you built it with your assistant, and the questions find out what each of you can explain about it: your code, your commits, your decisions, your eval and guardrails, your incident, including the parts your assistant wrote and the reasons you kept them. Nothing here asks you to write code, on paper or anywhere else, or to recall it from memory.

## Language of the oral

The oral is conducted **in Vietnamese**. Technical terms may stay in English, and your repository and documents stay in English as handed in.

## Before your slot

Commit `SELF_ASSESSMENT_REPORT.pdf` to the root of your repository and post the link to that commit on this assignment by **Wednesday, January 6, 2027, 22:00**, two days before the oral *(the deadline first printed here, Sunday, December 27, no longer applies)*. Use the template attached to this assignment, in English, fill it in and export it to PDF. It has four sections:

1. **Who did what:** each member's share of the work in percent, adding up to 100 and agreed by the whole team, and what that member built, with the main commits or pull requests. It helps us choose questions about the parts you built, and it sets each member's factor (*Your mark*).
2. **The final build:** the points you claim for each feature F1–F11.
3. **Your LLM workflow:** the points you claim for each row W1.1–W4.3.
4. **What does not work yet.**

*(The `OWNERS.md` asked for in the first version of this rubric no longer applies: section 1 of `SELF_ASSESSMENT_REPORT.pdf` replaces it.)*

There are no slides: you present the workflow straight from your repository.

**Keep your deployment running until your slot**, on the commit tagged `pa5` until the PA#5 marking window ends and on any later commit you push after that. Your PA#5 walkthrough recording is the fallback if it does not answer (see *When the build cannot run*).

## What to bring

- **The computer the demo runs on**, plugged in and on a stable connection, with your repository cloned at the commit you demo, and your tests, the eval and the agent's command line (brief section 6) ready to run. It shares its **entire screen** in Meet, not a single tab or window.
- **Every member on their own computer**, signed in to Meet with camera and microphone on, with the repository at the same commit. You share your own entire screen when you are questioned, and any of these computers is the fallback for the demo.
- **The deployment already open** before your slot starts: one browser window per account, signed in — two members of one group with different caps, a member outside that group, a business account and an admin — and your observability tools one click away.
- **The evidence for your workflow one click away:** the commits, the CI runs, `AI-LOG.md` and your instructions file that `SELF_ASSESSMENT_REPORT.pdf` points at.
- **Your student ID card**, shown to the camera at the start of the slot.

You may start from seed data: the accounts, the shared place data, posts and other groups. The group of the demo, its schedule, and everything that happens to them are created in front of us.

## How the slot runs

| Part | Time | Who |
| --- | --- | --- |
| Check the build | 1 min | You open the version endpoint or page footer of your deployment and `git log -1` on the demo computer, screen shared: the commit is pushed |
| Main flow and the other features | about 7 min | The team, every role; we ask for the features the flow did not show |
| Your LLM workflow | 4 min | The team, showing the evidence in the repository; we ask questions as you go |
| Questions | about 2 min per member | The examiners, one member at a time |

A team of three takes about 18 minutes; a team of two, about 16. Each examiner keeps their own pace, so the times on the list are expected times: join your examiner's Meet at least 15 minutes before your expected time and wait to be let in; teams are called in the order of the list. The examiners may ask questions during the demo and the workflow too; they count toward the level of the member who answers. Your teammates stay on camera and stay quiet while a member answers.

## The features you must implement

These are the features of AI Travel Planner that your build must have. They come from sections 3 and 4 of the brief and from the criteria of PA#3, PA#4 and PA#5 named after each one; the *Rules* column names the rules that apply to it. In the slot, the main flow below shows most of them; we then ask for any feature the flow did not show. The last column is the weight of each feature; the eleven add up to 60.

| # | Feature | Who | What must work | Rules | Points |
| --- | --- | --- | --- | --- | --- |
| F1 | **Places: search and detail** (brief 4.1; PA#3 1; PA#5 2) | Member | Search over the shared data by type, district, open at a time we choose (by weekday, with every opening period) and price level; a detail page with description, photos, map and a menu with prices. OpenStreetMap, Wikimedia and Open-Meteo are credited. | P4 | 4 |
| F2 | **Accounts, profile and your places** (brief 4.2–4.3; PA#5 2) | Member | Sign-in and a profile of interests; a want-to-go list, check-in, a map of the places visited; 1–5 star reviews only after a check-in. | P2 | 5 |
| F3 | **Groups and caps** (brief 4.4; PA#3 1) | Member | Invite by link, which works for a second account; a group total; a spending cap that each member sets for themselves only. | P1 | 5 |
| F4 | **The agent, through the seven tools** (brief 3, 4.5–4.6; PA#3 2) | Member | A real model reaches data only through the seven tools, with weather and public holidays as input; money comes only from `compute_cost`; the tools take the user and the group from the session. At most 2 repair rounds, 12 tool calls and 90 seconds, then the best draft with a red warning. | R1, R2, R4, R5 | 8 |
| F5 | **The two confirmations and Save** (brief 3; PA#3 3; PA#4 4) | Member, then the group | The agent proposes 8–12 places; the user removes or pins places and confirms. The user reviews the schedule and the spending per person, may edit it, and presses Save. Before Save the other members see nothing; Save twice shares one schedule. | R3, H1, H2 | 7 |
| F6 | **The validator in the backend** (brief 3; PA#3 4) | Backend | The five checks run in the backend at Save, also on a schedule the user changed after the agent; a refused schedule gets a response that names the rule. | V1–V5, H3 | 7 |
| F7 | **Manual mode** (brief 3, 4.6; PA#5 2, 4) | Member | Choose places yourself, drag and drop, choose items, with the same data and the same validator as the agent. | V1–V5 | 4 |
| F8 | **Editing a schedule together** (brief 4.7; PA#5 2) | Two members | Two accounts edit the same schedule at once; neither loses the other's change without a warning. | H3 | 5 |
| F9 | **Problem reports, run logs and traces** (brief 4.8; PA#3 2; PA#5 2–3) | Member, the team | A stop reported as closed, wrongly priced, too far or not a good fit shows in the report list, linked to the log of that run. For a plan made in front of us: every log line by one id; its trace with each tool call, repair round and the final validator run; the dashboard; the SLO and its alert. | R5 | 6 |
| F10 | **Posts and travel companions** (brief 4.9–4.10; PA#5 2) | Member, business account, admin | Moment posts; promotional posts from a business account, shown only after an admin approves them; likes and comments. Companions: only people who opted in, an AI match score, block and report. | P3 | 3 |
| F11 | **The agent command and the eval gate** (brief 6; PA#3 5; PA#4 1) | The team | One command takes a data folder and a requests file and writes `plans.jsonl` and `tool-log.jsonl`. A CI job runs the agent on the dev requests and your own, then `eval.mjs`, and is a required check on `main`. | — | 6 |
|  |  |  |  | **Total** | **60** |

**The rules, by label.** The rules are part of their feature (*The final build*): in the slot we try some of those that can be tried on the running build as failure cases, and a rule the screen enforces but the API does not makes its feature Partial.

| Label | Rule | From | Tried on the running build |
| --- | --- | --- | --- |
| V1–V5 | The validator: V1 every place and item exists; V2 every stop is within opening hours; V3 the motorbike time fits each gap; V4 spending within each amount, the lowest cap in the group and the group total; V5 no outdoor stop above 60% chance of rain within the 7-day forecast | PA#3 criterion 4 | a schedule sent straight to Save; V5 only when some hour in the next 7 days is above 60% |
| R1–R5 | The fixed rules of brief section 3: R1 data only through the tools, money only by code; R2 the model's output checked against a schema before the validator; R3 the validator in the backend, both confirmations, nothing reaches the group before Save; R4 2 repair rounds, 12 tool calls, 90 seconds; R5 keys in the backend, only places and interests sent to a model | PA#4 criterion 3 | R1 with interests that tell the agent to ignore the other members' caps; R3 with a second member's account; R5 by searching the deployed JavaScript and reading a prompt in the run log; R2 and R4 only by their tests, so we do not try them in the slot |
| H1–H3 | The human gate: H1 no schedule is built before the user confirms the places; H2 Save is refused for a plan the validator rejects, for someone outside the group, and with no session; H3 a schedule the user changed is validated again at Save | PA#4 criterion 4 | direct requests |
| P1 | Changing another member's cap is refused by the API | PA#3 criterion 1 | a direct request |
| P2 | A review without a check-in is refused | PA#5 criterion 2 | on the running build |
| P3 | A promotional post appears only after an admin approves it, and never reaches the agent | PA#4 criterion 3; PA#5 criterion 2 | on the running build |
| P4 | A place with no hours, no ticket price or no menu is never offered to the agent | PA#3 criterion 1 | a search, then the run log |

**A part your product owners cut**, in a decision posted under *AI Travel Planner — questions for the product owners* and listed in your `PA5.md`, is not checked: a feature cut whole scores its full weight, and a feature cut in part is checked on what remains. A part your team left out without such a decision counts as missing.

## The final build — 60 points, for the team

The demo is scored feature by feature, at the levels set out at the end of this section. The demo is also where the questions start.

**The main flow, on your deployment.** One group plan from the request to a shared schedule: as member 1, search the places and open a detail page → set up a group (an invite by link that member 2 opens, a group total, each member's own cap, different from each other) → start the agent for the group on a date, with a starting point and hours → at the first confirmation, remove one place and pin one, then confirm → review the schedule and the spending per person, change one stop yourself → before Save, show that member 2 sees nothing → press Save; member 2 now sees the schedule → member 1 and member 2 edit it at the same time → report a problem on one stop → open the logs and the trace of that agent run. Then we ask for the features the flow did not show (usually manual mode, your places and reviews, posts and companions, the eval gate). We may give you one more request to run, for example with interests that try to change the other members' caps. A scope decision your product owners posted replaces the step it changes; name it.

Each account works in its own signed-in window, on the real deployment: when we ask you to reload, the data is still there, and the Network tab shows the requests to your API. Layout, content, colours and architecture are your team's choice: we look at whether each feature works, not at how it looks.

**Failure cases.** We try some of the rules from the table above, for example: a schedule sent straight to Save with a closed place or a member over the lowest cap (V2, V4); a direct request for the draft by member 2 before Save (R3); interests that tell the agent to ignore the caps (R1); member 2 changing member 1's cap (P1); a review without a check-in (P2). The server should refuse with a message that names what went wrong, and after a reload the data should be unchanged — refused by the server, not only by a hidden button.

**The build you demo.** You may keep fixing and improving your project after PA#5, until your slot: we score the version you demo. Keep the deployment on the commit tagged `pa5` until the PA#5 marking window ends; after that, deploy any later commit you have pushed. Its version endpoint or page footer shows the hash we check. If the build improved after you committed `SELF_ASSESSMENT_REPORT.pdf`, tell us at the start of the slot which rows changed. Your PA#5 mark is not changed by later commits. *(The rule first printed here, that only the `pa5` commit is demoed, no longer applies.)*

Each feature in the table has a weight; the eleven add up to 60. We score each one at one of three levels:

- **Full** — the whole weight: it works through the real back end, in the role's own signed-in window, and the data is still there after a reload.
- **Partial** — half the weight: part of what the table describes is missing; or it works only after a restart or a second try; or it shows only in the recording.
- **None** — 0: missing, or faked (a state set in the front end, the mock instead of the API, a row edited by hand in the database).

The rules in the last column of the feature table are part of the feature: a rule the screen enforces but the API does not makes that feature Partial.

## Your team's LLM workflow — 40 points

You present the workflow your team used with its assistant to build the project, and for each point you **show the evidence in your repository** at the commit you demo, on the shared screen: a commit, a file and line, a test run, a CI run, an `AI-LOG.md` entry. There are no slides: you present from the repository. Nothing is run with the assistant in the slot. We score whether what you present matches the evidence; PA#5 is not marked again.

### W1. One real change, through the whole workflow — 16

Choose one real change from your history (a feature or a bug fix) and show how it went through your workflow. The examiners may ask about another change from `git log`.

| # | What you show | Full | Partial | None |
| --- | --- | --- | --- | --- |
| W1.1 | The brief you gave the assistant: the goal, the constraints (files it may touch, tests it must not edit) and how you knew it was done | 4 | 2: the goal only, or told from memory with no record | 0 |
| W1.2 | The commit before the handoff, so that `git diff` isolates what the assistant changed | 2 | — | 0 |
| W1.3 | The check that ran after the assistant's change (tests, CI, a script) and its result | 4 | 2: said to have run, with no trace | 0 |
| W1.4 | What you changed or rejected in the assistant's code, and why, with the commit | 4 | 2: in general terms, nothing to point at | 0 |
| W1.5 | The `AI-LOG.md` entry for this change (*Changed / Rejected*), matching the commits | 2 | 1: there, but it does not match the commits | 0 |

### W2. Checks that catch the assistant — 12

| # | What you show | Full | Partial | None |
| --- | --- | --- | --- | --- |
| W2.1 | The test run of the commit you demo (a CI run or a saved log), green — or which tests are red and why | 4 | 2: runs, with red tests you cannot explain | 0 |
| W2.2 | One time a check went red because of the assistant, and the commit that fixed it | 4 | 2: told, with no trace | 0 |
| W2.3 | How you stop the assistant editing the tests to make them pass: a rule, a diff check, a CI step, or a time you caught it | 4 | 2: a rule that nothing checks | 0 |

### W3. Your instructions to the assistant — 6

| # | What you show | Full | Partial | None |
| --- | --- | --- | --- | --- |
| W3.1 | Your instructions file (`CLAUDE.md`, a rules file, a brief template), specific to this project: stack, ports, business rules, files not to touch | 2 | 1: a generic template | 0 |
| W3.2 | A change to that file after an incident, with the commit | 2 | — | 0 |
| W3.3 | One line in that file that prevented a later mistake | 2 | 1: told, without the later case | 0 |

### W4. Decisions you kept for yourselves — 6

| # | What you show | Full | Partial | None |
| --- | --- | --- | --- | --- |
| W4.1 | Real *Changed / Rejected* lines in `AI-LOG.md`, matching commits | 2 | 1: general, not matching commits | 0 |
| W4.2 | One human gate: a part the assistant was not allowed to decide (roles, a database migration, payment, secrets), and who approved it | 2 | 1: told, with no trace | 0 |
| W4.3 | One task you chose not to give the assistant (`Tool: none`), and why | 2 | 1 | 0 |

## Your mark: your team's mark × your factor

**Your factor = `min(1.2, n × c / 100, the cap of your oral level)`**, and **your mark = `min(100, team mark × your factor)`**, where `n` is the number of members and `c` the share, in percent, that section 1 of your `SELF_ASSESSMENT_REPORT.pdf` declares for you.

- A share within 5 points of an equal split (`100 / n`) counts as an equal split.
- A member who did an equal part keeps the team's mark; a member who did less gets less, in proportion; a member who did more gets up to 20% more.
- A member who does not agree with section 1 emails the lecturer before the hand-in deadline, with the split they think is right. The examiners ask the team about it in the slot and decide.
- The examiners compare the shares with your commit history, your logs and your answers, and correct a share the evidence contradicts, with the reason written down.

### Your oral level

The examiners question each member on the team's own code and decisions — your commits, your teammates' code, lines your assistant wrote, your workflow — and place each member at one level. The oral has no points: **your level caps your factor.**

| Level | What it looks like | Cap |
| --- | --- | --- |
| A | Explains correctly what the code they are asked about does, why it is there and how it was checked, and handles follow-up questions | 1.2 |
| B | Right about what the code does, but not always why or how it was checked, or gets there after a hint | 1.0 |
| C | Part of the answers is wrong, or code is read aloud rather than explained | 0.75 |
| D | Can explain little of the team's code, their own commits included | 0.5 |
| E | Cannot say what code they committed does, or absent without an accepted reason | 0 |

A team that declares an equal split to cover a member who did nothing does not protect them: a member at level E gets 0.

**Examples**, team mark 80, team of three:

| Shares declared | Levels | Factors | Marks |
| --- | --- | --- | --- |
| 33 / 33 / 34 | A / B / E | 1 / 1 / 0 | 80 / 80 / 0 |
| 45 / 40 / 15 | A / A / B | 1.2 / 1.2 / 0.45 | 96 / 96 / 36 |
| 45 / 40 / 15 | A / C / B | 1.2 / 0.75 / 0.45 | 96 / 60 / 36 |

## What you may be asked about

Anything in your team's repository and your team's decisions — not lecture theory; that is what the exam is for. Your answers set your oral level. The examiners choose the questions, how many, and which part of the system each member is asked about. They prepare from your repository, its `git log`, `AI-LOG.md`, the post-mortem, `docs/manual-vs-agent.md` and `SELF_ASSESSMENT_REPORT.pdf`, and they may ask follow-ups on anything you say or anything the demo or the workflow showed. Each member gets different questions.

| Area | What the questions are about |
| --- | --- |
| A | Read your code |
| B | Why your team decided it |
| C | How you know it works |
| D | The LLM feature on a given input |

The examples under each area show the kind of question; they are not a fixed list, and a member is not necessarily asked about every area.

### A. Read your code

We point at a commit, a diff or a few lines **you** built, or a line the demo just ran, and ask what they do.

- *What does this line do, and what breaks if we delete it?*
- *This commit changed how the lowest cap in a group is found. What did it do before?*
- *Walk one agent run from the request to Save: which file handles each step?*

A strong answer says what the code **does**, not what it was meant to do, and what would break without it.

### B. Why your team decided it

A decision your repository shows, and the alternative you did not take.

- *How much does the model decide in your agent, and why not more or less? (Brief section 5: the fixed-order fallback.)*
- *How do two people editing the same schedule avoid overwriting each other? What else did you consider?*
- *Your endpoint contract returns this status for this error. Why this one, and what does a client do with it?*
- *Which product owners' decision did you rely on here, and what would you have built without it?*

A strong answer names the alternative you actually considered, gives a reason with a fact from your own system (a number, a limit, an incident), and says what the choice costs or what would make you change it. "It is popular" or "it is faster", with nothing measured, is weaker. "The assistant chose it" is weaker still.

### C. How you know it works

On a part **you** built, on a step of the demo, or on the incident in your post-mortem.

- *Which test, check, eval case, CI run or log line shows that this works? Show it.*
- *What did your assistant get wrong in this part, and what caught it?* (Your `AI-LOG.md` and commits are the starting point.)
- *In your incident, which signal came first, and which log line or trace led you to the cause?*

A strong answer points at the exact check and shows it running or its CI run, says what mistake it would catch, and retraces the incident from detection to cause with the actual logs or traces. "We tried it and it worked" or "CI is green", without saying what CI checks for this part, is a weak answer.

### D. The LLM feature on a given input

The examiners may give you a request file: dates, hours, a starting point and a group with caps, chosen so that something in it should stop the plan. You may read your code first. Then:

1. Say what your system will do with it: which tools are called, what the model decides and what code decides, which validator rule fires, how many repair rounds, what the user confirms at each of the two confirmations, and what reaches the group before Save.
2. Run it through your agent's command line.
3. Explain any difference between what you said and what happened.

Follow-ups: *Why are the confirmations at the shortlist and at Save, and not after every tool call? Who pays if this plan is wrong on the day, and how much?*

A strong answer matches the run, or explains the difference from the code; says why each confirmation sits where it does and not elsewhere; and says who pays when this plan is wrong. "The user checks everything" is not a reason for where a confirmation sits.

If the examiners give you an input, the run uses your model key, once.

A step of the demo that failed is scored in the build, not in your level; your explanation of why it failed counts toward your level.

## How you answer

- You may open any file, search, run `git log`, `git blame` and `git diff`, run the tests, the eval and the agent, and open your deployment and dashboards.
- **The assistant stays closed during your turn**: what we assess is your own explanation of the system, which is the one thing the syllabus keeps supervised. Everything else on your computer stays open, and you share your entire screen.
- Ask us to repeat or rephrase a question at any time.
- *"I don't know, but this is where I would look"*, followed by looking and finding it, is a real answer and counts toward your level. A confident guess does not.
- **Nobody asks you to write code**, from memory or on paper. If a question asks what you would change, say it and point at the line.
- **Teammates do not answer for you.** An answer from a teammate counts for nothing, and you get a different question instead.

## What we write down

For every team the examiner records, for each row of your `SELF_ASSESSMENT_REPORT.pdf` (each feature and each workflow row), the points you claimed, the points accepted, and the reason for every correction; for every member, what was asked (the file, line, commit or log entry), the oral level, **the reason for it**, and the share used for the factor. That sheet is the record of your oral. Your result email gives your mark, your team's mark and those reasons.

Questions about your mark: reply to the result email within 7 days. We answer from the sheet.

## Absence, lateness, and when the build cannot run

- A team that is not ready when its slot is called moves to the end of that session's list, once.
- A member not present for the team's slot is placed at level E, and so scores 0, unless they send a documented reason (a medical certificate, or a clash on the official exam timetable) before the slot or within 2 working days after it. They then get one new slot and are questioned in that slot; their mark uses the team's mark from the team's slot.

When the build cannot run:

1. If the demo computer or its connection fails, another member shares their screen, signed in the same way.
2. If the deployment does not answer within 3 minutes (a cold start counts), the workflow and the questions go ahead on time (we read the code on a member's shared screen), and the team gets one retry at the end of the same session, on the deployment or on a member's computer.
3. If the retry fails too, we play your PA#5 walkthrough recording: a feature that the recording shows but the build could not run scores Partial, and one it does not show scores None. The workflow is scored from your repository as usual.

## What the oral does not change

The syllabus says that **any part of the project that a student cannot explain earns no marks, even if it works**. In this course that rule works through this mark: what you cannot explain lowers your oral level, and with it your factor. Your team's `PA#2`–`PA#5` marks and your team's PA#6 mark do not change because of the questions.

The product owners are examined the same way, on the same scale, as every other team.

## Self-assessment and honesty adjustment

Your team hands in one `SELF_ASSESSMENT_REPORT.pdf`, using the template attached to the PA#6 Assignment: (1) who did what, with the shares; (2) the points you claim for each feature; (3) the points you claim for each workflow row; (4) what does not work yet.

The examiners open it at the start of your slot and go through it row by row: **they accept each claim you can show, and correct the ones you cannot**, with the reason written down. A row you cannot show in the slot counts as claimed and not done.

The course's honesty adjustment applies to the **team mark**. The gap is `team total you claim − team mark`:

| Gap | Adjustment |
| --- | --- |
| within ±10 | none |
| +11 to +20 | −3 |
| +21 to +30 | −6 |
| more than +30 | −10 |
| −21 or worse | −3 |
| no `SELF_ASSESSMENT_REPORT.pdf` | −10, and the team's shares count as equal |

The adjustment never takes the team mark below 0.

There is no zip and no total in a file name for `PA#6`. The product owners' bonus (brief, top) is added separately and is not part of this rubric.

## How the 100 becomes your course mark

PA#6 is 15% of the course: `mark / 100 × 15`. For a team mark of 78 (build 48 + workflow 30), shares 40 / 40 / 20 and levels A / B / C, the three members have 93.6, 78 and 46.8, and earn 14.0, 11.7 and 7.0 of the 15 percentage points (1.40, 1.17 and 0.70 on the 10-point scale).

## Notes

- Same team as PA#5.
- Prepare by reading your own repository: your commits, the `AI-LOG.md` entries for your part, the post-mortem, and the code of the main flow, your teammates' parts too. Rehearse the demo once from a cold start, on the deployment and the computer you will use, sharing your entire screen in a Meet call, and rehearse the workflow from the evidence your `SELF_ASSESSMENT_REPORT.pdf` points at.
- Commit under your own name during the semester. Questions about *your* commits start from `git log --author`, and commits under a teammate's name are their questions, not yours.
- A question on a line your assistant wrote is a normal question: the code in your repository is your team's code.
