import { redirect } from "react-router";
import { signOut } from "../session";

export async function clientAction() {
  await signOut();
  return redirect("/sign-in");
}

// Opening the address by hand signs nobody out.
export function clientLoader() {
  return redirect("/");
}
