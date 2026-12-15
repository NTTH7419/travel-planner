// Sends forbidden schedules and forbidden requests to Save v2 and the plan
// reads, and checks that each is refused with the rule the contracts name.
//   ATTACK_OWNER_TOKEN=... ATTACK_MEMBER_TOKEN=... ATTACK_OUTSIDER_TOKEN=... \
//   npm run attack -- --url https://... --plan <draft planId> --group <groupId>
//
// The owner made the draft; the member is in the same group; the outsider is
// not. Tokens come from the environment, never from arguments or files.
// The last steps Save the draft for real, which shares it with the group.

import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import {
  forbiddenSchedules,
  saveStops,
  type Stop,
} from "./attack-schedules.js";

const { values } = parseArgs({
  options: {
    url: { type: "string" },
    plan: { type: "string" },
    group: { type: "string" },
    data: { type: "string", default: "data" },
  },
});
if (!values.url || !values.plan || !values.group) {
  throw new Error("--url, --plan and --group are required");
}
const origin = values.url;
const planId = Number(values.plan);
const planPath = `/v2/plans/${planId}`;
const savePath = `${planPath}/save`;
const groupListPath = `/v2/groups/${values.group}/plans`;

const owner = tokenFrom("ATTACK_OWNER_TOKEN");
const member = tokenFrom("ATTACK_MEMBER_TOKEN");
const outsider = tokenFrom("ATTACK_OUTSIDER_TOKEN");

const catalog = new CatalogStore(loadCatalogFiles(values.data));
const failures: string[] = [];

interface Answer {
  status: number;
  headers: Headers;
  body: unknown;
}

interface PlanBody {
  id: number;
  status: string;
  revision: number;
  stops: Stop[];
}

interface PlanPage {
  items: { id: number }[];
}

function tokenFrom(name: string): string {
  const token = process.env[name];
  if (!token) throw new Error(`${name} is not set`);
  return token;
}

async function ask(
  method: "GET" | "POST",
  path: string,
  token: string | null,
  body?: unknown,
  idempotencyKey?: string,
): Promise<Answer> {
  const headers: Record<string, string> = {};
  if (token !== null) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  if (idempotencyKey !== undefined) headers["idempotency-key"] = idempotencyKey;
  const response = await fetch(new URL(path, origin), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: parsed(text),
  };
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function report(what: string, passed: boolean, got: string): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${what} (${got})`);
  if (!passed) failures.push(what);
}

function problemType(answer: Answer): string {
  const contentType = answer.headers.get("content-type") ?? "";
  if (!contentType.includes("application/problem+json")) return "not a problem";
  const type = (answer.body as { type?: string }).type ?? "";
  return type.split("/").at(-1) ?? "";
}

function ruleCodes(answer: Answer): string[] {
  const body = answer.body as { code?: string; errors?: { code?: string }[] };
  const codes = (body.errors ?? []).map((error) => error.code ?? "");
  if (body.code) codes.push(body.code);
  return codes.filter((code) => code !== "");
}

async function expectProblem(
  what: string,
  answer: Promise<Answer>,
  status: number,
  slug: string,
): Promise<void> {
  const got = await answer;
  const type = problemType(got);
  report(what, got.status === status && type === slug, `${got.status} ${type}`);
}

async function expectRefusedSchedule(
  what: string,
  stops: Stop[],
  code: string,
): Promise<void> {
  const got = await ask("POST", savePath, owner, { stops }, randomUUID());
  const type = problemType(got);
  const codes = ruleCodes(got);
  const passed =
    got.status === 422 && type === "plan-rejected" && codes.includes(code);
  report(what, passed, `${got.status} ${type} [${codes.join(", ")}]`);
}

async function timesListed(token: string): Promise<number> {
  const got = await ask("GET", groupListPath, token);
  if (got.status !== 200) return -1;
  const page = got.body as PlanPage;
  return page.items.filter((item) => item.id === planId).length;
}

// 1. The owner reads the draft the attacks start from.
const start = await ask("GET", planPath, owner);
if (start.status !== 200) {
  throw new Error(`the owner cannot read plan ${planId}: ${start.status}`);
}
const draft = start.body as PlanBody;
if (draft.status !== "draft") {
  throw new Error(
    `plan ${planId} is ${draft.status}; the attacks need a draft`,
  );
}
const draftStops = saveStops(draft.stops);

// 2. Nobody but the owner sees or saves the draft.
console.log("Before Save");
await expectProblem(
  "the member reads the draft",
  ask("GET", planPath, member),
  404,
  "not-found",
);
await expectProblem(
  "an outsider reads the draft",
  ask("GET", planPath, outsider),
  404,
  "not-found",
);
const listedBefore = await timesListed(member);
report(
  "the group's list leaves the draft out",
  listedBefore === 0,
  `listed ${listedBefore}`,
);
await expectProblem(
  "an outsider reads the group's list",
  ask("GET", groupListPath, outsider),
  404,
  "not-found",
);
await expectProblem(
  "Save with no session",
  ask("POST", savePath, null, { stops: draftStops }, randomUUID()),
  401,
  "unauthenticated",
);
await expectProblem(
  "Save from outside the group",
  ask("POST", savePath, outsider, { stops: draftStops }, randomUUID()),
  404,
  "not-found",
);
await expectProblem(
  "the member saves the owner's draft",
  ask("POST", savePath, member, { stops: draftStops }, randomUUID()),
  404,
  "not-found",
);

// 3. Each forbidden schedule is refused with its rule.
console.log("Forbidden schedules");
for (const attack of forbiddenSchedules(draft.stops, catalog)) {
  if (attack.kind === "skip") {
    console.log(`skip ${attack.name}: ${attack.reason}`);
    continue;
  }
  await expectRefusedSchedule(attack.name, attack.stops, attack.expectedCode);
}
const afterRefusals = await ask("GET", planPath, owner);
const stillDraft = (afterRefusals.body as PlanBody).status === "draft";
report(
  "the refusals left the plan a draft",
  stillDraft,
  (afterRefusals.body as PlanBody).status,
);

// 4. The owner saves the draft, then presses Save again with the same key.
console.log("Save");
const key = randomUUID();
const first = await ask("POST", savePath, owner, { stops: draftStops }, key);
const saved = first.body as PlanBody;
report(
  "the owner saves the draft",
  first.status === 200 && saved.status === "saved",
  `${first.status} ${saved.status}`,
);
const second = await ask("POST", savePath, owner, { stops: draftStops }, key);
const replayed = second.headers.get("idempotent-replayed") === "true";
const sameRevision = (second.body as PlanBody).revision === saved.revision;
report(
  "Save twice gives one schedule",
  second.status === 200 && replayed && sameRevision,
  `${second.status} replayed=${replayed}`,
);

// 5. After Save the group sees exactly one plan, and only the owner edits it.
console.log("After Save");
const memberRead = await ask("GET", planPath, member);
report(
  "the member reads the saved plan",
  memberRead.status === 200,
  `${memberRead.status}`,
);
const listedAfter = await timesListed(member);
report(
  "the group's list shows the plan once",
  listedAfter === 1,
  `listed ${listedAfter}`,
);
await expectProblem(
  "the member saves the owner's plan",
  ask("POST", savePath, member, { stops: draftStops }, randomUUID()),
  403,
  "forbidden",
);

if (failures.length > 0) process.exitCode = 1;
