// Confirmation 1: the owner keeps, pins or removes each proposed place, then
// confirms. Nothing is built before that, and the proposal is private.

import { Form, Link, redirect, useNavigation } from "react-router";
import places from "virtual:place-names";
import {
  api,
  load,
  loadForecast,
  submit,
  type Proposal,
  type Run,
} from "../api";
import { DayConditions } from "../components/day-conditions";
import { Problem } from "../components/problem";
import { memberNames } from "../members";
import type { Route } from "./+types/proposal";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const proposal = await load<Proposal>(`/v1/proposals/${params.proposalId}`);
  const forecast = loadForecast(proposal.tripId);
  const [run, nameOf] = await Promise.all([
    load<Run>(`/v1/runs/${proposal.runId}`),
    memberNames(proposal.tripId),
  ]);
  return { proposal, run, nameOf, forecast };
}

export async function clientAction({
  request,
  params,
}: Route.ClientActionArgs) {
  const form = await request.formData();
  const path = `/v1/proposals/${params.proposalId}`;
  const result = await submit(async () => {
    if (form.get("intent") === "confirm") {
      const proposal = await api<Proposal>(path);
      const choices = proposal.places.map(({ placeId }) => ({
        placeId,
        selection: String(form.get(`selection-${placeId}`) ?? "keep"),
      }));
      await api(`${path}/confirm`, "POST", { choices });
    }
    // The request stays open while the agent builds the draft.
    return api<{ plan: { id: number } }>(`${path}/build`, "POST");
  });
  if (result.ok) return redirect(`/plans/${result.value.plan.id}`);
  return result;
}

const SELECTIONS = [
  ["keep", "Keep"],
  ["pin", "Pin"],
  ["remove", "Remove"],
] as const;

export default function ProposalPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { proposal, run, nameOf, forecast } = loaderData;
  const busy = useNavigation().state !== "idle";
  const confirmed = proposal.status === "confirmed";
  const nameOfPlace = (id: string) =>
    places.find((place) => place.id === id)?.name ?? id;

  return (
    <>
      <h1>Choose the places</h1>
      <p>
        Pin the places the day must include and remove the ones you do not want.
        Only you can see this proposal.
      </p>
      {proposal.warning && (
        <p className="warning" role="alert">
          {proposal.warning.detail}
        </p>
      )}
      <p className="subtitle">
        The agent used {run.toolCalls} of 12 tool calls and {run.seconds} of 90
        seconds. <Link to={`/runs/${run.id}/trace`}>Trace of run {run.id}</Link>
      </p>

      <h2>The day</h2>
      <DayConditions forecast={forecast} />
      {proposal.dayFrame.map((day) => (
        <p key={day.date}>
          {day.date}:{" "}
          {day.blocks
            .map((block) => `${block.start}–${block.end} ${block.activity}`)
            .join(", ")}
        </p>
      ))}

      <Form method="post" className="stack">
        <input
          type="hidden"
          name="intent"
          value={confirmed ? "build" : "confirm"}
        />
        {proposal.places.map((place) => (
          <fieldset key={place.placeId} disabled={confirmed}>
            <legend>{nameOfPlace(place.placeId)}</legend>
            <ul>
              {place.scores.map((score) => (
                <li key={score.userId}>
                  {nameOf(score.userId)}: {score.score}/10. {score.reason}
                </li>
              ))}
            </ul>
            <div className="row">
              {SELECTIONS.map(([value, label]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name={`selection-${place.placeId}`}
                    value={value}
                    defaultChecked={place.selection === value}
                  />{" "}
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <Problem
          problem={actionData?.ok === false ? actionData.problem : undefined}
        />
        <div className="row">
          <button type="submit" className="primary" disabled={busy}>
            {busy
              ? "The agent is building the schedule…"
              : confirmed
                ? "Build the schedule"
                : "Confirm and build the schedule"}
          </button>
        </div>
      </Form>
    </>
  );
}
