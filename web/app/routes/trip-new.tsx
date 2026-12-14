import { redirect } from "react-router";
import { api, load, submit, type Group, type Trip } from "../api";
import { tripBody, TripForm } from "../components/trip-form";
import type { Route } from "./+types/trip-new";

function groupIn(request: Request): string | null {
  return new URL(request.url).searchParams.get("group");
}

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const id = groupIn(request);
  return id === null
    ? null
    : load<Group>(`/v1/groups/${encodeURIComponent(id)}`);
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const groupId = groupIn(request);
  const body = tripBody(await request.formData());
  const result = await submit(() =>
    api<Trip>("/v1/trips", "POST", {
      ...body,
      ...(groupId === null ? {} : { groupId: Number(groupId) }),
    }),
  );
  return result.ok ? redirect(`/trips/${result.value.id}`) : result.problem;
}

export default function NewTrip({
  loaderData: group,
  actionData,
}: Route.ComponentProps) {
  return (
    <>
      <h1>{group ? `New trip for ${group.name}` : "New personal trip"}</h1>
      <TripForm
        mode={group ? "group" : "individual"}
        problem={actionData}
        action="Create trip"
      />
    </>
  );
}
