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
import { runRequests } from "./run-requests.js";

// About 2 to 4 model calls per request; 4 seconds apart stays under a free
// tier's 15 requests a minute.
const DEFAULT_PAUSE_MS = 4_000;

const USAGE =
  "usage: npm run agent -- --data <dir> --requests <file> --out <dir> [--pause-ms <ms>]";

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      data: { type: "string" },
      requests: { type: "string" },
      out: { type: "string" },
      "pause-ms": { type: "string" },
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
  const model = new OpenAiCompatibleModel(settings.settings);
  const pauseMs = Number(values["pause-ms"] ?? DEFAULT_PAUSE_MS);
  const options = {
    dataDir: data,
    requestsPath: requests,
    outDir: out,
    model,
    pauseMs,
  };
  const summary = await runRequests(options);
  console.log(
    `${summary.plans} of ${summary.requests} requests produced a plan, with model ${model.name}`,
  );
  if (summary.failed.length === 0) return 0;
  console.log(`no plan for: ${summary.failed.join(", ")} (see run-log.jsonl)`);
  return 1;
}

const code = await main();
process.exitCode = code;
