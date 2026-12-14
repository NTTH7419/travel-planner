// Checks that a deployment runs the expected commit and routes requests as
// vercel.json describes.
//   npm run check:deployment -- --url https://... [--revision <commit>]

import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { url: { type: "string" }, revision: { type: "string" } },
});
if (!values.url) throw new Error("--url is required");
const origin = values.url;

const failures: string[] = [];

async function check(
  what: string,
  path: string,
  init: RequestInit,
  accepts: (response: Response, body: string) => boolean,
): Promise<void> {
  const response = await fetch(new URL(path, origin), {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.text();
  const passed = accepts(response, body);
  console.log(`${passed ? "ok  " : "FAIL"} ${what} (${response.status})`);
  if (!passed) failures.push(what);
}

function isNotFoundProblem(response: Response, body: string): boolean {
  const type = response.headers.get("content-type") ?? "";
  return (
    response.status === 404 &&
    type.includes("application/problem+json") &&
    (JSON.parse(body) as { type: string }).type.endsWith("/not-found")
  );
}

const isPage = (response: Response, body: string) =>
  response.status === 200 && body.includes("<title>AI Travel Planner</title>");

await check("the home page loads", "/", {}, isPage);
await check("a nested page loads directly", "/trips/1", {}, isPage);
await check(
  "an unknown /v1 path is a problem",
  "/v1/unknown",
  {},
  isNotFoundProblem,
);
await check(
  "an unknown /v2 path is a problem",
  "/v2/unknown",
  {},
  isNotFoundProblem,
);
await check(
  "Save v1 is not exposed",
  "/v1/plans/1/save",
  { method: "POST", headers: { authorization: "Bearer user-1" } },
  isNotFoundProblem,
);
await check(
  "the PA#2 test tokens do not sign anyone in",
  "/v1/me",
  { headers: { authorization: "Bearer user-1" } },
  (response) =>
    response.status === 401 &&
    response.headers.get("www-authenticate") === "Bearer",
);
if (values.revision) {
  const expected = values.revision;
  await check(
    "the deployed commit is the checked one",
    "/revision.txt",
    { cache: "no-store" },
    (response, body) => response.ok && body.trim() === expected,
  );
}

if (failures.length > 0) process.exitCode = 1;
