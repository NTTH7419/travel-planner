import { Form, Link } from "react-router";
import {
  api,
  load,
  submit,
  type Group,
  type Listed,
  type Plan,
  type Profile,
  type Report,
  type TripSummary,
} from "../api";
import { Problem } from "../components/problem";
import { ReportList } from "../components/report-list";
import { amountFrom, dates, money } from "../format";
import type { Route } from "./+types/group";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const path = `/v1/groups/${params.groupId}`;
  const [me, group, trips, plans, reports] = await Promise.all([
    load<Profile>("/v1/me"),
    load<Group>(path),
    load<Listed<TripSummary>>(`${path}/trips?pageSize=50`),
    load<Listed<Plan>>(`/v2/groups/${params.groupId}/plans?pageSize=50`),
    load<Listed<Report>>(`/v2/groups/${params.groupId}/reports?pageSize=50`),
  ]);
  return { me, group, trips, plans, reports };
}

export async function clientAction({
  request,
  params,
}: Route.ClientActionArgs) {
  const form = await request.formData();
  const path = `/v1/groups/${params.groupId}`;
  const intent = String(form.get("intent"));
  const result = await submit(async () => {
    switch (intent) {
      case "cap":
        await api(`${path}/members/${form.get("userId")}/cap`, "PATCH", {
          capVnd: amountFrom(form.get("capVnd")),
        });
        return undefined;
      case "group":
        await api(path, "PATCH", {
          name: form.get("name"),
          totalBudgetVnd: amountFrom(form.get("totalBudgetVnd")),
        });
        return undefined;
      case "invite":
        return api<{ inviteUrl: string }>(`${path}/invites`, "POST", {});
      case "revoke":
        await api(`${path}/invites/${form.get("inviteId")}`, "DELETE");
        return undefined;
      default:
        throw new Error("Unknown form");
    }
  });
  return {
    intent,
    inviteUrl: result.ok ? result.value?.inviteUrl : undefined,
    problem: result.ok ? undefined : result.problem,
  };
}

export default function GroupPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { me, group, trips, plans, reports } = loaderData;
  const nameOf = (userId: number | null) =>
    group.members.find((member) => member.userId === userId)?.displayName ??
    "a former member";
  const isOwner = group.ownerId === me.id;
  const problemOf = (intent: string) =>
    actionData?.intent === intent ? actionData.problem : undefined;
  const activeInvites = group.invites.filter(
    (invite) => invite.status === "active",
  );

  return (
    <>
      <h1>{group.name}</h1>
      <p>
        Total for one trip: <strong>{money(group.totalBudgetVnd)}</strong>.
        Lowest cap, which applies to everyone:{" "}
        <strong>{money(group.lowestCapVnd)}</strong>.
      </p>

      <section>
        <h2>Members</h2>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Cap</th>
            </tr>
          </thead>
          <tbody>
            {group.members.map((member) => (
              <tr key={member.userId}>
                <td>
                  {member.displayName}
                  {member.userId === me.id && " (you)"}
                </td>
                <td>{member.role}</td>
                <td>{money(member.capVnd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Form method="post" className="row">
          <input type="hidden" name="intent" value="cap" />
          <input type="hidden" name="userId" value={me.id} />
          <label>
            Your cap (₫), empty for none
            <input
              key={group.myCapVnd}
              name="capVnd"
              type="number"
              min="0"
              step="1"
              defaultValue={group.myCapVnd ?? ""}
            />
          </label>
          <button type="submit">Save your cap</button>
        </Form>
        <Problem problem={problemOf("cap")} />
      </section>

      <section>
        <h2>Trips</h2>
        {trips.items.length === 0 && <p>This group has no trips yet.</p>}
        <ul>
          {trips.items.map((trip) => (
            <li key={trip.id}>
              <Link to={`/trips/${trip.id}`}>Trip on {dates(trip)}</Link>
            </li>
          ))}
        </ul>
        {isOwner && (
          <Link to={`/trips/new?group=${group.id}`}>Plan a group trip</Link>
        )}
      </section>

      <section>
        <h2>Shared schedules</h2>
        {plans.items.length === 0 && <p>No schedule is shared yet.</p>}
        <ul>
          {plans.items.map((plan) => (
            <li key={plan.id}>
              <Link to={`/plans/${plan.id}`}>Schedule {plan.id}</Link>:{" "}
              {plan.stops.length} stops, {money(plan.totalVnd)}, revision{" "}
              {plan.revision}, last saved by {nameOf(plan.updatedBy)}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Reported problems</h2>
        <ReportList reports={reports.items} nameOf={nameOf} />
      </section>

      {isOwner && (
        <>
          <section>
            <h2>Invitations</h2>
            <Form method="post">
              <input type="hidden" name="intent" value="invite" />
              <button type="submit">Create an invitation link</button>
            </Form>
            {actionData?.inviteUrl && (
              <label>
                Copy this link now. It is shown only once.
                <input
                  readOnly
                  value={actionData.inviteUrl}
                  onFocus={(event) => event.target.select()}
                />
              </label>
            )}
            <ul>
              {activeInvites.map((invite) => (
                <li key={invite.id}>
                  <Form method="post" className="row">
                    <input type="hidden" name="intent" value="revoke" />
                    <input type="hidden" name="inviteId" value={invite.id} />
                    <span>
                      Link {invite.id}, until{" "}
                      {new Date(invite.expiresAt).toLocaleString()}
                    </span>
                    <button type="submit">Revoke</button>
                  </Form>
                </li>
              ))}
            </ul>
            <Problem problem={problemOf("invite") ?? problemOf("revoke")} />
          </section>

          <section>
            <h2>Group settings</h2>
            <Form method="post" className="row">
              <input type="hidden" name="intent" value="group" />
              <label>
                Name
                <input
                  name="name"
                  maxLength={100}
                  required
                  defaultValue={group.name}
                />
              </label>
              <label>
                Total budget for one trip (₫)
                <input
                  name="totalBudgetVnd"
                  type="number"
                  min="0"
                  step="1"
                  required
                  defaultValue={group.totalBudgetVnd}
                />
              </label>
              <button type="submit">Save group</button>
            </Form>
            <Problem problem={problemOf("group")} />
          </section>
        </>
      )}
    </>
  );
}
