// Fails when a secret reaches the browser.
//   npm run check:bundle                        the local build
//   npm run check:bundle -- --url https://...   what a deployment serves
// It also looks for the exact values of the variables in SECRET_NAMES, when
// the calling process has them.

import { parseArgs } from "node:util";
import {
  findSecrets,
  readBuild,
  readDeployment,
  type KnownSecret,
} from "./bundle-secrets.js";

const SECRET_NAMES = ["MODEL_API_KEY", "DATABASE_URL"];
const BUILD_FOLDER = "web/build/client";

const { values } = parseArgs({ options: { url: { type: "string" } } });

const known: KnownSecret[] = SECRET_NAMES.flatMap((name) => {
  const value = process.env[name];
  return value ? [{ name, value }] : [];
});
const files = values.url
  ? await readDeployment(values.url)
  : await readBuild(BUILD_FOLDER);
const findings = findSecrets(files, known);

for (const { file, reason } of findings)
  console.error(`${file} contains ${reason}`);
if (findings.length > 0) process.exitCode = 1;
else console.log(`No secret in ${files.length} files`);
