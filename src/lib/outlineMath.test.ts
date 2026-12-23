// Acceptance tests for fg-collect-core / collectibles-hq#51 (outline strips, drag, nudge, live numbers).
// Pure logic only: the views, handles and keyboard are checked by eye (no DOM framework).
// The same cases run in fg-collect-admin (tests/outlineMath.test.mjs).
import { describe, expect, it } from "vitest";
import {
  affineView, applyGrab, baseDraft, borderWidths, bandState, couldCross, cornerRect, cssMatrix3d, draftCentering,
  edgeMoved, fmtReading, fmtShares, marginPP, mmPerPxOf, nudgeDelta, photoToCardH, projectiveView, setBorderWidth, sideMMPerPx,
  stripRect,
} from "./outlineMath";

// An upright geometry in the preview's card mm: inner border L 2, R 3, T 2.5, B 3.5 mm.
const geom = (over: Record<string, unknown> = {}) => ({
  side: "front", measurement_id: 1, status: "proposed",
  inner_mm: { left: 2, right: 3, top: 2.5, bottom: 3.5 },
  card_w_mm: 63, card_h_mm: 88, margin_mm: 4, preview_h_px: 600,
  // a slightly tilted card on a 630 x 880 photo (the left edge leans)
  outer_quad_px: [[10, 12], [640, 5], [645, 890], [14, 897]] as [number, number][],
  inner_quad_px: [[30, 40], [620, 34], [622, 860], [34, 866]] as [number, number][],
  ...over,
});
const G = geom() as any;

describe("R1/R3 strips and corners cover the whole edge", () => {
  it("each strip spans -4 mm to the far end + 4 mm along its edge, across both corners", () => {
    const d = baseDraft(G, "preview");
    for (const edge of ["left", "right"] as const) {
      const r = stripRect(edge, G, d);
      expect(Math.min(r.y0, r.y1)).toBeCloseTo(-4, 6);
      expect(Math.max(r.y0, r.y1)).toBeCloseTo(92, 6);
    }
    for (const edge of ["top", "bottom"] as const) {
      const r = stripRect(edge, G, d);
      expect(Math.min(r.x0, r.x1)).toBeCloseTo(-4, 6);
      expect(Math.max(r.x0, r.x1)).toBeCloseTo(67, 6);
    }
  });
  it("a cut tilted by 1 mm shows the two line ends 1 mm x kx apart in the left strip", () => {
    const d = baseDraft(G, "preview");
    d.cut[3] = [1, d.cut[3][1]]; // bottom-left corner 1 mm in
    const r = stripRect("left", G, d);
    const kx = 6, ky = 2;
    const map = affineView(r, kx, ky);
    const top = map.to(d.cut[0]), bottom = map.to(d.cut[3]);
    expect(Math.abs(bottom[0] - top[0])).toBeCloseTo(1 * kx, 6);
  });
  it("a corner view is a window around one cut corner, about 9 x 9 mm", () => {
    const r = cornerRect(0);
    expect(Math.abs(r.x1 - r.x0)).toBeCloseTo(9, 6);
    expect(Math.abs(r.y1 - r.y0)).toBeCloseTo(9, 6);
  });
});

describe("R5 one draft, many views", () => {
  const maps = () => {
    const d = baseDraft(G, "preview");
    return { d, affine: affineView(stripRect("left", G, d), 6, 2), proj: projectiveView(photoToCardH(G)) };
  };
  it("to/from round-trip in an affine and a projective view", () => {
    const { affine, proj } = maps();
    for (const m of [affine, proj]) {
      const p: [number, number] = [20, 30];
      const back = m.from(m.to(p));
      expect(back[0]).toBeCloseTo(20, 6);
      expect(back[1]).toBeCloseTo(30, 6);
    }
  });
  it("a corner grab moves only that corner of that quad", () => {
    const { d, affine } = maps();
    const next = applyGrab(d, { q: "cut", kind: "corner", i: 3 }, affine, [12, 0]);
    expect(next.cut[3][0]).toBeCloseTo(d.cut[3][0] + 12 / 6, 6); // 12 view px = 2 mm at kx = 6
    expect(next.cut[3][1]).toBeCloseTo(d.cut[3][1], 6);
    for (const i of [0, 1, 2]) expect(next.cut[i]).toEqual(d.cut[i]);
    expect(next.inner).toEqual(d.inner);
  });
  it("an edge grab moves both its ends along the normal, nothing else", () => {
    const { d, affine } = maps();
    const next = applyGrab(d, { q: "inner", kind: "edge", i: 3 }, affine, [6, 40]); // left edge: only x counts
    expect(next.inner[0][0]).toBeCloseTo(d.inner[0][0] + 1, 6);
    expect(next.inner[3][0]).toBeCloseTo(d.inner[3][0] + 1, 6);
    expect(next.inner[0][1]).toBeCloseTo(d.inner[0][1], 6);
    expect(next.inner[1]).toEqual(d.inner[1]);
    expect(next.cut).toEqual(d.cut);
  });
});

describe("R8 nudge is a displayed pixel", () => {
  const d = baseDraft(G, "preview");
  const corner = { q: "cut", kind: "corner", i: 1 } as const;
  it("arrows give 1 px, Shift gives 10 px", () => {
    const m = affineView(stripRect("top", G, d), 1, 1);
    expect(nudgeDelta("ArrowRight", false, corner, m)).toEqual([1, 0]);
    expect(nudgeDelta("ArrowRight", true, corner, m)).toEqual([10, 0]);
    expect(nudgeDelta("ArrowLeft", false, corner, m)).toEqual([-1, 0]);
    expect(nudgeDelta("ArrowDown", true, corner, m)).toEqual([0, 10]);
    expect(nudgeDelta("a", false, corner, m)).toBeNull();
  });
  it("at 6x the same nudge moves the corner 1/6 of the 1x distance in mm", () => {
    const one = affineView(stripRect("top", G, d), 1, 1), six = affineView(stripRect("top", G, d), 6, 6);
    const a = applyGrab(d, corner, one, nudgeDelta("ArrowRight", false, corner, one)!);
    const b = applyGrab(d, corner, six, nudgeDelta("ArrowRight", false, corner, six)!);
    const da = a.cut[1][0] - d.cut[1][0], db = b.cut[1][0] - d.cut[1][0];
    expect(da).toBeCloseTo(1, 6);
    expect(db).toBeCloseTo(da / 6, 6);
  });
  it("an edge ignores arrows along it, and follows arrows along its normal", () => {
    const m = affineView(stripRect("top", G, d), 1, 1);
    const topEdge = { q: "cut", kind: "edge", i: 0 } as const; // runs left-right
    expect(nudgeDelta("ArrowRight", false, topEdge, m)).toBeNull();
    expect(nudgeDelta("ArrowDown", false, topEdge, m)).toEqual([0, 1]);
  });
});

describe("R9 typed border width", () => {
  it("setBorderWidth puts the inner line that far from the cut, and the readout follows", () => {
    const d = baseDraft(G, "preview");
    const before = draftCentering(d).lr;
    const next = setBorderWidth(d, "left", 3.2);
    expect(borderWidths(next).left).toBeCloseTo(3.2, 3);
    expect(borderWidths(next).right).toBeCloseTo(3, 3); // the others stay
    expect(draftCentering(next).lr).toBeCloseTo((100 * 3.2) / (3.2 + 3), 3);
    expect(draftCentering(next).lr).not.toBeCloseTo(before, 2);
  });
  it("also on a tilted cut (photo frame)", () => {
    const d = baseDraft(G, "photo");
    for (const side of ["left", "right", "top", "bottom"] as const) {
      expect(borderWidths(setBorderWidth(d, side, 3.2))[side]).toBeCloseTo(3.2, 3);
    }
  });
  it("draftCentering on an unchanged draft reads the measured border", () => {
    const c = draftCentering(baseDraft(G, "preview"));
    expect(c.ok).toBe(true);
    expect(c.lr).toBeCloseTo((100 * 2) / 5, 6);
    expect(c.tb).toBeCloseTo((100 * 2.5) / 6, 6);
  });
});

describe("R10 which original lines to hide", () => {
  it("no edge of the base draft counts as moved", () => {
    const d = baseDraft(G, "preview");
    for (const q of ["cut", "inner"] as const) for (let i = 0; i < 4; i++) expect(edgeMoved(d, d, q, i)).toBe(false);
  });
  it("only the two edges touching a moved corner count as moved", () => {
    const d = baseDraft(G, "preview");
    const next = { ...d, inner: d.inner.map((p) => [...p]) as typeof d.inner };
    next.inner[2] = [next.inner[2][0] - 1, next.inner[2][1]];
    const moved = [0, 1, 2, 3].filter((i) => edgeMoved(d, next, "inner", i));
    expect(moved.sort()).toEqual([1, 2]); // edge i joins corner i and i+1
    for (let i = 0; i < 4; i++) expect(edgeMoved(d, next, "cut", i)).toBe(false);
  });
});

describe("R13 band state", () => {
  const band = { ok_max: 52.5, noticed_max: 55 };
  it.each([[52.3, "inside"], [52.5, "inside"], [54, "borderline"], [55, "borderline"], [56, "outside"]])(
    "worse share %s is %s", (worse, want) => expect(bandState(worse, band)).toBe(want));
  it("a 55 limit: 52.3 / 47.7 is inside and 56 / 44 is outside", () => {
    expect(bandState(52.3, { ok_max: 55, noticed_max: 60 })).toBe("inside");
    expect(bandState(56, { ok_max: 55, noticed_max: 55.5 })).toBe("outside");
  });
});

describe("R11/R15/R16 readout text and margin", () => {
  it("shows both shares", () => expect(fmtShares(52.3)).toBe("52.3 / 47.7"));
  it("shows the margin of error", () => expect(fmtReading(54, 2)).toBe("54.0 / 46.0 ± 2.0"));
  it("says when the range could cross the band limit", () => {
    expect(couldCross(54, 2, { noticed_max: 55 })).toBe(true);
    expect(couldCross(54, 0.5, { noticed_max: 55 })).toBe(false);
    expect(couldCross(50, 2, { noticed_max: 55 })).toBe(false);
  });
  it("margin is the worst case: 200 * e_mm / (l + r), e_mm = 1.5 px / confidence", () => {
    const m = marginPP(3, 3, 1 / 18, 1);
    expect(m).toBeGreaterThan(2.7);
    expect(m).toBeLessThan(2.9);
  });
  it("a less confident or lower-resolution side has a larger margin", () => {
    expect(marginPP(3, 3, 1 / 18, 0.5)).toBeGreaterThan(marginPP(3, 3, 1 / 18, 1));
    expect(marginPP(3, 3, 1 / 9, 1)).toBeGreaterThan(marginPP(3, 3, 1 / 18, 1));
  });
  it("no confidence equals confidence 1; no mm per px falls back to the cut on the photo", () => {
    expect(marginPP(3, 3, 1 / 18)).toBeCloseTo(marginPP(3, 3, 1 / 18, 1), 9);
    const fallback = mmPerPxOf(G.outer_quad_px);
    expect(fallback).toBeGreaterThan(0.09);
    expect(fallback).toBeLessThan(0.11);
    expect(marginPP(3, 3, sideMMPerPx(G), 1)).toBeCloseTo(marginPP(3, 3, fallback, 1), 9); // the screens fall back through sideMMPerPx
    expect(sideMMPerPx({ ...G, mm_per_px: 0.05 })).toBe(0.05);
  });
});

describe("cssMatrix3d", () => {
  it("lands the four photo corners of the cut on the four view corners", () => {
    const H = photoToCardH(G);
    const m = cssMatrix3d(H).replace(/^matrix3d\(/, "").match(/-?[\d.]+(?:e-?\d+)?/gi)!.map(Number); // matrix3d(16 numbers), column-major
    expect(m.length).toBe(16);
    const card: [number, number][] = [[0, 0], [63, 0], [63, 88], [0, 88]];
    G.outer_quad_px.forEach(([x, y]: [number, number], i: number) => {
      const w = m[3] * x + m[7] * y + m[15];
      const u = (m[0] * x + m[4] * y + m[12]) / w, v = (m[1] * x + m[5] * y + m[13]) / w;
      expect(u).toBeCloseTo(card[i][0], 2);
      expect(v).toBeCloseTo(card[i][1], 2);
    });
  });
});
