// get_menu: everything a place sells, with its unit price. Prices are for
// choosing; any total is computed only by compute_cost. See section 6 of
// docs/contract/eval.md.

import { z } from "zod";
import type { ToolResult } from "../limited-toolbox.js";
import { checkArgs, nonEmptyText, type ToolSession } from "./tool.js";

const menuArgs = z.strictObject({ place: nonEmptyText });

export function getMenu(raw: unknown, session: ToolSession): ToolResult {
  const args = checkArgs(menuArgs, raw);
  if (!args.ok) return args;
  const { place } = args.value;
  const { catalog } = session;
  if (!catalog.hasPlace(place)) {
    return { ok: false, error: '"place" is not a known place' };
  }
  const items = catalog
    .menuForPlace(place)
    .map(({ id, name, kind, priceVnd }) => ({
      id,
      name,
      kind,
      priceVnd,
    }));
  return { ok: true, value: { place, items } };
}
