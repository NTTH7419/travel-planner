// Asks a deployment whether it meets its service level objective, for the
// scheduled alert in .github/workflows/slo.yml. It needs no key, no account
// and no installed package:
//   node scripts/check-slo.ts --url https://... [--within-seconds 1]
//
// Exit 1 when the SLO is breached or cannot be read: a deployment that does
// not answer is not meeting it either. The report goes to stdout.

import { parseArgs } from "node:util";

interface Slo {
  target: number;
  withinSeconds: number;
  windowDays: number;
  ended: number;
  good: number;
  status: "ok" | "breached" | "no-data";
  lastMissAt: string | null;
  checkedAt: string;
}

const { values } = parseArgs({
  options: {
    url: { type: "string" },
    "within-seconds": { type: "string" },
  },
});
if (!values.url) throw new Error("--url is required");
const url = new URL("/v1/slo", values.url);
const rehearsal = values["within-seconds"];
if (rehearsal) url.searchParams.set("withinSeconds", rehearsal);

try {
  const slo = await readSlo();
  if (rehearsal) {
    console.log(
      `**Rehearsal**, started by hand with a ${rehearsal}-second limit.\n`,
    );
  }
  console.log(`- Status: **${slo.status}**`);
  console.log(
    `- ${slo.good} of ${slo.ended} runs returned a plan within ${slo.withinSeconds} s, over ${slo.windowDays} days`,
  );
  console.log(`- Target: ${slo.target * 100}%`);
  console.log(`- Last miss started: ${slo.lastMissAt ?? "none"}`);
  console.log(`- Checked at: ${slo.checkedAt}`);
  if (slo.status === "breached") process.exitCode = 1;
} catch (error) {
  const reason = error instanceof Error ? error.message : "unknown error";
  console.log(`- The SLO could not be read: ${reason}`);
  console.log(`- Checked at: ${new Date().toISOString()}`);
  process.exitCode = 1;
}

async function readSlo(): Promise<Slo> {
  // A cold start can take a while; the markers wait 60 seconds too.
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok)
    throw new Error(`${url.pathname} answered ${response.status}`);
  return (await response.json()) as Slo;
}
