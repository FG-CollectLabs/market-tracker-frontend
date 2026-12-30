// Acceptance tests for #305 (return on cash). Synthetic cards only.
// The module under test is src/lib/returnOnCash.ts (see the spec); the
// backend's `roc_excluded` list decides what is hidden, these functions only
// apply it.
import { describe, expect, it } from "vitest";
import type { GradeProfit, GraderProfit, ProfitCard } from "./api";
import { gradeProfitPath } from "./api";
import { DEFAULT_GRADE_PROFIT, gradeProfitError, loadProfitPrefs, parseProfitPrefs, saveProfitPrefs } from "./gradeProfit";
import { defaultSort, fmtRoc, loadLimit, rocFilter, saveLimit, sortRows, ticketSummary } from "./returnOnCash";

interface Row { id: string; g?: Partial<GraderProfit> & Record<string, unknown> }
const get = (r: Row) => r.g as GraderProfit | undefined;
const row = (id: string, g?: Row["g"]): Row => ({ id, g });
const ids = (rs: Row[]) => rs.map((r) => r.id);

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("sortRows (R7)", () => {
  const rows = [
    row("low", { return_on_cash: 1, return_on_cash_30d: 9, profit_cents: 900, return: 0.1 }),
    row("none", {}),
    row("high", { return_on_cash: 5, return_on_cash_30d: 2, profit_cents: 100, return: 0.9 }),
    row("mid", { return_on_cash: 3, return_on_cash_30d: 5, profit_cents: 500, return: 0.5 }),
    row("gone", undefined),
    row("tieA", { return_on_cash: 3, return_on_cash_30d: 5, profit_cents: 500, return: 0.5 }),
  ];
  it.each([
    ["roc", ["high", "mid", "tieA", "low", "none", "gone"]],
    ["roc30", ["low", "mid", "tieA", "high", "none", "gone"]],
    ["profit", ["low", "mid", "tieA", "high", "none", "gone"]],
    ["return", ["high", "mid", "tieA", "low", "none", "gone"]],
  ] as const)("sorts by %s, highest first, missing last, stable", (key, want) => {
    expect(ids(sortRows(rows, get, key))).toEqual(want);
  });
  it("does not change the input", () => {
    const before = ids(rows);
    sortRows(rows, get, "roc");
    expect(ids(rows)).toEqual(before);
  });
});

describe("rocFilter (R8, R9)", () => {
  const rows = [
    row("ok", { return_on_cash: 4 }),
    row("smallProfit", { return_on_cash: 9, roc_excluded: ["profit"] }),
    row("loses", { return_on_cash: 8, roc_excluded: ["stress"] }),
    row("thin", { return_on_cash: 7, roc_excluded: ["thin"] }),
    row("missing", { roc_excluded: ["missing"] }),
  ];
  it("hides profit, stress, missing and thin rows and counts them", () => {
    const r = rocFilter(rows, get, false);
    expect(ids(r.shown)).toEqual(["ok"]);
    expect(r.hiddenCount).toBe(4);
  });
  it("includes thin data when asked, and nothing else", () => {
    const r = rocFilter(rows, get, true);
    expect(ids(r.shown)).toEqual(["ok", "thin"]);
    expect(r.hiddenCount).toBe(3);
  });
  it("keeps the order of the rows it shows", () => {
    expect(ids(rocFilter([rows[3], rows[0]], get, true).shown)).toEqual(["thin", "ok"]);
  });
});

describe("What limits me (R10)", () => {
  it("maps the choice to the default sort", () => {
    expect(defaultSort("cash")).toBe("roc");
    expect(defaultSort("slots")).toBe("profit");
  });
  it("remembers the choice across a reload, and falls back to slots", () => {
    const kv = memory();
    expect(loadLimit(kv)).toBe("slots");
    saveLimit("cash", kv);
    expect(loadLimit(kv)).toBe("cash");
    saveLimit("slots", kv);
    expect(loadLimit(kv)).toBe("slots");
    kv.setItem("fg:what-limits-me-v1", "nonsense");
    expect(loadLimit(kv)).toBe("slots");
    expect(defaultSort(loadLimit(null))).toBe("profit");
  });
});

describe("fmtRoc", () => {
  it("shows a percentage, or a dash when missing", () => {
    expect(fmtRoc(5.09)).toBe("509%");
    expect(fmtRoc(undefined)).toBe("–");
    expect(fmtRoc(null as unknown as undefined)).toBe("–");
  });
});

describe("ticketSummary (R11)", () => {
  // best: one grader's figures. A 10 nets $92.38 in its gain table.
  const best = (billed: "sent" | "graded", over: Partial<GraderProfit> = {}): GraderProfit =>
    ({
      grader: "psa", card_cash_cents: 490, fee_cents: 3200, fee_billed: billed, profit_cents: 3886,
      gains: { rows: [{ outcome: "10", net_cents: 9238 }] },
      ...over,
    }) as unknown as GraderProfit;
  const card = (name: string, b: GraderProfit): ProfitCard =>
    ({ display_key: name, name, number: "1", set_code: "x", set_name: "X", profit: { best: b, graders: [b] } as unknown as GradeProfit });

  it("adds card cash now, fees due later and expected profit", () => {
    const s = ticketSummary([card("a", best("graded")), card("b", best("sent", { profit_cents: 1000 }))]);
    expect(s.cardCashNowCents).toBe(490 + 490 + 3200); // "when sent" fees count as cash now
    expect(s.feesLaterCents).toBe(3200);
    expect(s.profitCents).toBe(3886 + 1000);
    expect(s.leftOut).toEqual([]);
  });
  it("rounds the 10s needed to pay the fees up", () => {
    // fees 6400 ÷ net of a 10 9238 = 0.69 -> 1; three cards: 9600 ÷ 9238 -> 2
    expect(ticketSummary([card("a", best("graded")), card("b", best("graded"))]).tensToPay).toBe(1);
    expect(ticketSummary([card("a", best("graded")), card("b", best("graded")), card("c", best("graded"))]).tensToPay).toBe(2);
  });
  it("names cards with missing figures and never counts them as $0", () => {
    const s = ticketSummary([card("a", best("graded")), card("gap", best("graded", { profit_cents: undefined })), card("nofee", best("graded", { fee_cents: undefined }))]);
    expect(s.leftOut).toEqual(["gap", "nofee"]);
    expect(s.profitCents).toBe(3886);
    expect(s.cardCashNowCents).toBe(490);
    expect(s.feesLaterCents).toBe(3200);
  });
});

describe("route and settings (R2, R3, R13)", () => {
  it("reads the route, defaulting to direct", () => {
    expect(parseProfitPrefs(null)).toEqual({ payout: "cash", ship: "single", route: "direct" });
    expect(parseProfitPrefs('{"route":"fanatics"}').route).toBe("fanatics");
    expect(parseProfitPrefs('{"route":"x"}').route).toBe("direct");
    const kv = memory();
    saveProfitPrefs({ payout: "cash", ship: "single", route: "fanatics" }, kv);
    expect(loadProfitPrefs(kv).route).toBe("fanatics");
  });
  it("adds route=fanatics last, only when it isn't direct", () => {
    const p = gradeProfitPath as unknown as (...a: unknown[]) => string;
    expect(p("cash", "single")).toBe("/v1/admin/grade-profit?payout=cash&ship=single");
    expect(p("cash", "single", undefined, "direct")).toBe("/v1/admin/grade-profit?payout=cash&ship=single");
    expect(p("cash", "single", undefined, "fanatics")).toBe("/v1/admin/grade-profit?payout=cash&ship=single&route=fanatics");
    expect(p("fancash", "combined", "sv8", "fanatics")).toBe("/v1/admin/grade-profit?payout=fancash&ship=combined&set=sv8&route=fanatics");
  });
  it("has the backend defaults", () => {
    const d = DEFAULT_GRADE_PROFIT as unknown as Record<string, unknown>;
    expect(d.selling_days).toBe(14);
    expect(d.billed_when).toEqual({ psa_direct: "graded", psa_fanatics: "graded", cgc_direct: "sent", cgc_fanatics: "graded" });
    expect(d.roc_min_profit_cents).toBe(1000);
    expect(d.thin_sales_under).toBe(10);
    expect(d.tier_s_cash).toEqual({ on: false, min_profit_cents: 2500, min_return_on_cash: 3, min_chance: 0.5, min_graded: 75, need_stress: true });
    expect(gradeProfitError(DEFAULT_GRADE_PROFIT)).toBeNull();
  });
  it.each([
    [{ selling_days: -1 }, true], [{ selling_days: 0 }, false], [{ selling_days: 90 }, false], [{ selling_days: 91 }, true],
    [{ billed_when: { psa_direct: "never", psa_fanatics: "graded", cgc_direct: "sent", cgc_fanatics: "graded" } }, true],
    [{ tier_s_cash: { on: false, min_profit_cents: 2500, min_return_on_cash: 101, min_chance: 0.5, min_graded: 75, need_stress: true } }, true],
    [{ tier_s_cash: { on: false, min_profit_cents: 2500, min_return_on_cash: 3, min_chance: 1.5, min_graded: 75, need_stress: true } }, true],
    [{ roc_min_profit_cents: -1 }, true],
  ])("validates %j (error: %s)", (patch, bad) => {
    const err = gradeProfitError({ ...DEFAULT_GRADE_PROFIT, ...patch } as typeof DEFAULT_GRADE_PROFIT);
    expect(err !== null).toBe(bad);
  });
});
