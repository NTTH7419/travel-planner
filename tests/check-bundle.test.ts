// The bundle check must find a planted key, and must never print it.

import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  findSecrets,
  readBuild,
  readDeployment,
} from "../scripts/bundle-secrets.js";

// Joined at run time, so secret scanners do not flag this file.
const PLANTED = ["sk", "ant", "api03", "x".repeat(40)].join("-");

describe("findSecrets", () => {
  it.each([
    ["a model key", PLANTED],
    ["a Google key", "AIza" + "x".repeat(35)],
    ["a Supabase secret key", "sb_" + "secret_" + "x".repeat(30)],
    ["a database URL", "postgresql" + "://user:password@host:5432/db"],
  ])("finds %s by its shape", (_name, secret) => {
    const found = findSecrets([{ name: "a.js", text: `k="${secret}"` }], []);

    expect(found).toHaveLength(1);
    expect(JSON.stringify(found)).not.toContain(secret);
  });

  it("finds a known value whatever its shape", () => {
    const known = [{ name: "MODEL_API_KEY", value: "plain-looking-value" }];
    const files = [{ name: "a.js", text: "x='plain-looking-value'" }];

    expect(findSecrets(files, known)).toEqual([
      { file: "a.js", reason: "the value of MODEL_API_KEY" },
    ]);
  });

  it("accepts ordinary code and the Supabase publishable key", () => {
    const text = 'const risk="task-1"; const k="sb_publishable_abcdefghijk"';

    expect(findSecrets([{ name: "a.js", text }], [])).toEqual([]);
  });
});

describe("readBuild", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "bundle-"));
  });
  afterEach(() => rm(folder, { recursive: true }));

  it("reads files in nested folders", async () => {
    await mkdir(join(folder, "assets"));
    await writeFile(join(folder, "assets", "a.js"), PLANTED);

    expect(findSecrets(await readBuild(folder), [])).toHaveLength(1);
  });

  it("refuses a build without JavaScript instead of passing it", async () => {
    await writeFile(join(folder, "index.html"), "<p>empty</p>");

    await expect(readBuild(folder)).rejects.toThrow("No JavaScript");
  });
});

describe("readDeployment", () => {
  let server: Server | undefined;
  afterEach(async () => {
    await new Promise((done) => server?.close(done) ?? done(undefined));
  });

  async function serve(pages: Record<string, string>): Promise<string> {
    server = createServer((request, response) => {
      const page = pages[request.url ?? ""];
      response.statusCode = page === undefined ? 404 : 200;
      response.end(page);
    });
    await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it("follows scripts to the chunks they load", async () => {
    const url = await serve({
      "/": '<script type="module" src="/assets/entry.js"></script>',
      "/assets/entry.js": 'import("./route.js"); x="/assets/manifest.js"',
      "/assets/route.js": `k="${PLANTED}"`,
      "/assets/manifest.js": "ok",
    });
    const files = await readDeployment(url);

    expect(files.map((file) => new URL(file.name).pathname).sort()).toEqual([
      "/",
      "/assets/entry.js",
      "/assets/manifest.js",
      "/assets/route.js",
    ]);
    expect(findSecrets(files, [])).toHaveLength(1);
  });

  it("refuses a redirect, such as a sign-in page in front of the site", async () => {
    server = createServer((request, response) => {
      const signIn = request.url === "/sign-in";
      response.writeHead(signIn ? 200 : 302, { location: "/sign-in" });
      response.end('<script src="/sign-in"></script>');
    });
    await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;

    await expect(readDeployment(`http://127.0.0.1:${port}`)).rejects.toThrow(
      "answered 302",
    );
  });

  it("fails when a script cannot be read", async () => {
    const url = await serve({ "/": '<script src="/assets/gone.js"></script>' });

    await expect(readDeployment(url)).rejects.toThrow("404");
  });
});
