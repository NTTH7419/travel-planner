// Checks Supabase Auth access tokens with the project's public keys. Supabase
// keeps the passwords; this server never sees one.

import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";
import type { Authenticate } from "./authenticate.js";

// The subject (a UUID) of a valid token, or undefined for any other token.
export type VerifyToken = (token: string) => Promise<string | undefined>;

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// The token is at fault. Anything else, such as unreachable keys, is our
// failure and must not look like a sign-out.
const BAD_TOKEN = [
  errors.JWSInvalid,
  errors.JWTInvalid,
  errors.JWTExpired,
  errors.JWTClaimValidationFailed,
  errors.JWSSignatureVerificationFailed,
  errors.JWKSNoMatchingKey,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
];

export function supabaseTokens(
  projectUrl: string,
  keys: JWTVerifyGetKey = createRemoteJWKSet(
    new URL("/auth/v1/.well-known/jwks.json", projectUrl),
  ),
): VerifyToken {
  const issuer = new URL("/auth/v1", projectUrl).href;
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience: "authenticated",
        algorithms: ["ES256", "RS256"],
        requiredClaims: ["sub", "exp"],
      });
      return UUID.test(payload.sub!) ? payload.sub : undefined;
    } catch (error) {
      if (BAD_TOKEN.some((kind) => error instanceof kind)) return undefined;
      throw error;
    }
  };
}

export interface SignedInUsers {
  // The user's numeric ID. The first valid request of a subject creates them.
  idOf(subject: string): Promise<number>;
}

export function verifiedTokens(
  verify: VerifyToken,
  users: SignedInUsers,
): Authenticate {
  return async (authorization) => {
    const token = /^Bearer (\S+)$/i.exec(authorization ?? "")?.[1];
    const subject = token && (await verify(token));
    return subject ? users.idOf(subject) : undefined;
  };
}
