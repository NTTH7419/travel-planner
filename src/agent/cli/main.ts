// The agent command:
//
//   npm run agent -- --data data --requests <requests.jsonl> --out <run dir>
//
// It reads the model settings (MODEL_BASE_URL, MODEL_NAME, MODEL_API_KEY)
// from the environment; the npm script loads .env when there is one. Weather
// comes from <data>/weather.json, never the live forecast.

import { parseArgs } from "node:util";
import {
  modelSettingsFrom,
  OpenAiCompatibleModel,
} from "../openai-compatible-model.js";
import { PacedModel } from "../paced-model.js";
import { runRequests } from "./run-requests.js";

// Model calls at least 4.5 seconds apart: about 13 a minute, under a free
// tier's 15. The wait counts in each plan's seconds.
const DEFAULT_GAP_MS = 4_500;

const USAGE =
  "usage: npm run agent -- --data <dir> --requests <file> --out <dir> [--gap-ms <ms>]";

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      data: { type: "string" },
      requests: { type: "string" },
      out: { type: "string" },
      "gap-ms": { type: "string" },
    },
  });
  const { data, requests, out } = values;
  if (!data || !requests || !out) {
    console.error(USAGE);
    return 2;
  }
  const settings = modelSettingsFrom(process.env);
  if (!settings.ok) {
    console.error(`missing model settings: ${settings.missing.join(", ")}`);
    return 2;
  }
  const gapMs = Number(values["gap-ms"] ?? DEFAULT_GAP_MS);
  // NaN would turn the pacing off without a word.
  if (!Number.isFinite(gapMs) || gapMs < 0) {
    console.error(`--gap-ms must be a number of milliseconds\n${USAGE}`);
    return 2;
  }
  const provider = new OpenAiCompatibleModel(settings.settings);
  const model = new PacedModel(provider, gapMs);
  const options = {
    dataDir: data,
    requestsPath: requests,
    outDir: out,
    model,
  };
  const summary = await runRequests(options);
  console.log(
    `${summary.plans} of ${summary.requests} requests produced a plan, with model ${model.name}`,
  );
  const { total, rateLimited, otherFailures } = summary.modelCalls;
  console.log(
    `${total} model calls: ${rateLimited} rate limited (429), ${otherFailures} failed otherwise`,
  );
  if (rateLimited > 0) {
    console.log("the model quota may have run out: check it before a re-run");
  }
  if (summary.failed.length === 0) return 0;
  console.log(`no plan for: ${summary.failed.join(", ")} (see run-log.jsonl)`);
  return 1;
}

const code = await main();
process.exitCode = code;
