// What the model's tokens cost at list price, and the caps on our key. The
// prices and the reasoning are in the README, "Model spending cap".

const USD_PER_INPUT_TOKEN = 0.3 / 1_000_000;
const USD_PER_OUTPUT_TOKEN = 2.5 / 1_000_000;

// The key's project has no billing account, so it can never be charged.
export const SPENDING_CAP_VND = 0;
export const BILLED_VND = 0;
// What can run out instead: the free tier's requests a day, per project.
export const FREE_REQUESTS_PER_DAY = 500;

export function listPriceUsd(
  promptTokens: number,
  completionTokens: number,
): number {
  const input = promptTokens * USD_PER_INPUT_TOKEN;
  const output = completionTokens * USD_PER_OUTPUT_TOKEN;
  return Math.round((input + output) * 1_000_000) / 1_000_000;
}
