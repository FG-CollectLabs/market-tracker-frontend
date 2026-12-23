// The outline check's geometry, pure (collectibles-hq#51): one draft per side (the cut's and the inner
// border's corners), seen through any number of views (the picture, the edge strips, the corner views),
// each a map between the draft's frame and its own pixels. Dragging and nudging go through the view
// the line was grabbed in, so one pixel is one pixel as displayed at any zoom. Also the live centering,
// typed border widths, the PSA 10 band state and the readout's margin of error (display only).
// fg-collect-admin has the same file (src/api/outlineMath.ts): keep them alike.

export type Pt = [number, number];
export type Quad = [Pt, Pt, Pt, Pt]; // TL TR BR BL
export type Frame = "preview" | "photo"; // the preview's card mm | the whole photo's px
export type Draft = { cut: Quad; inner: Quad };
// edge i joins corner i and i + 1; a "line" grab moves all four corners
export type Grab = { q: "cut" | "inner"; kind: "corner" | "edge" | "line"; i: number };
export type Rect = { x0: number; y0: number; x1: number; y1: number }; // in card mm
export type ViewMap = { to: (p: Pt) => Pt; from: (p: Pt) => Pt };
export type BorderSide = "left" | "right" | "top" | "bottom";
export type BandLimits = { ok_max: number; noticed_max: number };
export type BandState = "inside" | "borderline" | "outside";

// the geometry fields used here (the tracker's and core's outline geometry answers both have them)
export interface GeomLike {
  card_w_mm: number; card_h_mm: number;
  inner_mm: { left: number; right: number; top: number; bottom: number } | null;
  outer_quad_px: [number, number][]; inner_quad_px: [number, number][];
  mm_per_px?: number;
}

export const CARD_W = 63, CARD_H = 88;
export const CARD: Quad = [[0, 0], [CARD_W, 0], [CARD_W, CARD_H], [0, CARD_H]];

const quadOf = (ps: [number, number][]) => ps.slice(0, 4).map((p) => [p[0], p[1]] as Pt) as Quad;

// The draft as measured: in the preview's card mm, or on the whole photo in its pixels.
export function baseDraft(g: GeomLike, frame: Frame): Draft {
  if (frame === "photo") return { cut: quadOf(g.outer_quad_px), inner: quadOf(g.inner_quad_px) };
  const W = g.card_w_mm, H = g.card_h_mm;
  const i = g.inner_mm ?? { left: 3, right: 3, top: 3, bottom: 3 }; // not measured: a guess to drag into place
  return {
    cut: [[0, 0], [W, 0], [W, H], [0, H]],
    inner: [[i.left, i.top], [W - i.right, i.top], [W - i.right, H - i.bottom], [i.left, H - i.bottom]],
  };
}

export const sameQuad = (a: Quad, b: Quad, tol: number) => a.every((p, i) => Math.abs(p[0] - b[i][0]) <= tol && Math.abs(p[1] - b[i][1]) <= tol);

// the projective map taking src[i] to dst[i] (h[8] = 1)
export function homography(src: Quad, dst: Quad): number[] {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c || A[c][c] === 0) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  return [...A.map((row, i) => row[8] / row[i]), 1];
}
export const mapH = (h: number[], x: number, y: number): Pt => {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
};
// the inverse of a 3 × 3 map (adjugate; scale doesn't matter)
export function invertH(h: number[]): number[] {
  const [a, b, c, d, e, f, g, k, l] = h;
  return [e * l - f * k, c * k - b * l, b * f - c * e, f * g - d * l, a * l - c * g, c * d - a * f, d * k - e * g, b * g - a * k, a * e - b * d];
}
const mapQ = (h: number[], q: Quad) => q.map(([x, y]) => mapH(h, x, y)) as Quad;

// The inner border's widths in card mm, read in the cut's own frame (as the grader reads them).
export function borderWidths(d: Draft): Record<BorderSide, number> {
  const m = mapQ(homography(d.cut, CARD), d.inner);
  return {
    left: (m[0][0] + m[3][0]) / 2, right: CARD_W - (m[1][0] + m[2][0]) / 2,
    top: (m[0][1] + m[1][1]) / 2, bottom: CARD_H - (m[3][1] + m[2][1]) / 2,
  };
}

// centering from the draft, as the grader reads it (left share / top share), in any frame
export function draftCentering(d: Draft) {
  const { left: l, right: r, top: t, bottom: b } = borderWidths(d);
  return { lr: (100 * l) / (l + r), tb: (100 * t) / (t + b), ok: l > 0 && r > 0 && t > 0 && b > 0, l, r, t, b };
}

// A typed border width (R9): that side's inner line goes `mm` from the cut, square to it in the
// cut's frame; the other sides stay.
export function setBorderWidth(d: Draft, side: BorderSide, mm: number): Draft {
  const h = homography(d.cut, CARD);
  const m = mapQ(h, d.inner).map((p) => [...p] as Pt) as Quad;
  if (side === "left") { m[0][0] = mm; m[3][0] = mm; }
  if (side === "right") { m[1][0] = CARD_W - mm; m[2][0] = CARD_W - mm; }
  if (side === "top") { m[0][1] = mm; m[1][1] = mm; }
  if (side === "bottom") { m[2][1] = CARD_H - mm; m[3][1] = CARD_H - mm; }
  return { cut: d.cut, inner: mapQ(homography(CARD, d.cut), m) };
}

// ---- views ----

export function affineView(r: Rect, kx: number, ky: number): ViewMap {
  return { to: ([x, y]) => [(x - r.x0) * kx, (y - r.y0) * ky], from: ([u, v]) => [u / kx + r.x0, v / ky + r.y0] };
}
export function projectiveView(h: number[]): ViewMap {
  const inv = invertH(h);
  return { to: ([x, y]) => mapH(h, x, y), from: ([u, v]) => mapH(inv, u, v) };
}
// a view after another map (e.g. photo px → card mm, then the strip's affine view)
export function chainView(first: ViewMap, then: ViewMap): ViewMap {
  return { to: (p) => then.to(first.to(p)), from: (p) => first.from(then.from(p)) };
}
// the whole photo's px → the preview's card mm, through the measured cut
export const photoToCardH = (g: GeomLike) => homography(quadOf(g.outer_quad_px), CARD);
// card mm → view px for an affine view, as a 3 × 3 map
export const affineH = (r: Rect, kx: number, ky: number) => [kx, 0, -r.x0 * kx, 0, ky, -r.y0 * ky, 0, 0, 1];
// a · b (apply b, then a)
export function mulH(a: number[], b: number[]): number[] {
  const o: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]);
  return o;
}
// A 3 × 3 map as a CSS transform (column-major matrix3d), for an <img> at its natural size with
// transform-origin 0 0.
export function cssMatrix3d(h: number[]): string {
  const [a, b, c, d, e, f, g, k, l] = h;
  return `matrix3d(${[a, d, 0, g, b, e, 0, k, 0, 0, 1, 0, c, f, 0, l].map((n) => String(n)).join(",")})`;
}

// An edge strip (R1): the whole edge from 4 mm before one corner to 4 mm past the other, and across it
// from 3 mm outside the cut to 2 mm inside the inner border (at least 8 mm).
export function stripRect(edge: BorderSide, g: GeomLike, d: Draft): Rect {
  const w = borderWidths(d);
  const across = (inner: number) => Math.max(8, 3 + Math.max(0, inner) + 2);
  const W = g.card_w_mm || CARD_W, H = g.card_h_mm || CARD_H;
  if (edge === "left") return { x0: -3, x1: -3 + across(w.left), y0: -4, y1: H + 4 };
  if (edge === "right") return { x0: W + 3 - across(w.right), x1: W + 3, y0: -4, y1: H + 4 };
  if (edge === "top") return { x0: -4, x1: W + 4, y0: -3, y1: -3 + across(w.top) };
  return { x0: -4, x1: W + 4, y0: H + 3 - across(w.bottom), y1: H + 3 };
}
// A corner view (R3): 9 × 9 mm around cut corner i (TL TR BR BL), 4 mm outside to 5 mm in.
export function cornerRect(i: number): Rect {
  const right = i === 1 || i === 2, bottom = i === 2 || i === 3;
  const x0 = right ? CARD_W - 5 : -4, y0 = bottom ? CARD_H - 5 : -4;
  return { x0, y0, x1: x0 + 9, y1: y0 + 9 };
}

// ---- dragging and nudging ----

// The draft after a grab moved by `delta` view px (drag or nudge). A corner moves with the pointer, an
// edge along its normal (as seen in the view), a line as a whole.
export function applyGrab(start: Draft, grab: Grab, map: ViewMap, delta: Pt): Draft {
  const q0 = start[grab.q];
  const q = q0.map((p) => [...p] as Pt) as Quad;
  const move = (p: Pt, dv: Pt): Pt => { const v = map.to(p); return map.from([v[0] + dv[0], v[1] + dv[1]]); };
  if (grab.kind === "corner") q[grab.i] = move(q0[grab.i], delta);
  else if (grab.kind === "line") for (let j = 0; j < 4; j++) q[j] = move(q0[j], delta);
  else {
    const j2 = (grab.i + 1) % 4;
    const a = map.to(q0[grab.i]), b = map.to(q0[j2]);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: Pt = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    const t = delta[0] * n[0] + delta[1] * n[1];
    for (const j of [grab.i, j2]) q[j] = move(q0[j], [t * n[0], t * n[1]]);
  }
  return { ...start, [grab.q]: q };
}

const ARROWS: Record<string, Pt> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
// The view-px move for an arrow key (R8): 1 px, 10 with Shift. An edge takes only the arrows across
// it; anything else is null.
export function nudgeDelta(key: string, shift: boolean, grab: Grab, map: ViewMap, draft?: Draft): Pt | null {
  const a = ARROWS[key];
  if (!a) return null;
  if (grab.kind === "edge") {
    let along: Pt = grab.i % 2 === 0 ? [1, 0] : [0, 1]; // top/bottom run across, left/right down
    if (draft) {
      const q = draft[grab.q], p = map.to(q[grab.i]), r = map.to(q[(grab.i + 1) % 4]);
      along = [r[0] - p[0], r[1] - p[1]];
    }
    const len = Math.hypot(along[0], along[1]) || 1;
    if (Math.abs(a[0] * along[0] + a[1] * along[1]) / len > Math.SQRT1_2) return null;
  }
  const k = shift ? 10 : 1;
  return [a[0] * k, a[1] * k];
}

// whether edge i of quad q moved from the measured draft (R10: its original line is then hidden)
export function edgeMoved(base: Draft, draft: Draft, q: "cut" | "inner", i: number, tol = 0.01): boolean {
  const moved = (j: number) => Math.abs(base[q][j][0] - draft[q][j][0]) > tol || Math.abs(base[q][j][1] - draft[q][j][1]) > tol;
  return moved(i) || moved((i + 1) % 4);
}

// ---- readouts (display only) ----

// mm per pixel of the photo, from the measured cut on it (mean of its left and right sides over 88 mm)
export function mmPerPxOf(q: [number, number][] | undefined): number | undefined {
  if (!q || q.length < 4) return undefined;
  const l = Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]), r = Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]);
  const h = (l + r) / 2;
  return h > 1 ? CARD_H / h : undefined;
}
// the side's mm per pixel: the geometry's, else from the cut on the photo (R20's default)
export const sideMMPerPx = (g: GeomLike) => (g.mm_per_px && g.mm_per_px > 0 ? g.mm_per_px : mmPerPxOf(g.outer_quad_px));

// The ratio's margin of error in percentage points (R15, D3): each of the axis's four lines within
// 1.5 px of the photo (wider below confidence 1), worst case: 200 · e_mm / (l + r). NaN without a scale.
export const LINE_TOL_PX = 1.5;
export function marginPP(l: number, r: number, mmPerPx?: number, confidence?: number): number {
  if (!mmPerPx || !(mmPerPx > 0) || !(l + r > 0)) return NaN;
  const e = (LINE_TOL_PX / Math.max(confidence ?? 1, 0.25)) * mmPerPx;
  return (200 * e) / (l + r);
}

// the worse (larger) share against a PSA 10 band (R13)
export function bandState(worse: number, b: BandLimits): BandState {
  return worse <= b.ok_max ? "inside" : worse <= b.noticed_max ? "borderline" : "outside";
}
// the range could cross the band's limit (R16)
export const couldCross = (worse: number, margin: number, b: { noticed_max: number }) => Math.abs(worse - b.noticed_max) <= margin;
export const worseOf = (share: number) => Math.max(share, 100 - share);
export const fmtShares = (v: number) => `${v.toFixed(1)} / ${(100 - v).toFixed(1)}`;
export const fmtReading = (v: number, m: number) => `${fmtShares(v)} ± ${m.toFixed(1)}`;
