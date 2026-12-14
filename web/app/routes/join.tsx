// Opened from an invitation link. signed-in.tsx has stored the token, which
// survives signing in first.

import { Form, redirect } from "react-router";
import { api, submit, type Group } from "../api";
import { Problem } from "../components/problem";
import type { Route } from "./+types/join";

export async function clientAction() {
  const token = sessionStorage.getItem("invite-token") ?? "";
  const result = await submit(() =>
    api<Group>("/v1/groups/join", "POST", { token }),
  );
  if (!result.ok) return result.problem;
  sessionStorage.removeItem("invite-token");
  return redirect(`/groups/${result.value.id}`);
}

export default function Join({ actionData }: Route.ComponentProps) {
  return (
    <>
      <h1>Join a group</h1>
      <p>Other members will see your name and your cap.</p>
      <Form method="post">
        <button type="submit" className="primary">
          Join the group
        </button>
      </Form>
      <Problem problem={actionData} />
    </>
  );
}
