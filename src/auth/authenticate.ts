// Who is calling. Every endpoint except Save v1 gets its user ID from here,
// and only from the Authorization header.

import type { FastifyRequest } from "fastify";
import { ProblemError } from "../shared/problem-error.js";
import { userFromAuthorization, type TokenStore } from "./auth.tokens.js";

// The user's numeric ID, or undefined when the header proves nobody.
export type Authenticate = (
  authorization: string | undefined,
) => Promise<number | undefined>;

export function seededTokens(tokens: TokenStore): Authenticate {
  return (authorization) =>
    Promise.resolve(userFromAuthorization(authorization, tokens));
}

export async function requireUser(
  request: FastifyRequest,
  authenticate: Authenticate,
): Promise<number> {
  const userId = await authenticate(request.headers.authorization);
  if (userId !== undefined) return userId;
  throw new ProblemError(
    "unauthenticated",
    "Send Authorization: Bearer <token>",
  );
}
