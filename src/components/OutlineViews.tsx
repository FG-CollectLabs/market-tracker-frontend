import { useState, type CSSProperties, type PointerEvent as RPointerEvent } from "react";
import {
  affineH, affineView, applyGrab, bandState, chainView, cornerRect, couldCross, cssMatrix3d, draftCentering, edgeMoved,
  fmtReading, fmtShares, marginPP, mulH, photoToCardH, projectiveView, setBorderWidth, sideMMPerPx, stripRect, worseOf,
  borderWidths,
  type BandLimits, type BorderSide, type Draft, type Frame, type GeomLike, type Grab, type Pt, type Rect, type ViewMap,
} from "../lib/outlineMath";

// The outline check's views (collectibles-hq#51): the photo straightened by the browser (no lines baked
// in), the lines drawn 1 px wide over it (the measured one, or the moved one: never both), handles that
// show without hovering, the 8 edge strips and 8 corner views, and the live centering readout.
// fg-collect-admin has the same components (src/components/OutlineViews.tsx): keep them alike.

const T = {
  panel: "rounded border border-gray-800 bg-gray-950 p-2 space-y-2",
  label: "text-gray-400", text: "text-gray-300", dim: "text-gray-500",
  btn: (on: boolean) => `px-2 py-0.5 ${on ? "bg-indigo-700 text-white" : "bg-gray-900 text-gray-400 hover:text-gray-200"}`,
  box: "rounded border border-gray-700 overflow-hidden",
  input: "w-14 rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-right text-gray-100",
  band: { inside: "text-emerald-300", borderline: "text-amber-300", outside: "text-rose-300 font-semibold" },
  warn: "text-amber-300",
};

export const COLORS = { cut: "#e879f9", inner: "#22d3ee", cutMoved: "#facc15", innerMoved: "#a3e635" };

// ---- the straightened photo ----

// The whole photo drawn through a 3 × 3 map (photo px → view px), clipped to w × h. The quads are in
// the photo's raw pixels, so EXIF rotation is off.
export function RectifiedImage({ src, H, w, h, filter, pixelated }: { src: string; H: number[]; w: number; h: number; filter?: string; pixelated?: boolean }) {
  return (
    <div className="absolute left-0 top-0 overflow-hidden bg-black" style={{ width: w, height: h }}>
      <img src={src} alt="" draggable={false} className="block select-none"
        style={{ position: "absolute", left: 0, top: 0, maxWidth: "none", transformOrigin: "0 0", transform: cssMatrix3d(H),
          imageOrientation: "none", filter, imageRendering: pixelated ? "pixelated" : undefined } as CSSProperties} />
    </div>
  );
}

// photo px → view px for a view of card mm (rect, kx, ky)
export const viewImageH = (g: GeomLike, r: Rect, kx: number, ky: number) => mulH(affineH(r, kx, ky), photoToCardH(g));
// the draft's frame → view px for that view
export const viewMapOf = (g: GeomLike, frame: Frame, r: Rect, kx: number, ky: number): ViewMap =>
  frame === "photo" ? chainView(projectiveView(photoToCardH(g)), affineView(r, kx, ky)) : affineView(r, kx, ky);

// ---- the lines and their handles ----

export type Sel = { view: string; grab: Grab } | null;
const sameGrab = (a: Grab, b: Grab) => a.q === b.q && a.kind === b.kind && (a.kind === "line" || a.i === b.i);

// The lines over a view, draggable. originals: draw the measured lines too (off when the picture under
// it has them baked in). Handles always show; outside the view's w × h they're left out.
// onRelease: the pointer let go of a handle (Quick confirm opens the tile then, not mid-drag).
export function LineLayer({ view, base, draft, map, w, h, originals, sel, onSelect, onDraft, onRelease, register, small }: {
  view: string; base: Draft; draft: Draft; map: ViewMap; w?: number; h?: number; originals: boolean;
  sel: Sel; onSelect: (s: Sel) => void; onDraft: (d: Draft) => void; onRelease?: () => void; register?: (view: string, map: ViewMap) => void; small?: boolean;
}) {
  const [held, setHeld] = useState(false);
  register?.(view, map); // the arrow keys nudge through the view the line was grabbed in
  const mine = sel && sel.view === view ? sel.grab : null;
  const start = (grab: Grab) => (e: RPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    onSelect({ view, grab });
    const x0 = e.clientX, y0 = e.clientY, d0 = draft;
    setHeld(true);
    const move = (ev: PointerEvent) => onDraft(applyGrab(d0, grab, map, [ev.clientX - x0, ev.clientY - y0]));
    const up = () => {
      setHeld(false);
      onRelease?.();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const inView = (p: Pt) => (w == null || (p[0] >= -2 && p[0] <= w + 2)) && (h == null || (p[1] >= -2 && p[1] <= h + 2));
  const R = small ? 3.5 : 4.5;
  const stop = (e: React.MouseEvent) => e.stopPropagation(); // a handle isn't a click on the tile
  const parts: JSX.Element[] = [];
  for (const q of ["inner", "cut"] as const) {
    const P = draft[q].map(map.to), B = base[q].map(map.to);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const moved = edgeMoved(base, draft, q, i);
      if (!moved && !originals) continue;
      const [a, b] = moved ? [P[i], P[j]] : [B[i], B[j]];
      const color = moved ? (q === "cut" ? COLORS.cutMoved : COLORS.innerMoved) : (q === "cut" ? COLORS.cut : COLORS.inner);
      parts.push(<line key={`${q}l${i}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth={1} />);
    }
    const color = q === "cut" ? COLORS.cut : COLORS.inner;
    const lineSel = mine && mine.q === q && mine.kind === "line";
    if (lineSel) parts.push(<polygon key={`${q}sel`} points={P.map((p) => p.join(",")).join(" ")} fill="none" stroke={color} strokeWidth={1} strokeDasharray="2 3" />);
    P.forEach((p, i) => {
      if (!inView(p)) return;
      const g: Grab = { q, kind: "corner", i };
      const on = !!mine && sameGrab(mine, g);
      parts.push(<circle key={`${q}c${i}`} data-handle="1" cx={p[0]} cy={p[1]} r={R} fill={color} fillOpacity={on ? 0.85 : 0.08}
        stroke={color} strokeWidth={1} style={{ cursor: "move", pointerEvents: "all" }} onPointerDown={start(g)} onClick={stop} />);
    });
    P.forEach((p, i) => {
      const n = P[(i + 1) % 4], m: Pt = [(p[0] + n[0]) / 2, (p[1] + n[1]) / 2];
      if (!inView(m)) return;
      const g: Grab = { q, kind: "edge", i };
      const on = !!mine && sameGrab(mine, g);
      parts.push(<rect key={`${q}e${i}`} data-handle="1" x={m[0] - R * 0.7} y={m[1] - R * 0.7} width={R * 1.4} height={R * 1.4}
        fill={color} fillOpacity={on ? 0.85 : 0.08} stroke={color} strokeWidth={1}
        style={{ cursor: i % 2 ? "ew-resize" : "ns-resize", pointerEvents: "all" }} onPointerDown={start(g)} onClick={stop} />);
    });
  }
  return (
    <svg className="absolute inset-0 pointer-events-none" width={w ?? "100%"} height={h ?? "100%"} data-held={held ? 1 : undefined}>
      {parts}
    </svg>
  );
}

// ---- the strips and corner views ----

const STRIP_ZOOMS = [1, 2, 3, 6] as const;
type StripZoom = (typeof STRIP_ZOOMS)[number];
function loadNum<T extends number>(key: string, ok: (v: number) => boolean, def: T): T {
  try {
    const v = Number(JSON.parse(localStorage.getItem(key) ?? "null"));
    return (ok(v) ? v : def) as T;
  } catch {
    return def;
  }
}
// Zoom across the edges, brightness and contrast: saved per browser (R4).
export function useViewPrefs(prefix: string) {
  const [zoom, setZoomS] = useState<StripZoom>(() => loadNum(`${prefix}.stripZoom`, (v) => (STRIP_ZOOMS as readonly number[]).includes(v), 3 as StripZoom));
  const [bright, setBrightS] = useState<number>(() => loadNum<number>(`${prefix}.brightness`, (v) => v >= 50 && v <= 250, 100));
  const [contrast, setContrastS] = useState<number>(() => loadNum<number>(`${prefix}.contrast`, (v) => v >= 50 && v <= 300, 100));
  const save = (k: string, v: number) => localStorage.setItem(`${prefix}.${k}`, JSON.stringify(v));
  return {
    zoom, bright, contrast,
    setZoom: (z: StripZoom) => { setZoomS(z); save("stripZoom", z); },
    setBright: (v: number) => { setBrightS(v); save("brightness", v); },
    setContrast: (v: number) => { setContrastS(v); save("contrast", v); },
    reset: () => { setBrightS(100); setContrastS(100); save("brightness", 100); save("contrast", 100); },
    filter: bright === 100 && contrast === 100 ? undefined : `brightness(${bright}%) contrast(${contrast}%)`,
  };
}
type ViewPrefs = ReturnType<typeof useViewPrefs>;

// One side's lines as the views see them.
export interface SideLines {
  key: string; label: string; g: GeomLike; frame: Frame; base: Draft; draft: Draft; photo?: string;
  setDraft: (d: Draft) => void;
}

type Reg = (view: string, map: ViewMap) => void;
function View({ s, r, kx, ky, view, sel, onSelect, register, prefs }: { s: SideLines; r: Rect; kx: number; ky: number; view: string; sel: Sel; onSelect: (s: Sel) => void; register?: Reg; prefs: ViewPrefs }) {
  const w = Math.round((r.x1 - r.x0) * kx), h = Math.round((r.y1 - r.y0) * ky);
  const map = viewMapOf(s.g, s.frame, r, kx, ky);
  const ppx = Math.max(kx, ky) * (sideMMPerPx(s.g) ?? 0.1); // view px per photo px
  return (
    <div className="relative shrink-0 bg-black" style={{ width: w, height: h }}>
      {s.photo ? <RectifiedImage src={s.photo} H={viewImageH(s.g, r, kx, ky)} w={w} h={h} filter={prefs.filter} pixelated={ppx >= 2} />
        : <div className="absolute inset-0 animate-pulse bg-gray-900" />}
      <LineLayer view={view} base={s.base} draft={s.draft} map={map} w={w} h={h} originals sel={sel} onSelect={onSelect} onDraft={s.setDraft} register={register} small />
    </div>
  );
}

// The 8 edge strips (R1) or the 8 corner views (R3) of the sides given, with their zoom and the
// brightness / contrast sliders (R4: the picture only).
export function OutlineViewsPanel({ sides, sel, onSelect, register, prefix, length = 520 }: {
  sides: SideLines[]; sel: Sel; onSelect: (s: Sel) => void; register?: Reg; prefix: string; length?: number;
}) {
  const prefs = useViewPrefs(prefix);
  const [mode, setMode] = useState<"strips" | "corners">("strips");
  return (
    <div className={T.panel} onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className={`inline-flex ${T.box}`}>
          <button type="button" onClick={() => setMode("strips")} className={T.btn(mode === "strips")}>Edges</button>
          <button type="button" onClick={() => setMode("corners")} className={T.btn(mode === "corners")}>Corners</button>
        </span>
        <span className={`inline-flex items-center gap-1 ${T.label}`}>{mode === "strips" ? "Across" : "Zoom"}
          <span className={`inline-flex ${T.box}`}>
            {STRIP_ZOOMS.map((z) => <button type="button" key={z} onClick={() => prefs.setZoom(z)} className={T.btn(prefs.zoom === z)}>{z}×</button>)}
          </span>
        </span>
        <label className={`inline-flex items-center gap-1 ${T.label}`}>Brightness
          <input type="range" min={50} max={250} value={prefs.bright} onChange={(e) => prefs.setBright(Number(e.target.value))} /></label>
        <label className={`inline-flex items-center gap-1 ${T.label}`}>Contrast
          <input type="range" min={50} max={300} value={prefs.contrast} onChange={(e) => prefs.setContrast(Number(e.target.value))} /></label>
        {prefs.filter && <button type="button" onClick={prefs.reset} className={`${T.box} px-2 py-0.5 ${T.text}`}>reset picture</button>}
        <span className={T.dim}>Drag or click a handle, then ← → ↑ ↓ (Shift: 10 px) · Esc lets go</span>
      </div>
      <div className="flex flex-wrap gap-4">
        {sides.map((s) => {
          const k = length / (s.g.card_h_mm + 8); // the long strips fit `length` px
          const kw = length / (s.g.card_w_mm + 8);
          const strip = (edge: BorderSide) => {
            const r = stripRect(edge, s.g, s.base); // the measured lines: the strip stays put while they move
            const vertical = edge === "left" || edge === "right";
            const kx = vertical ? k * prefs.zoom : kw, ky = vertical ? k : kw * prefs.zoom;
            return <div key={edge} className="space-y-0.5"><div className={`text-[10px] ${T.dim}`}>{edge}</div>
              <View s={s} r={r} kx={kx} ky={ky} view={`${s.key}|${edge}`} sel={sel} onSelect={onSelect} register={register} prefs={prefs} /></div>;
          };
          return (
            <div key={s.key} className="space-y-1">
              <div className={`text-xs capitalize ${T.text}`}>{s.label}</div>
              {mode === "strips" ? (
                <div className="flex items-start gap-2">
                  {strip("left")}{strip("right")}
                  <div className="space-y-2">{strip("top")}{strip("bottom")}</div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {[0, 1, 3, 2].map((i) => {
                    const kc = 16 * prefs.zoom;
                    return <div key={i} className="space-y-0.5"><div className={`text-[10px] ${T.dim}`}>{["top left", "top right", "bottom right", "bottom left"][i]}</div>
                      <View s={s} r={cornerRect(i)} kx={kc} ky={kc} view={`${s.key}|c${i}`} sel={sel} onSelect={onSelect} register={register} prefs={prefs} /></div>;
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---- the live readout ----

export type AxisBand = BandLimits & { label?: string };
// "Left / Right 52.3 / 47.7 ± 1.8" and "Top / Bottom …", each with its PSA 10 band (R11–R16). Display
// only: computed from the draft on every move.
export function CenteringReadout({ g, base, draft, bands, compact }: {
  g: GeomLike & { confidence?: number }; base: Draft; draft: Draft; bands: { lr?: AxisBand; tb?: AxisBand }; compact?: boolean;
}) {
  const c = draftCentering(draft), was = draftCentering(base);
  if (!c.ok) return <div className="text-xs text-rose-300">inner border outside the cut</div>;
  const mmpp = sideMMPerPx(g);
  const moved = (["cut", "inner"] as const).some((q) => [0, 1, 2, 3].some((i) => edgeMoved(base, draft, q, i)));
  const axis = (name: string, v: number, a: number, b: number, w0: number, band?: AxisBand) => {
    const m = marginPP(a, b, mmpp, g.confidence);
    const worse = worseOf(v);
    const st = band ? bandState(worse, band) : null;
    return (
      <div key={name} className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
        <span className={T.label}>{name}</span>
        <span className={T.text}>{Number.isFinite(m) ? fmtReading(v, m) : fmtShares(v)}</span>
        {st ? <span className={T.band[st]} title={`PSA 10: ok to ${band!.ok_max} · noticed to ${band!.noticed_max}${band!.label ? ` (${band!.label})` : ""}`}>
          {st}{compact ? "" : ` (ok ${band!.ok_max} · noticed ${band!.noticed_max})`}</span> : <span className={T.dim}>no band</span>}
        {band && Number.isFinite(m) && couldCross(worse, m, band) && <span className={T.warn}>could cross the PSA 10 band</span>}
        {moved && !compact && <span className={T.dim}>was {fmtShares(w0)}</span>}
      </div>
    );
  };
  return (
    <div className={`${compact ? "text-[11px]" : "text-xs"} space-y-0.5`}>
      {axis("Left / Right", c.lr, c.l, c.r, was.lr, bands.lr)}
      {axis("Top / Bottom", c.tb, c.t, c.b, was.tb, bands.tb)}
    </div>
  );
}

// ---- typed border widths (R9) ----

function MMInput({ value, onSet, label }: { value: number; onSet: (mm: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null); // null: not being typed in
  return (
    <label className={`inline-flex items-center gap-1 ${T.label}`}>{label}
      <input className={T.input} inputMode="decimal" value={text ?? value.toFixed(2)}
        onFocus={() => setText(value.toFixed(2))} onBlur={() => setText(null)}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value.replace(",", "."));
          if (e.target.value.trim() !== "" && Number.isFinite(n) && n > 0 && n < 30) onSet(n);
        }} />
    </label>
  );
}
export function BorderInputs({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const w = borderWidths(draft);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
      <span className={T.dim}>Border mm</span>
      {(["left", "right", "top", "bottom"] as const).map((s) => (
        <MMInput key={s} label={s[0].toUpperCase() + s.slice(1)} value={w[s]} onSet={(mm) => onChange(setBorderWidth(draft, s, mm))} />
      ))}
    </div>
  );
}
