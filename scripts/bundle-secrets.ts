// Looks for secrets in the files a browser receives. A finding names the file
// and the kind of secret, never the secret itself.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export interface BrowserFile {
  readonly name: string;
  readonly text: string;
}

export interface KnownSecret {
  readonly name: string;
  readonly value: string;
}

export interface Finding {
  readonly file: string;
  readonly reason: string;
}

const SECRET_SHAPES: readonly { reason: string; pattern: RegExp }[] = [
  { reason: "a model key (sk-...)", pattern: /\bsk-[A-Za-z0-9_-]{20,}/ },
  { reason: "a Google key (AIza...)", pattern: /\bAIza[A-Za-z0-9_-]{35}/ },
  { reason: "a Supabase secret key", pattern: /\bsb_secret_[A-Za-z0-9_-]+/ },
  {
    reason: "a database URL with a password",
    pattern: /\bpostgres(?:ql)?:\/\/[^\s"'`/:]+:[^\s"'`@]+@/,
  },
];

export function findSecrets(
  files: readonly BrowserFile[],
  known: readonly KnownSecret[],
): Finding[] {
  return files.flatMap(({ name, text }) => {
    const byValue = known
      .filter(({ value }) => text.includes(value))
      .map((secret) => `the value of ${secret.name}`);
    const byShape = SECRET_SHAPES.filter(({ pattern }) =>
      pattern.test(text),
    ).map(({ reason }) => reason);
    return [...byValue, ...byShape].map((reason) => ({ file: name, reason }));
  });
}

// An empty or misplaced build must fail the check, not pass it.
function requireJavaScript(files: readonly BrowserFile[], from: string): void {
  if (!files.some(({ name }) => /\.m?js$/.test(name)))
    throw new Error(`No JavaScript found in ${from}`);
}

export async function readBuild(folder: string): Promise<BrowserFile[]> {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  const files = await Promise.all(
    paths.map(async (name) => ({ name, text: await readFile(name, "utf8") })),
  );
  requireJavaScript(files, folder);
  return files;
}

// Reads the page, then every script it or another script mentions. Scripts
// from other origins are not ours and are left out.
export async function readDeployment(url: string): Promise<BrowserFile[]> {
  const start = new URL("/", url);
  const queue = [start.href];
  const seen = new Set(queue);
  const files: BrowserFile[] = [];

  for (const address of queue) {
    // A redirect leads to another page, such as a sign-in page, so fail on it.
    const response = await fetch(address, {
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`${address} answered ${response.status}`);
    const text = await response.text();
    files.push({ name: address, text });

    for (const [, path] of text.matchAll(/["'`]([^"'`\s]+\.m?js)["'`]/g)) {
      if (!/^(?:\.{0,2}\/|https?:)/.test(path!)) continue;
      const next = new URL(path!, address);
      if (next.origin !== start.origin || seen.has(next.href)) continue;
      seen.add(next.href);
      queue.push(next.href);
    }
  }
  requireJavaScript(files, start.href);
  return files;
}
