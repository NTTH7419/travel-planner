// RFC 9457 problem types from section 2 of docs/contract/save-plan.md, and
// those of docs/contract/planning.md and save-plan-v2.md.

import type { FastifyReply } from "fastify";

const BASE = "https://travel-planner.example/problems/";

export const PROBLEMS = {
  "invalid-json": { status: 400, title: "Malformed JSON" },
  validation: { status: 400, title: "Invalid request" },
  "idempotency-key-missing": {
    status: 400,
    title: "Idempotency-Key required",
  },
  unauthenticated: { status: 401, title: "Not signed in" },
  forbidden: { status: 403, title: "Not allowed" },
  "not-found": { status: 404, title: "Not found" },
  "idempotency-key-reused": { status: 422, title: "Idempotency-Key reused" },
  "plan-rejected": { status: 422, title: "Plan rejected by the validator" },
  "run-in-progress": { status: 409, title: "Run in progress" },
  "run-interrupted": { status: 409, title: "Run interrupted" },
  "trip-in-past": { status: 409, title: "Trip date has passed" },
  "check-in-required": { status: 409, title: "Check-in required" },
  "post-pending": { status: 409, title: "Promotion awaiting approval" },
  "post-not-promotional": { status: 409, title: "Post is already public" },
  "interests-required": { status: 409, title: "Interests required" },
  "proposal-confirmed": { status: 409, title: "Proposal already confirmed" },
  "proposal-not-confirmed": { status: 409, title: "Proposal not confirmed" },
  "stale-context": { status: 409, title: "Planning context changed" },
  "plan-not-saved": { status: 409, title: "Plan not saved yet" },
  "revision-conflict": {
    status: 409,
    title: "Schedule changed by someone else",
  },
  "run-quota-exceeded": { status: 429, title: "Too many runs" },
  "match-quota-exceeded": { status: 429, title: "Too many match scores" },
  internal: { status: 500, title: "Internal error" },
  "weather-unavailable": { status: 503, title: "Weather unavailable" },
  "model-unavailable": { status: 503, title: "Model unavailable" },
} as const;

export type ProblemSlug = keyof typeof PROBLEMS;

export interface FieldError {
  pointer: string;
  detail: string;
  code?: string;
}

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
  errors?: FieldError[];
}

export function problem(
  slug: ProblemSlug,
  detail: string,
  errors?: FieldError[],
): Problem {
  const { status, title } = PROBLEMS[slug];
  return errors
    ? { type: BASE + slug, title, status, detail, errors }
    : { type: BASE + slug, title, status, detail };
}

// Sends a problem details response with the right status and content type.
export function sendProblem(
  reply: FastifyReply,
  slug: ProblemSlug,
  detail: string,
  errors?: FieldError[],
): FastifyReply {
  const body = problem(slug, detail, errors);
  return reply.code(body.status).type("application/problem+json").send(body);
}
