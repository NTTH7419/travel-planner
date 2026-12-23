# PA#5 — Final build, running and observed

AI Travel Planner, class 23KTPM1. Submitted commit: the `pa5` tag.

- **Public URL:** <https://travelplanner-fit.vercel.app>
- **Version:** the footer of every page, and
  [/revision.txt](https://travelplanner-fit.vercel.app/revision.txt), show the
  deployed commit. It equals `git rev-parse pa5^{commit}`.
- **Walkthrough recording:** _link added by role B before tagging._
- **Accounts:** in `ACCESS.md`, inside the zip and never committed.

## 1. Deployment

**How it is made.** Merging a pull request into `main` deploys it: the `Deploy`
job in [ci.yml](.github/workflows/ci.yml) waits for lint, format, types, tests
and the build, deploys to Vercel, then checks that the live site runs that
commit and that its JavaScript holds no secret. The repository variable
`DEPLOY_ENABLED` must be `true`; while the markers look at `pa5` it is off, so
nothing can replace the tagged commit.

**Where configuration lives.**

| Environment     | Where                                                    |
| --------------- | -------------------------------------------------------- |
| Production      | Vercel project settings, Production environment          |
| CI              | GitHub Actions secrets and variables; its own model key  |
| Local and tests | `.env` for the agent command only; tests need no setting |

The names are in the [README](README.md#deployment); no value is in git.

**Going back to the previous release.**

1. In Vercel, open the project's **Deployments**, choose the previous
   production deployment and press **Instant Rollback**.
2. Run `npm run check:deployment -- --url https://travelplanner-fit.vercel.app --revision <commit>`
   with that release's commit.
3. Revert the change on `main` through a pull request, so the next deployment
   does not bring it back.

Database migrations are not undone by a rollback: they only add, so the
previous release still works.

**Rehearsal:** _to be done once on the deployment; output added here._

## 2. The rest of the scope

The product owners posted no cut that we know of, so all ten parts count.

| Part                    | Where on the deployment |
| ----------------------- | ----------------------- |
| 1. Places               | _role B_                |
| 2. Accounts             | _role B_                |
| 3. Your places          | _role B_                |
| 4. Groups               | _role B_                |
| 5. Weather and holidays | below                   |
| 6. Both modes           | _role A_                |
| 7. Editing together     | _role A_                |
| 8. Report a problem     | _role A_                |
| 9. Posts                | _role B_                |
| 10. Travel companions   | _role B_                |

**Weather and holidays.** A trip's page and its proposal list each day's public
holiday and the hours with more than a 60% chance of rain, from Open-Meteo.

- _Rain:_ the schedule holds no outdoor stop in such an hour, and Save refuses
  one with the rule `rain`. When the week's real forecast has no such hour,
  [the validator's tests](tests/planning-validator.test.ts) show it with a fixed
  forecast.
- _Holiday:_ make a trip on **January 1, 2027**. The page names New Year's Day,
  and the agent is told, so its sketch of the day and its choice of places can
  take it into account. Holidays on fixed dates are in
  [a table](src/weather/holidays.ts); Tết follows the lunar calendar and is not.

## 3. Logs, metrics and traces

All three are our own pages over the run events in PostgreSQL
([contract](docs/contract/observability.md)). The dashboard needs no
account. A trace needs one that may see the run: whoever started it, its group
after Save, or the ops account of `ACCESS.md`.

| To see                      | Open                                                                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------- |
| The dashboard, last 7 days  | [/ops](https://travelplanner-fit.vercel.app/ops)                                                   |
| One run's trace and its log | `/runs/<run id>/trace`, or type the id on the dashboard                                            |
| The run id of a plan        | the proposal page, "Trace of run N", or the dashboard's latest runs                                |
| Alert history               | [issues labelled slo-alert](https://github.com/NTTH7419/travel-planner/issues?q=label%3Aslo-alert) |

The run's id finds everything: the propose, build and Save requests all write to
it. Its trace shows every tool call with its duration and whether its structure
was correct, every model call with its model, tokens and list price, every
repair round, and the validator's run at Save, refused or passed. Runs from
before PA#5 show "–" where a duration was not recorded.

**What is left out:** prompts, answers, interests, scores and unsaved schedules
are not on these pages, and text from the provider is searched for email
addresses and keys first
([test](tests/observability.contract.test.ts)).

### The SLO and its alert

**90% of plans are returned within 60 seconds of agent time, over 7 days.** A
run counts when it has ended. One that was interrupted is a miss; one that the
daily quota refused, or that still waits for the user, does not count. Fewer
than 3 runs are not judged.

[slo.yml](.github/workflows/slo.yml) asks
[/v1/slo](https://travelplanner-fit.vercel.app/v1/slo) every 15 minutes. A
breach, or a site that does not answer, opens a GitHub issue, which notifies
everyone watching the repository; the next healthy check closes it. GitHub may
start a scheduled check late when it is busy.

**When it fired:** _link to the issue, and the run ids behind it._

### Model spend

The key has no billing account, so the cap is 0 VND and nothing can be billed.
The dashboard shows that, the list price of the tokens counted, and the
requests of the last 24 hours against the free tier's 500 a day, which is what
can really run out.

## 4. Agent against manual mode

_Role A:_ [docs/manual-vs-agent.md](docs/manual-vs-agent.md).

## 5. Post-mortem

[The eval gate failed because its model quota ran out, 2026-12-17](docs/postmortem/2026-12-17-ci-model-quota.md).
