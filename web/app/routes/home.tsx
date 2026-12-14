import { Form, Link, redirect } from "react-router";
import {
  api,
  load,
  submit,
  type Group,
  type GroupSummary,
  type Listed,
  type TripSummary,
} from "../api";
import { Problem } from "../components/problem";
import { amountFrom, dates, money } from "../format";
import type { Route } from "./+types/home";

export async function clientLoader() {
  const [groups, trips] = await Promise.all([
    load<Listed<GroupSummary>>("/v1/groups?pageSize=50"),
    load<Listed<TripSummary>>("/v1/trips?pageSize=50"),
  ]);
  return { groups, trips };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const result = await submit(() =>
    api<Group>("/v1/groups", "POST", {
      name: form.get("name"),
      totalBudgetVnd: amountFrom(form.get("totalBudgetVnd")),
    }),
  );
  return result.ok ? redirect(`/groups/${result.value.id}`) : result.problem;
}

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const { groups, trips } = loaderData;
  return (
    <>
      <h1>Plan a day out in Ho Chi Minh City</h1>

      <section>
        <h2>Your groups</h2>
        {groups.items.length === 0 && <p>You are not in a group yet.</p>}
        <ul>
          {groups.items.map((group) => (
            <li key={group.id}>
              <Link to={`/groups/${group.id}`}>{group.name}</Link>:{" "}
              {group.memberCount} members, {money(group.totalBudgetVnd)} in
              total
            </li>
          ))}
        </ul>
        <h3>Create a group</h3>
        <Form method="post" className="row">
          <label>
            Name
            <input name="name" maxLength={100} required />
          </label>
          <label>
            Total budget for one trip (₫)
            <input
              name="totalBudgetVnd"
              type="number"
              min="0"
              step="1"
              required
            />
          </label>
          <button type="submit" className="primary">
            Create group
          </button>
        </Form>
        <Problem problem={actionData} />
      </section>

      <section>
        <h2>Your personal trips</h2>
        {trips.items.length === 0 && <p>You have no personal trips yet.</p>}
        <ul>
          {trips.items.map((trip) => (
            <li key={trip.id}>
              <Link to={`/trips/${trip.id}`}>Trip on {dates(trip)}</Link>
            </li>
          ))}
        </ul>
        <Link to="/trips/new">Plan a personal trip</Link>
      </section>
    </>
  );
}
