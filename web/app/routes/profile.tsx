import { Form, Link } from "react-router";
import places from "virtual:place-names";
import { api, load, submit, type Profile, type YourPlaces } from "../api";
import { Problem } from "../components/problem";
import type { Route } from "./+types/profile";

export async function clientLoader() {
  const [profile, account, yourPlaces] = await Promise.all([
    load<Profile>("/v1/me"),
    load<{ role: "member" | "business" | "admin" }>("/v1/me/role"),
    load<YourPlaces>("/v1/me/places"),
  ]);
  return { ...profile, role: account.role, checkIns: yourPlaces.checkIns };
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
  const checkIns = new Set(loaderData.checkIns.map((place) => place.id));
  return (
    <>
      <h1>Your profile</h1>
      <p>Account role: {loaderData.role}</p>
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
          <p>
            Check-ins are managed under{" "}
            <Link to="/your-places">Your places</Link>.
          </p>
          <div className="choices">
            {places.map((place) => (
              <label key={place.id} className="choice">
                <input
                  type="checkbox"
                  name="visited"
                  value={place.id}
                  defaultChecked={visited.has(place.id)}
                  disabled={checkIns.has(place.id)}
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
