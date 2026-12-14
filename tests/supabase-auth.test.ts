// Access-token checks with a local key pair. No network.

import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  UnsecuredJWT,
  type JWTPayload,
} from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { supabaseTokens, type VerifyToken } from "../src/auth/supabase.js";
import { createDeployedApp } from "../src/deployed-app.js";

const PROJECT = "https://project.supabase.co";
const SUBJECT = "6f0a2c1e-3b1d-4c59-9a57-0d8f4f1a2b3c";

describe("supabaseTokens", () => {
  let verify: VerifyToken;
  let sign: (claims?: JWTPayload, kid?: string) => Promise<string>;
  let privateKey: CryptoKey;

  beforeAll(async () => {
    const pair = await generateKeyPair("ES256");
    privateKey = pair.privateKey;
    const jwk = {
      ...(await exportJWK(pair.publicKey)),
      kid: "k1",
      alg: "ES256",
    };
    verify = supabaseTokens(PROJECT, createLocalJWKSet({ keys: [jwk] }));
    sign = (claims = {}, kid = "k1") =>
      new SignJWT({
        iss: `${PROJECT}/auth/v1`,
        aud: "authenticated",
        sub: SUBJECT,
        exp: Math.floor(Date.now() / 1000) + 60,
        ...claims,
      })
        .setProtectedHeader({ alg: "ES256", kid })
        .sign(privateKey);
  });

  it("returns the subject of a valid token", async () => {
    expect(await verify(await sign())).toBe(SUBJECT);
  });

  it.each<[string, JWTPayload]>([
    ["an expired token", { exp: 1 }],
    ["a token without an expiry", { exp: undefined }],
    ["another project's token", { iss: "https://other.supabase.co/auth/v1" }],
    ["a token for another audience", { aud: "anon" }],
    ["a token without a subject", { sub: undefined }],
    ["a subject that is not a UUID", { sub: "1" }],
  ])("refuses %s", async (_name, claims) => {
    expect(await verify(await sign(claims))).toBeUndefined();
  });

  it("refuses forged and unsigned tokens, and the PA#2 tokens", async () => {
    const [header, , signature] = (await sign()).split(".");
    const payload = Buffer.from(
      JSON.stringify({ sub: SUBJECT, aud: "authenticated", exp: 9999999999 }),
    ).toString("base64url");
    const unsigned = new UnsecuredJWT({ sub: SUBJECT })
      .setIssuer(`${PROJECT}/auth/v1`)
      .setAudience("authenticated")
      .setExpirationTime("1h")
      .encode();
    for (const token of [
      [header, payload, signature].join("."),
      unsigned,
      await sign({}, "unknown-key"),
      "user-1",
      "a.b.c",
    ])
      expect(await verify(token)).toBeUndefined();
  });

  it("does not treat unreachable keys as a bad token", async () => {
    const offline = supabaseTokens(PROJECT, () =>
      Promise.reject(new Error("no network")),
    );
    await expect(offline(await sign())).rejects.toThrow("no network");
  });
});

describe("the deployment without a database", () => {
  it("still answers 401, and refuses the PA#2 tokens", async () => {
    for (const authorization of [undefined, "Bearer user-1"]) {
      const response = await createDeployedApp().inject({
        url: "/v1/me",
        headers: authorization ? { authorization } : {},
      });
      expect(response.statusCode).toBe(401);
      expect(response.json().type).toContain("/unauthenticated");
    }
  });
});
