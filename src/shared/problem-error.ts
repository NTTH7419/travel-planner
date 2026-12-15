// Thrown by a service or controller to end a request with a problem. The error
// handler in http.ts turns it into the response.

import type { FieldError, ProblemSlug } from "./problems.js";

export class ProblemError extends Error {
  constructor(
    readonly slug: ProblemSlug,
    readonly detail: string,
    readonly errors?: FieldError[],
  ) {
    super(detail);
    this.name = "ProblemError";
  }
}

export function invalid(errors: FieldError[]): ProblemError {
  const count =
    errors.length === 1 ? "1 field is" : `${errors.length} fields are`;
  return new ProblemError("validation", `${count} invalid`, errors);
}
