import { describe, expect, it } from "vitest";
import { firstNofM } from "./aiCentering";

// R14: "first N of M" in the AI centering confirm box. N = distinct copies in the prepared items,
// capped at the token budget's fit when a budget decides (and it's not a trial). M = copies in view.
const items = (n: number) => Array.from({ length: n }, (_, i) => ({ copy_id: i + 1 }));
const prep = (o: Record<string, unknown>) => o as never;
const nm = (r: unknown) => r as { n: number; m: number };

describe("firstNofM (R14)", () => {
  it("a fit below the copies: first fit of M", () => {
    const r = nm(firstNofM(prep({ items: items(200), tokens: { decides: true, trial: false, estimate: { fit: 120 } } }), 300));
    expect(r).toEqual({ n: 120, m: 300 });
  });
  it("budgets off: N is the copies sent", () => {
    expect(nm(firstNofM(prep({ items: items(200), tokens: { decides: false, estimate: { fit: 50 } } }), 300))).toEqual({ n: 200, m: 300 });
  });
  it("a trial ignores fit", () => {
    expect(nm(firstNofM(prep({ items: items(200), tokens: { decides: true, trial: true, estimate: { fit: 50 } } }), 300))).toEqual({ n: 200, m: 300 });
  });
  it("counts distinct copies, not sides", () => {
    const sides = [{ copy_id: 1 }, { copy_id: 1 }, { copy_id: 2 }];
    expect(nm(firstNofM(prep({ items: sides }), 3)).n).toBe(2);
  });
  it("a view that fits is not 'first N of M'", () => {
    const r = nm(firstNofM(prep({ items: items(10) }), 10));
    expect(r.n).toBe(r.m);
  });
});
