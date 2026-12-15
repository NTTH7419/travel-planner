import { Form, redirect, useNavigation } from "react-router";
import { safeNext, signIn } from "../session";
import type { Route } from "./+types/sign-in";

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const error = await signIn(
    String(form.get("email")),
    String(form.get("password")),
  );
  if (error) return { error };
  return redirect(safeNext(new URL(request.url).searchParams.get("next")));
}

export default function SignIn({ actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <h1>Sign in</h1>
      <Form method="post" className="stack narrow">
        <label>
          Email
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          Sign in
        </button>
        {actionData && (
          <p className="problem" role="alert">
            {actionData.error}
          </p>
        )}
      </Form>
    </>
  );
}
