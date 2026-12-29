import type { Grader } from "./api";

// "Return part of shipping" per grader (Pricing API 1.41): the part of
// ship_cents that is the trip back. The submission planner takes it off when
// PSA slabs stay in the PSA vault. 0 or absent = not set. Same range as the
// backend (tracked.Settings validate): 0 to the grader's ship_cents.

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

// A copy of g with return_ship_cents set when cents is above 0; otherwise
// without the key, so an unset value sends the same body as before.
export function withReturnShip(g: Grader, cents: number): Grader {
  const { return_ship_cents: _old, ...rest } = g;
  void _old;
  return Number.isFinite(cents) && cents > 0 ? { ...rest, return_ship_cents: Math.round(cents) } : rest;
}

// The first grader (PSA first, then by id, as the page lists them) whose
// return part is negative, not whole cents or more than its shipping.
export function returnShipError(graders: Record<string, Grader>): string | null {
  const ids = Object.keys(graders).sort((a, b) => (a === "psa" ? -1 : b === "psa" ? 1 : a.localeCompare(b)));
  for (const id of ids) {
    const g = graders[id];
    const ret = g.return_ship_cents ?? 0;
    const name = g.name || id.toUpperCase();
    if (!Number.isInteger(ret) || ret < 0) return `${name}: return part of shipping must be $0 or more`;
    if (ret > g.ship_cents) return `${name}: return part of shipping (${usd(ret)}) can't be more than shipping & logistics (${usd(g.ship_cents)})`;
  }
  return null;
}
