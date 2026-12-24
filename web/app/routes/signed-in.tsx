// The frame of every page that needs an account. The API checks access again;
// this only sends people to the right page.

import { Form, Link, Outlet } from "react-router";
import { load, type Profile } from "../api";
import type { Route } from "./+types/signed-in";

export async function clientLoader() {
  keepInviteToken();
  return load<Profile>("/v1/me");
}

// The invitation token is after "#" and would be lost on the way through
// sign-in.
function keepInviteToken() {
  const { pathname, hash } = window.location;
  const token = new URLSearchParams(hash.slice(1)).get("token");
  if (pathname === "/join" && token)
    sessionStorage.setItem("invite-token", token);
}

export default function SignedIn({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <nav className="row">
        <Link to="/">Groups and trips</Link>
        <Link to="/places">Places</Link>
        <Link to="/your-places">Your places</Link>
        <Link to="/posts">Community</Link>
        <Link to="/companions">Companions</Link>
        <Link to="/profile">{loaderData.displayName}</Link>
        <Form method="post" action="/sign-out">
          <button type="submit">Sign out</button>
        </Form>
      </nav>
      <Outlet />
    </>
  );
}
