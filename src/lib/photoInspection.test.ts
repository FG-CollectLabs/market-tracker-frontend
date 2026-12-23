import { describe, expect, it } from "vitest";
import type { PIFeedback, PIListingStatus } from "./api";
import {
  buttonState, chipText, circleFor, decisionOf, estimateText, findingLabel, hasCurrent, itemReason, matchesVerdict, needsInspection,
  passReminder, peerTileFor, placeText, progressCounts, scopeForBatch, sortByVerdict, tileFor, unreadableList, VERDICT_FILTERS, VERDICT_HINT,
  VERDICT_LABEL,
} from "./photoInspection";

const st = (v?: PIListingStatus["final_verdict"], current = true): PIListingStatus => ({ copy_id: 1, final_verdict: v, current, headline: "h" });

describe("labels (R35)", () => {
  it("never says clean, ok or good", () => {
    const all = [...Object.values(VERDICT_LABEL), ...Object.values(VERDICT_HINT), ...VERDICT_FILTERS.map((f) => f[1])].join(" ").toLowerCase();
    for (const w of ["clean", " ok", "good", "mint"]) expect(all).not.toContain(w);
    expect(VERDICT_LABEL.no_red_flags).toBe("No red flags visible");
  });
  it.each([
    ["skip", "Back top-left corner cut flat", "Skip: back top-left corner cut flat"],
    ["no_red_flags", "No red flags visible (2 areas unreadable)", "No red flags visible (2 areas unreadable)"],
    ["look_closer", "", "Look closer"],
  ] as const)("chipText(%s, %s)", (v, h, want) => expect(chipText(v, h)).toBe(want));
});

describe("sorting and filtering (R34)", () => {
  it("sorts skip, look closer, cannot judge, no red flags, not inspected", () => {
    const rows = [
      { k: "n", s: undefined }, { k: "nr", s: st("no_red_flags") }, { k: "s", s: st("skip") },
      { k: "c", s: st("cannot_judge") }, { k: "l", s: st("look_closer") }, { k: "s2", s: st("skip") },
    ];
    expect(sortByVerdict(rows, (r) => r.s).map((r) => r.k)).toEqual(["s", "s2", "l", "c", "nr", "n"]);
  });
  it("filters", () => {
    expect(matchesVerdict(st("skip"), "skip")).toBe(true);
    expect(matchesVerdict(st("skip"), "look_closer")).toBe(false);
    expect(matchesVerdict(undefined, "none")).toBe(true);
    expect(matchesVerdict(st("skip"), "none")).toBe(false);
    expect(matchesVerdict(undefined, "")).toBe(true);
  });
});

describe("the batch (R28-R31)", () => {
  const rows = [
    { listing_id: "1" }, { listing_id: "2", manual: true }, { listing_id: "3" }, { listing_id: "4", hasCopy: false }, { listing_id: "5" },
  ];
  const status = { "ebay:3": st("skip"), "ebay:5": st("skip", false) };
  it("N counts copies without a current inspection", () => {
    expect(hasCurrent(status["ebay:3"])).toBe(true);
    expect(hasCurrent(status["ebay:5"])).toBe(false); // photos changed: not current
    expect(needsInspection(rows, status)).toBe(3);
  });
  it("leaves out manual centering unless included, and says why", () => {
    const s = scopeForBatch(rows, status, false);
    expect(s.listings.map((l) => l.listing_id)).toEqual(["1", "5"]);
    expect(s.leftOut).toEqual({ manual_centering: 1, current: 1, no_copy: 1 });
    expect(scopeForBatch(rows, status, true).listings.map((l) => l.listing_id)).toEqual(["1", "2", "5"]);
  });
  it("button disabled with a reason", () => {
    const ok = { paused: false, daily_cap: 40, left: 10 };
    expect(buttonState(3, ok)).toEqual({ disabled: false, why: "" });
    expect(buttonState(0, ok).why).toMatch(/already has a current inspection/);
    expect(buttonState(3, { ...ok, paused: true }).why).toMatch(/paused on the tracker/);
    expect(buttonState(3, { ...ok, left: 0 }).why).toMatch(/AI limit reached/);
    expect(buttonState(3, { ...ok, pregrader: { mode: "paused", daily_cap: 40, used_today: 0, left: 40, app_cap: 40, app_used_today: 0 } }).why).toMatch(/pre-grader/);
  });
  it("estimate text", () => {
    expect(estimateText({ counts: { copies: 12 }, estimate: { tokens_per_copy: 15000, copies: 12, tokens: 180000, is_default: false }, tracker: { daily_cap: 40, used_today: 5, left: 35 } }))
      .toBe("12 copies · about 180k tokens (15k a copy, from recent runs) · 35 of 40 left today");
    const d = estimateText({ counts: { copies: 7 }, estimate: { tokens_per_copy: 20000, copies: 5, tokens: 100000, is_default: true }, tracker: { daily_cap: 40, used_today: 35, left: 5 } });
    expect(d).toContain("a default");
    expect(d).toContain("only the first 5");
  });
});

describe("progress (R32, R33)", () => {
  it("counts", () => {
    expect(progressCounts({ counts: { done: 3, queued: 4, failed: 1 } })).toEqual({ done: 3, running: 0, failed: 1, waiting: 4, skipped: 0, cancelled: 0 });
  });
  it.each([
    [["ai_limit", "tracker_cap"], "AI limit reached"],
    [["cap_reached"], "AI limit reached"],
    [["reused"], "reused: no AI call"],
    [["invalid_output: verdict"], "the AI's answer was malformed twice"],
    [["something_new"], "something new"],
  ])("itemReason(%j)", (reasons, want) => expect(itemReason({ reasons, state: "skipped" })).toBe(want));
});

describe("report", () => {
  it("circle around the box, in display pixels", () => {
    const big = circleFor([0.4, 0.4, 0.6, 0.6], { w: 360, h: 360 })!;
    expect(big.cx).toBeCloseTo(180);
    expect(big.cy).toBeCloseTo(180);
    expect(big.r).toBeCloseTo(42);
    const c = circleFor([0.4, 0.4, 0.6, 0.6], { w: 360, h: 360 }, 0.5)!;
    expect(c.cx).toBeCloseTo(90);
    expect(circleFor(undefined, { w: 1, h: 1 })).toBeNull();
    expect(circleFor([0.5, 0.5, 0.5, 0.5], { w: 100, h: 100 })!.r).toBe(10); // never a dot
  });
  it("Gixen reminder only on Bidding (R38)", () => {
    expect(passReminder({ status: "interested", max_bid_cents: 1000, reviewed_at: "" })).toMatch(/Gixen snipe is separate and still active/);
    expect(passReminder({ status: "shortlist", reviewed_at: "" })).toBe("");
    expect(passReminder({ status: "interested", result: "won", reviewed_at: "" })).toBe("");
    expect(passReminder(undefined)).toBe("");
  });
  const fb = (id: number, kind: string, label: string, at: string, idx?: number): PIFeedback =>
    ({ id, inspection_id: 9, kind, label, created_at: at, created_by: "p", finding_index: idx });
  it("Phil's latest decision wins (R37, R45)", () => {
    expect(decisionOf([fb(1, "decision", "pass", "2026-12-20"), fb(2, "decision", "keep_bidding", "2026-12-21"), fb(3, "finding", "right", "2026-12-22", 0)])).toBe("keep_bidding");
    expect(decisionOf([])).toBeUndefined();
    expect(findingLabel([fb(1, "finding", "right", "2026-12-20", 0), fb(2, "finding", "false_alarm", "2026-12-21", 0)], 9, 0)).toBe("false_alarm");
    expect(findingLabel([fb(1, "finding", "right", "2026-12-20", 1)], 9, 0)).toBeUndefined();
  });
  it("unreadable areas from the model and the measurement (R39)", () => {
    const u = unreadableList({
      raw_output: { verdict: "no_red_flags", headline: "", findings: [], look_at_first: [], unreadable: [{ location: "back_edge_bottom", why: "glare" }, { location: "back corner bottom-right", why: "glare" }] },
      measurements: { sides: { back: { bottom_right: { unreadable: true, why: "glare" }, top_left: { inward_mm: 0.05 } } } },
    });
    expect(u).toEqual([{ location: "back edge bottom", why: "glare" }, { location: "back corner bottom-right", why: "glare" }]);
  });
  it("tiles", () => {
    const tiles = [
      { id: "back_corner_top_left", side: "back", kind: "corner", position: "top_left", w: 360, h: 360 },
      { id: "back_whole_side", side: "back", kind: "whole", position: "side", w: 800, h: 1092 },
      { id: "peer_corner_top_left", side: "peer", kind: "corner", position: "top_left", w: 360, h: 360, peer_copy_id: 4 },
    ] as const;
    const ts = tiles.map((t) => ({ ...t }));
    expect(tileFor(ts, "back_corner_top_left")?.id).toBe("back_corner_top_left");
    expect(tileFor(ts, "nope", "back", "corner_top_left")?.id).toBe("back_corner_top_left");
    expect(tileFor(ts, undefined, "back", "surface")?.id).toBe("back_whole_side");
    expect(peerTileFor(ts, ts[0])?.peer_copy_id).toBe(4);
    expect(peerTileFor(ts, ts[1])).toBeUndefined();
    expect(placeText("corner_top_left")).toBe("corner top-left");
  });
});
