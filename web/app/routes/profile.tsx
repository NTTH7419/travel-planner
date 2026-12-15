import { Form } from "react-router";
import places from "virtual:place-names";
import { api, load, submit, type Profile } from "../api";
import { Problem } from "../components/problem";
import type { Route } from "./+types/profile";

export function clientLoader() {
  return load<Profile>("/v1/me");
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const interests = String(form.get("interests"))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return submit(() =>
    api<Profile>("/v1/me", "PATCH", {
      displayName: form.get("displayName"),
      interests,
      visitedPlaceIds: form.getAll("visited"),
    }),
  );
}

export default function ProfilePage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const visited = new Set(loaderData.visitedPlaceIds);
  return (
    <>
      <h1>Your profile</h1>
      <Form method="post" className="stack">
        <label>
          Name shown to your groups
          <input
            name="displayName"
            maxLength={100}
            required
            defaultValue={loaderData.displayName}
          />
        </label>
        <label>
          Interests, one per line
          <textarea
            name="interests"
            rows={5}
            defaultValue={loaderData.interests.join("\n")}
          />
        </label>
        <details>
          <summary>Places you have visited ({visited.size})</summary>
          <div className="choices">
            {places.map((place) => (
              <label key={place.id} className="choice">
                <input
                  type="checkbox"
                  name="visited"
                  value={place.id}
                  defaultChecked={visited.has(place.id)}
                />
                {place.name}
              </label>
            ))}
          </div>
        </details>
        <button type="submit" className="primary">
          Save profile
        </button>
        {actionData?.ok && <p role="status">Profile saved.</p>}
        <Problem
          problem={actionData?.ok === false ? actionData.problem : undefined}
        />
      </Form>
    </>
  );
}
