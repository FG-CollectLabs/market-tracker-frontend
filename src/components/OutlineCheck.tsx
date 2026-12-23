import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { announceOddsRefreshed } from "../lib/useOddsReload";
import { AI_PAUSED_LABEL, useAIPause } from "../lib/aiPause";
import { aiStateIs, aiUnreviewed } from "../lib/aiCentering";
import { AICenteringButton } from "./AICentering";
import {
  adjustOutline, fetchOutlineGeometry, fetchOutlineQueue, outlineImageURL, outlinePhotoURL, outlineRunDone, validateOutline,
  type GradeOdds,
  type OutlineGeometry, type OutlineItem, type OutlineOrder, type OutlineRefusal,
  type OutlineScopeKey, type OutlineSide, type OutlineSideName,
} from "../lib/api";
import { useCenteringBands } from "../lib/centeringBands";
import { affineView, applyGrab, baseDraft, draftCentering, nudgeDelta, sameQuad, type Draft, type Frame, type ViewMap } from "../lib/outlineMath";
import { BorderInputs, CenteringReadout, LineLayer, OutlineViewsPanel, RectifiedImage, viewImageH, type Sel, type SideLines } from "./OutlineViews";

// Outline check: confirm the pre-grader's lines on watchlist listing scans
// (magenta = the card's cut, cyan = the inner border) without opening the
// pre-grader. One at a time (keyboard: Enter, R, P, F, S, + / −, M) or a grid
// of the scans whose lines passed the pre-grader's programmatic checks (or
// the AI's). The lines are draggable in place (corners and edges of both),
// in the picture, the edge strips and the corner views, and a grabbed handle
// nudges with the arrow keys (#51); the centering reads live as they move.
// a moved side is saved as a person's outline, an untouched one validated
// (forced past the pre-grader's AI gate: a person looked). A side changed in
// the pre-grader's editor comes back into the queue as a new outline.

const HELP = "Magenta is the card's cut, cyan the inner border. Backdrop inside the magenta line, or card outside it: the cut is off.";
const DRAG_HELP = "Drag the corners and edges of either line (in the picture, a strip or a corner view), or click a handle and nudge it with ← → ↑ ↓ (Shift: 10 px); “full photo” starts again on the whole listing photo when the crop is too far off.";

// ---- view settings (saved) ----

type Size = "S" | "M" | "L" | "Full";
const SIZES: Size[] = ["S", "M", "L", "Full"];
const ZOOMS = [1, 2, 3, 5] as const;
type Zoom = (typeof ZOOMS)[number];

function loadPref<T>(key: string, ok: readonly T[], def: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return ok.includes(v) ? v : def;
  } catch {
    return def;
  }
}

export function useOutlineView() {
  const [size, setSizeS] = useState<Size>(() => loadPref("outlineCheck.size", SIZES, "M"));
  const [zoom, setZoomS] = useState<Zoom>(() => loadPref("outlineCheck.zoom", ZOOMS, 1));
  const [winH, setWinH] = useState(() => window.innerHeight);
  useEffect(() => {
    const f = () => setWinH(window.innerHeight);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  const setSize = (s: Size) => { setSizeS(s); localStorage.setItem("outlineCheck.size", JSON.stringify(s)); };
  const setZoom = (z: Zoom) => { setZoomS(z); localStorage.setItem("outlineCheck.zoom", JSON.stringify(z)); };
  const height = size === "S" ? 420 : size === "M" ? 600 : size === "L" ? 800 : Math.max(300, winH - 140);
  const step = (d: 1 | -1) => setSize(SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(size) + d))]);
  // keys shared by both views: M toggles 1× / 3×, 1 2 3 5 pick a zoom
  const zoomKey = (k: string) => {
    if (k === "m" || k === "M") { setZoom(zoom === 1 ? 3 : 1); return true; }
    const n = Number(k) as Zoom;
    if ((ZOOMS as readonly number[]).includes(n)) { setZoom(n); return true; }
    return false;
  };
  return { size, setSize, zoom, setZoom, height, step, zoomKey, winH };
}

function ViewControls({ v, sizes = true, grid = false }: { v: ReturnType<typeof useOutlineView>; sizes?: boolean; grid?: boolean }) {
  const btn = (on: boolean) => `px-2 py-0.5 ${on ? "bg-indigo-700 text-white" : "bg-gray-900 text-gray-400 hover:text-gray-200"}`;
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs">
      {sizes && (
        <span className="inline-flex items-center gap-1 text-gray-500">Size
          <span className="inline-flex rounded border border-gray-700 overflow-hidden">
            {SIZES.map((s) => <button key={s} onClick={() => v.setSize(s)} className={btn(v.size === s)}>{s}</button>)}
          </span>
          <span className="text-gray-600">+ / −</span>
        </span>
      )}
      <span className="inline-flex items-center gap-1 text-gray-500">Zoom
        <span className="inline-flex rounded border border-gray-700 overflow-hidden">
          {ZOOMS.map((z) => <button key={z} onClick={() => v.setZoom(z)} className={btn(v.zoom === z)}>{z}×</button>)}
        </span>
        <span className="text-gray-600">M · 1 2 3 5{grid ? " · every tile, whole card" : " · drag the picture to pan"}</span>
      </span>
    </div>
  );
}

// ---- the picture: enlarged whole, panned by dragging ----

// the preview's aspect: (63 + 8) mm wide, (88 + 8) mm tall
const PREVIEW_ASPECT = 71 / 96;

// photo: the whole listing photo instead of the pre-grader's crop around the
// current outline (its aspect is the photo's own)
// rectifyWith: draw the card from the whole photo, straightened by the browser (no lines baked in,
// the photo's own resolution), over the pre-grader's picture once it has loaded (#51)
export function OutlinePicture({ id, side, measurementId, height, zoom, photo = false, rectifyWith, children }: {
  id: number; side: OutlineSideName; measurementId: number; height: number; zoom: Zoom; photo?: boolean; rectifyWith?: OutlineGeometry;
  children?: (imgH: number, nat: { w: number; h: number }, rectified: boolean) => ReactNode;
}) {
  const [src, setSrc] = useState<string>("");
  const [full, setFull] = useState<string>("");
  const wantFull = !photo && !!rectifyWith;
  useEffect(() => {
    let live = true;
    setFull("");
    if (wantFull) outlinePhotoURL(id, side).then((u) => live && setFull(u)).catch(() => {});
    return () => { live = false; };
  }, [id, side, wantFull]);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [err, setErr] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  useEffect(() => {
    let live = true;
    setSrc(""); setErr(""); setNat(null);
    (photo ? outlinePhotoURL(id, side) : outlineImageURL(id, side, measurementId))
      .then((u) => live && setSrc(u)).catch((e) => live && setErr(String(e)));
    return () => { live = false; };
  }, [id, side, measurementId, photo]);
  const aspect = photo && nat ? nat.w / nat.h : PREVIEW_ASPECT;
  const rectified = wantFull && !!full;
  const imgH = height * zoom;
  const w = Math.round(height * aspect);
  // a new zoom keeps the middle of what was in view
  const prevZoom = useRef(zoom);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const f = zoom / prevZoom.current;
    prevZoom.current = zoom;
    const cx = (el.scrollLeft + el.clientWidth / 2) * f, cy = (el.scrollTop + el.clientHeight / 2) * f;
    el.scrollLeft = cx - el.clientWidth / 2;
    el.scrollTop = cy - el.clientHeight / 2;
  }, [zoom, src]);
  if (err) return <div style={{ height, width: w }} className="flex items-center justify-center rounded border border-rose-900 px-3 text-xs text-rose-300">{err}</div>;
  if (!src) return <div style={{ height, width: w }} className="animate-pulse rounded bg-gray-900" />;
  return (
    <div ref={box} className="relative rounded bg-black" style={{ height, width: w, overflow: zoom > 1 ? "auto" : "hidden", cursor: zoom > 1 ? "grab" : undefined }}
      onPointerDown={(e) => {
        if (zoom === 1 || e.button !== 0 || (e.target as Element).closest("[data-handle]")) return;
        const el = e.currentTarget;
        pan.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
        el.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = pan.current;
        if (!p) return;
        e.currentTarget.scrollLeft = p.l - (e.clientX - p.x);
        e.currentTarget.scrollTop = p.t - (e.clientY - p.y);
      }}
      onPointerUp={() => { pan.current = null; }}
      onClick={(e) => zoom > 1 && e.stopPropagation()}>
      <div className="relative" style={{ height: imgH, width: Math.round(imgH * aspect) }}>
        <img src={src} alt={`${side} ${photo ? "photo" : "outline"}`} style={{ height: imgH }} className="block max-w-none select-none" draggable={false}
          onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        {rectified && rectifyWith && (() => {
          const g = rectifyWith, k = imgH / (g.card_h_mm + 2 * g.margin_mm);
          const r = { x0: -g.margin_mm, y0: -g.margin_mm, x1: g.card_w_mm + g.margin_mm, y1: g.card_h_mm + g.margin_mm };
          return <RectifiedImage src={full} H={viewImageH(g, r, k, k)} w={Math.round(imgH * aspect)} h={imgH} pixelated={zoom >= 3} />;
        })()}
        {nat && children?.(imgH, nat, rectified)}
      </div>
    </div>
  );
}

// ---- per side: its geometry, draft and saving ----

type SideEd = { g: OutlineGeometry | null; frame: Frame; draft: Draft | null; err: string; busy: boolean };
const BLANK: SideEd = { g: null, frame: "preview", draft: null, err: "", busy: false };
const edKey = (id: number, side: OutlineSideName) => `${id}|${side}`;
const keyOfView = (view: string) => view.split("|").slice(0, 2).join("|"); // "id|side|view" → the side's key

// a side is edited once its lines moved, or it's drawn on the whole photo
function isEdited(s?: SideEd): boolean {
  if (!s?.g || !s.draft) return false;
  if (s.frame === "photo") return true;
  const b = baseDraft(s.g, "preview");
  return !sameQuad(s.draft.cut, b.cut, 0.01) || !sameQuad(s.draft.inner, b.inner, 0.01);
}

function useEditors() {
  const [eds, setEds] = useState<Record<string, SideEd>>({});
  const ref = useRef(eds);
  ref.current = eds;
  const asked = useRef(new Set<string>());
  // the grabbed handle (kept after the pointer lets go, for the arrow keys) and each view's map
  const [sel, setSel] = useState<Sel>(null);
  const selRef = useRef(sel);
  selRef.current = sel;
  const maps = useRef(new Map<string, ViewMap>());
  const register = useCallback((view: string, map: ViewMap) => { maps.current.set(view, map); }, []);
  const patch = useCallback((key: string, f: (s: SideEd) => SideEd) => setEds((e) => ({ ...e, [key]: f(e[key] ?? BLANK) })), []);
  // the side's geometry, fetched once (eagerly one at a time; in the grid when a tile comes into view)
  const ensure = useCallback((id: number, side: OutlineSideName, again = false) => {
    const key = edKey(id, side);
    if (asked.current.has(key) && !again) return;
    asked.current.add(key);
    fetchOutlineGeometry(id, side)
      .then((g) => patch(key, (s) => ({ ...s, g, draft: baseDraft(g, s.frame), busy: false })))
      .catch((err) => { asked.current.delete(key); patch(key, (s) => ({ ...s, err: String(err), busy: false })); });
  }, [patch]);
  const setDraft = useCallback((key: string, d: Draft) => patch(key, (s) => ({ ...s, draft: d, err: "" })), [patch]);
  const unselect = useCallback((keys: string[]) => setSel((s) => (s && keys.includes(keyOfView(s.view)) ? null : s)), []);
  const setFrame = useCallback((key: string, frame: Frame) => {
    unselect([key]);
    patch(key, (s) => ({ ...s, frame, draft: s.g ? baseDraft(s.g, frame) : null, err: "" }));
  }, [patch, unselect]);
  const reset = useCallback((key: string) => setFrame(key, "preview"), [setFrame]);
  const drop = useCallback((keys: string[]) => {
    keys.forEach((k) => asked.current.delete(k));
    unselect(keys);
    setEds((e) => {
      const n = { ...e };
      keys.forEach((k) => delete n[k]);
      return n;
    });
  }, [unselect]);
  // an arrow key moves the grabbed handle 1 px of the view it was grabbed in (10 with Shift), Escape
  // lets go. True: the key was the nudge's (the page mustn't scroll).
  const nudge = useCallback((e: KeyboardEvent): boolean => {
    const s = selRef.current;
    if (!s) return false;
    if (e.key === "Escape") { setSel(null); return true; }
    if (!e.key.startsWith("Arrow")) return false;
    const key = keyOfView(s.view), map = maps.current.get(s.view), d = ref.current[key]?.draft;
    if (!map || !d) return true;
    const delta = nudgeDelta(e.key, e.shiftKey, s.grab, map, d);
    if (delta) setDraft(key, applyGrab(d, s.grab, map, delta));
    return true;
  }, [setDraft]);
  // save an edited side as a person's outline; false = refused (the reason on the side)
  const save = useCallback(async (id: number, side: OutlineSideName): Promise<boolean> => {
    const key = edKey(id, side);
    const s = ref.current[key];
    if (!s?.g || !s.draft) return false;
    if (s.frame === "preview" && !draftCentering(s.draft).ok) {
      patch(key, (x) => ({ ...x, err: "the inner border must sit inside the cut" }));
      return false;
    }
    patch(key, (x) => ({ ...x, busy: true, err: "" }));
    try {
      const r = await adjustOutline(id, side, s.g.measurement_id, { frame: s.frame, cut: s.draft.cut, inner: s.draft.inner });
      if (r.ok) { drop([key]); return true; }
      patch(key, (x) => ({ ...x, busy: false, err: r.message }));
      if (r.changed) ensure(id, side, true); // the outline moved on: reload it
      return false;
    } catch (err) {
      patch(key, (x) => ({ ...x, busy: false, err: String(err) }));
      return false;
    }
  }, [patch, drop, ensure]);
  return { eds, ensure, setDraft, setFrame, reset, drop, save, sel, select: setSel, register, nudge };
}
type Editors = ReturnType<typeof useEditors>;

const DOUBT: Record<string, string> = {
  check_outer_edge_lr: "template L-R", check_outer_edge_tb: "template T-B", template_frame_outside_cut: "frame outside cut",
  template_no_match: "no template match", cut_not_card_shaped: "not card-shaped", cut_unconfirmed: "catalog cut disagrees",
  full_art_unmeasured: "full art unmatched", ai_outline_off: "AI: off", ai_fix_failed: "AI fix failed",
  off_size: "off size", flatbed_cut_disagrees: "flatbed cut disagrees",
};

function CheckLabel({ s }: { s: OutlineSide }) {
  if (s.ai === "ok" || s.ai === "fixed") return <span className={AI_LABEL[s.ai][1]}>{AI_LABEL[s.ai][0]}</span>;
  if (s.engine === "doubts") {
    return <span className="text-amber-300" title="The pre-grader's own checks doubt these lines: look closely">checks: {(s.doubts ?? []).map((d) => DOUBT[d] ?? d).join(", ")}</span>;
  }
  return <span className="text-emerald-300/80" title="The pre-grader's own checks (template, catalog image, card shape) found nothing off">checks passed</span>;
}

// the main view's map: the preview's card mm (or, on the whole photo, its px) → the picture's px
function mainMap(g: OutlineGeometry, photo: boolean, imgH: number, nat: { w: number; h: number }): ViewMap {
  if (photo) return affineView({ x0: 0, y0: 0, x1: nat.w, y1: nat.h }, imgH / nat.h, imgH / nat.h);
  const k = imgH / (g.card_h_mm + 2 * g.margin_mm);
  return affineView({ x0: -g.margin_mm, y0: -g.margin_mm, x1: g.card_w_mm + g.margin_mm, y1: g.card_h_mm + g.margin_mm }, k, k);
}

// a side's picture with its lines draggable (the handles show without hovering). rectify: the
// straightened whole photo instead of the pre-grader's picture (one at a time, and the open tile).
// In the grid the side's lines load when its tile comes into view or is touched.
function SideView({ it, s, E, height, zoom, eager, rectify = false, onEdit, onGrab }: {
  it: OutlineItem; s: OutlineSide; E: Editors; height: number; zoom: Zoom; eager: boolean; rectify?: boolean; onEdit?: () => void; onGrab?: () => void;
}) {
  const key = edKey(it.id, s.side);
  const ed = E.eds[key];
  const { ensure } = E;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (eager) ensure(it.id, s.side); }, [eager, ensure, it.id, s.side]);
  useEffect(() => {
    const el = box.current;
    if (eager || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) ensure(it.id, s.side); });
    io.observe(el);
    return () => io.disconnect();
  }, [eager, ensure, it.id, s.side]);
  const photo = ed?.frame === "photo";
  const g = ed?.g;
  return (
    <div ref={box} onPointerEnter={() => ensure(it.id, s.side)} onPointerDown={() => ensure(it.id, s.side)}>
      <OutlinePicture id={it.id} side={s.side} measurementId={g?.measurement_id ?? s.measurement_id} height={height} zoom={zoom} photo={photo}
        rectifyWith={rectify && g ? g : undefined}>
        {g && ed.draft ? (imgH, nat, rectified) => (
          <LineLayer view={`${key}|main`} base={baseDraft(g, ed.frame)} draft={ed.draft!} map={mainMap(g, photo, imgH, nat)}
            originals={photo || rectified} sel={E.sel} register={E.register}
            onSelect={E.select} onRelease={onGrab}
            onDraft={(d) => { E.setDraft(key, d); onEdit?.(); }} />
        ) : undefined}
      </OutlinePicture>
    </div>
  );
}

// under a side: its live centering (Left / Right, Top / Bottom, the PSA 10 band, the margin)
function SideReadout({ it, s, E, compact }: { it: OutlineItem; s: OutlineSide; E: Editors; compact?: boolean }) {
  const cb = useCenteringBands(it.display_key);
  const ed = E.eds[edKey(it.id, s.side)];
  if (!ed?.g || !ed.draft) return null;
  const psa = cb?.psa_10;
  return <CenteringReadout g={ed.g} base={baseDraft(ed.g, ed.frame)} draft={ed.draft} compact={compact}
    bands={{ lr: psa?.[`${s.side}_lr`], tb: psa?.[`${s.side}_tb`] }} />;
}

// a side's typed border widths (R9)
function SideBorders({ it, s, E }: { it: OutlineItem; s: OutlineSide; E: Editors }) {
  const key = edKey(it.id, s.side);
  const ed = E.eds[key];
  if (!ed?.g || !ed.draft) return null;
  return <BorderInputs draft={ed.draft} onChange={(d) => E.setDraft(key, d)} />;
}

// the photos for the strips and corner views, once the sides' lines have loaded
function usePhotos(id: number, sides: OutlineSideName[], on: boolean): Partial<Record<OutlineSideName, string>> {
  const [src, setSrc] = useState<Partial<Record<OutlineSideName, string>>>({});
  const k = sides.join(",");
  useEffect(() => {
    let live = true;
    setSrc({});
    if (on) k.split(",").forEach((sd) => { outlinePhotoURL(id, sd as OutlineSideName).then((u) => live && setSrc((x) => ({ ...x, [sd]: u }))).catch(() => {}); });
    return () => { live = false; };
  }, [id, k, on]);
  return src;
}

// the 8 edge strips or corner views of an item's sides (R1, R3)
function ItemViews({ it, E }: { it: OutlineItem; E: Editors }) {
  const photos = usePhotos(it.id, it.sides.map((s) => s.side), true);
  const sides: SideLines[] = it.sides.flatMap((s) => {
    const key = edKey(it.id, s.side), ed = E.eds[key];
    if (!ed?.g || !ed.draft) return [];
    return [{ key, label: s.side, g: ed.g, frame: ed.frame, base: baseDraft(ed.g, ed.frame), draft: ed.draft, photo: photos[s.side], setDraft: (d: Draft) => E.setDraft(key, d) }];
  });
  if (sides.length === 0) return null;
  return <OutlineViewsPanel prefix="outlineCheck" sides={sides} sel={E.sel} onSelect={E.select} register={E.register} />;
}

// under a side: full photo / reset, its trouble
function SideTools({ it, s, E, small }: { it: OutlineItem; s: OutlineSide; E: Editors; small?: boolean }) {
  const key = edKey(it.id, s.side);
  const ed = E.eds[key];
  const edited = isEdited(ed);
  const btn = small ? "text-[11px] px-1.5 py-0.5" : "text-xs px-2 py-0.5";
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
      <button disabled={!ed?.g || ed.busy} onClick={() => E.setFrame(key, ed?.frame === "photo" ? "preview" : "photo")}
        title="The lines are too far off to fix on this crop: start again on the whole listing photo"
        className={`${btn} rounded border border-sky-800 text-sky-200 hover:bg-sky-950/50 disabled:opacity-40`}>
        {ed?.frame === "photo" ? "back to crop" : "full photo"}
      </button>
      {edited && <button onClick={() => E.reset(key)} className={`${btn} rounded border border-gray-700 text-gray-300 hover:bg-gray-800`}>reset</button>}
      {edited && <span className="text-yellow-200">moved</span>}
      {ed?.g && !ed.g.inner_mm && !edited && <span className="text-amber-300">no inner border measured: drag the green lines into place</span>}
      {ed?.busy && <span className="text-gray-400">saving…</span>}
      {ed?.err && <span className="text-rose-300">{ed.err}</span>}
    </div>
  );
}

const AI_LABEL: Record<OutlineSide["ai"], [string, string]> = {
  ok: ["AI: lines look right", "text-emerald-300"], fixed: ["AI: fixed the lines", "text-sky-300"],
  off: ["AI: thinks the cut is off", "text-amber-300"], not_checked: ["AI: not checked", "text-gray-500"],
};

const usd = (c: number) => `$${(c / 100).toFixed(c >= 100000 ? 0 : 2)}`;
function endsIn(iso?: string) {
  if (!iso) return "";
  const m = (new Date(iso).getTime() - Date.now()) / 60000;
  if (m < 0) return "ended";
  if (m < 60) return `ends in ${Math.round(m)}m`;
  if (m < 48 * 60) return `ends in ${Math.round(m / 60)}h`;
  return `ends in ${Math.round(m / 1440)}d`;
}

function ListingLine({ it }: { it: OutlineItem }) {
  return (
    <span className="text-xs text-gray-400">
      {usd(it.price_cents)}{it.auction ? " bid" : ""}{it.ends_at ? ` · ${endsIn(it.ends_at)}` : ""}
      {it.hunting && <span className="ml-1 text-amber-300">· hunting</span>}
      {it.url && <> · <a href={it.url} target="_blank" rel="noreferrer" className="text-indigo-300 hover:text-indigo-200">listing ↗</a></>}
    </span>
  );
}

function Refusals({ r }: { r: { sides: OutlineRefusal[] } }) {
  return (
    <div className="rounded border border-amber-700 bg-amber-950/40 p-2 text-xs text-amber-200 space-y-1">
      {r.sides.map((s) => <div key={s.side + s.code}><b className="capitalize">{s.side}</b>: {s.reason}</div>)}
    </div>
  );
}

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
};

// Confirm one scan's sides: the moved ones are saved as a person's outline,
// the rest validated as they are (a person looked: force past the AI gate).
// Returns the sides done and the refusals.
async function confirmSides(it: OutlineItem, sides: OutlineSideName[], E: Editors): Promise<{ done: OutlineSideName[]; refused: OutlineRefusal[] }> {
  const done: OutlineSideName[] = [];
  const refused: OutlineRefusal[] = [];
  const asIs: OutlineSideName[] = [];
  for (const side of sides) {
    if (!isEdited(E.eds[edKey(it.id, side)])) { asIs.push(side); continue; }
    if (await E.save(it.id, side)) done.push(side);
    else refused.push({ side, code: "adjust", reason: "the moved lines weren't saved (see under the picture)" });
  }
  if (asIs.length > 0) {
    try {
      const r = await validateOutline(it.id, asIs, true);
      if (r.ok) done.push(...asIs);
      else refused.push(...r.sides);
    } catch (e) {
      refused.push({ side: asIs[0], code: "error", reason: String(e) });
    }
  }
  return { done, refused };
}

// ---- one at a time ----

type RunProps = {
  order: OutlineOrder; onStop: () => void; scope?: OutlineScopeKey[]; label?: string;
  onConfirmed?: (listingId: string) => void; // a side confirmed or adjusted
};

export function OutlineRun({ order, onStop, scope, label, onConfirmed }: RunProps) {
  const v = useOutlineView();
  const E = useEditors();
  const [items, setItems] = useState<OutlineItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<OutlineRefusal[] | null>(null);
  const [done, setDone] = useState(0);
  const skipped = useRef(new Set<number>());

  const load = useCallback(async (refresh = false) => {
    try {
      const q = await fetchOutlineQueue("one", order, 200, 0, refresh, scope);
      setTotal(q.total);
      setItems(q.items.filter((x) => !skipped.current.has(x.id)));
      setErr("");
    } catch (e) {
      setErr(String(e));
    }
  }, [order, scope]);
  useEffect(() => { void load(true); }, [load]);

  const cur = items?.[0];
  // the next item's pictures load while this one is checked
  useEffect(() => {
    const nx = items?.[1];
    nx?.sides.forEach((s) => {
      void outlineImageURL(nx.id, s.side, s.measurement_id).catch(() => {});
      void outlinePhotoURL(nx.id, s.side).catch(() => {});
    });
  }, [items]);

  const { drop } = E;
  const advance = useCallback(() => {
    setRefused(null);
    setItems((xs) => {
      const old = xs?.[0];
      if (old) drop(old.sides.map((s) => edKey(old.id, s.side)));
      const rest = (xs ?? []).slice(1);
      if (rest.length < 5) void load();
      return rest;
    });
  }, [load, drop]);

  // sides confirmed (or adjusted): stay on the other side, or move on
  const sidesDone = useCallback((sides: OutlineSideName[]) => {
    if (!cur || sides.length === 0) return;
    onConfirmed?.(cur.listing_id);
    const left = cur.sides.filter((s) => !sides.includes(s.side));
    if (left.length > 0) {
      setItems((xs) => xs && [{ ...cur, sides: left, confirmed: [...cur.confirmed, ...sides] }, ...xs.slice(1)]);
    } else {
      setDone((d) => d + 1);
      setTotal((t) => Math.max(0, t - 1));
      advance();
    }
  }, [cur, advance, onConfirmed]);

  const confirm = useCallback(async (sides: OutlineSideName[]) => {
    if (!cur || busy || sides.length === 0) return;
    setBusy(true); setErr(""); setRefused(null);
    try {
      const r = await confirmSides(cur, sides, E);
      if (r.refused.length > 0) setRefused(r.refused);
      sidesDone(r.done);
    } finally {
      setBusy(false);
    }
  }, [cur, busy, sidesDone, E]);

  const skip = useCallback(() => {
    if (!cur) return;
    skipped.current.add(cur.id);
    advance();
  }, [cur, advance]);

  const openFix = useCallback((s?: OutlineSide) => {
    if (cur) window.open((s ?? cur.sides[0]).editor_url, "_blank", "noopener");
  }, [cur]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (E.nudge(e)) { e.preventDefault(); return; }
      if (e.key === "Enter") { e.preventDefault(); if (cur) void confirm(cur.sides.map((s) => s.side)); }
      else if ((e.key === "r" || e.key === "R") && cur) cur.sides.forEach((s) => E.reset(edKey(cur.id, s.side)));
      else if ((e.key === "p" || e.key === "P") && cur) {
        cur.sides.forEach((s) => { const k = edKey(cur.id, s.side); E.setFrame(k, E.eds[k]?.frame === "photo" ? "preview" : "photo"); });
      }
      else if (e.key === "f" || e.key === "F") openFix();
      else if (e.key === "s" || e.key === "S") skip();
      else if (e.key === "+" || e.key === "=") v.step(1);
      else if (e.key === "-" || e.key === "_") v.step(-1);
      else v.zoomKey(e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cur, confirm, openFix, skip, v, E]);

  const left = Math.max(0, total - skipped.current.size);
  const anyEdited = !!cur && cur.sides.some((s) => isEdited(E.eds[edKey(cur.id, s.side)]));
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg text-white">
          {cur ? <>{cur.name} <span className="text-gray-400">#{cur.number}</span></> : "Check outlines"}
          <span className="ml-2 text-sm text-gray-400">— {label ? `${label}: ` : ""}{left} left{done ? ` · ${done} confirmed` : ""}{skipped.current.size ? ` · ${skipped.current.size} skipped` : ""}</span>
        </h2>
        {cur && <ListingLine it={cur} />}
        <button onClick={onStop} className="ml-auto px-2 py-1 rounded border border-gray-700 text-gray-300 hover:bg-gray-800 text-sm">Stop</button>
      </div>
      <p className="text-xs text-gray-400">{HELP} {DRAG_HELP} Enter confirms (saving any lines you moved), R resets, P switches to the full photo, F opens the pre-grader, S skips, Esc lets go of a handle.</p>
      <ViewControls v={v} />
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!items ? <p className="text-sm text-gray-500">Loading…</p> : !cur ? (
        <p className="text-sm text-gray-300">Nothing left to check{skipped.current.size ? ` (${skipped.current.size} skipped this run)` : ""}.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-4">
            {cur.sides.map((s) => {
              const edited = isEdited(E.eds[edKey(cur.id, s.side)]);
              return (
                <div key={s.side + s.measurement_id} className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="capitalize text-gray-200">{s.side}</span>
                    <CheckLabel s={s} />
                    {s.lr != null && s.tb != null && <span className="text-gray-500">{s.lr.toFixed(1)} / {s.tb.toFixed(1)}</span>}
                  </div>
                  <SideView it={cur} s={s} E={E} height={v.height} zoom={v.zoom} eager rectify />
                  <SideReadout it={cur} s={s} E={E} />
                  <SideBorders it={cur} s={s} E={E} />
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {cur.sides.length > 1 && (
                      <button disabled={busy} onClick={() => void confirm([s.side])}
                        className="px-2 py-0.5 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/60 disabled:opacity-40">{edited ? `save ${s.side}` : `${s.side} looks right`}</button>
                    )}
                    <SideTools it={cur} s={s} E={E} />
                    <button onClick={() => openFix(s)} className="px-2 py-0.5 rounded border border-gray-700 text-gray-400 hover:bg-gray-800">pre-grader ↗</button>
                  </div>
                </div>
              );
            })}
          </div>
          <ItemViews it={cur} E={E} />
          {cur.confirmed.length > 0 && <p className="text-xs text-gray-500">Already confirmed: {cur.confirmed.join(", ")}</p>}
          {refused && <Refusals r={{ sides: refused }} />}
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={busy} onClick={() => void confirm(cur.sides.map((s) => s.side))}
              className="px-3 py-1.5 rounded bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-40">
              {anyEdited ? "Save & confirm ✓" : cur.sides.length > 1 ? "Both look right ✓" : `${cap(cur.sides[0].side)} looks right ✓`} <span className="text-emerald-200/70 text-xs">Enter</span>
            </button>
            <button onClick={() => openFix()} className="px-3 py-1.5 rounded border border-gray-700 text-gray-200 hover:bg-gray-800">Fix in pre-grader ↗ <span className="text-gray-500 text-xs">F</span></button>
            <button onClick={skip} className="px-3 py-1.5 rounded border border-gray-700 text-gray-300 hover:bg-gray-800">Skip <span className="text-gray-500 text-xs">S</span></button>
            {busy && <span className="text-xs text-gray-400">confirming…</span>}
          </div>
        </>
      )}
    </div>
  );
}

// ---- quick-confirm grid ----

const GRID_PAGE = 18;
const TILE_H = 220;
const EDIT_MIN_H = 600; // a tile on the full photo grows to this, across the row
type TileState = { ticked: boolean; refused?: OutlineRefusal[]; done?: boolean };

export function OutlineGrid({ order, onStop, scope, label, onConfirmed }: RunProps) {
  const v = useOutlineView();
  const E = useEditors();
  const [items, setItems] = useState<OutlineItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<Record<number, TileState>>({});
  const [confirmed, setConfirmed] = useState(0);
  const [aside, setAside] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(null); // the one tile with the strips and corner views (R6)

  const load = useCallback(async (refresh = false) => {
    try {
      // set-aside tiles stay in the queue: ask for enough to fill a page past them
      const q = await fetchOutlineQueue("grid", order, GRID_PAGE + aside.size, 0, refresh, scope);
      const page = q.items.filter((x) => !aside.has(x.id)).slice(0, GRID_PAGE);
      setItems(page);
      setTotal(q.total);
      // a board's run shows the ones that didn't pass the checks too, unticked
      setState(Object.fromEntries(page.map((x) => [x.id, { ticked: x.grid_ok }])));
      setErr("");
    } catch (e) {
      setErr(String(e));
    }
  }, [order, aside, scope]);
  useEffect(() => { void load(true); }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (E.nudge(e)) { e.preventDefault(); return; }
      v.zoomKey(e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [v, E]);

  const ticked = useMemo(() => (items ?? []).filter((x) => state[x.id]?.ticked && !state[x.id]?.done && x.sides.length > 0), [items, state]);

  const confirmTicked = async () => {
    setBusy(true); setErr("");
    let ok = 0;
    const untick = new Set<number>();
    const queue = [...ticked];
    const worker = async () => {
      for (let it = queue.shift(); it; it = queue.shift()) {
        const cur = it;
        const r = await confirmSides(cur, cur.sides.map((s) => s.side), E);
        if (r.done.length > 0) onConfirmed?.(cur.listing_id);
        if (r.refused.length === 0) {
          ok++;
          setState((s) => ({ ...s, [cur.id]: { ticked: true, done: true } }));
        } else {
          untick.add(cur.id);
          setItems((xs) => xs && xs.map((x) => x.id === cur.id ? { ...x, sides: x.sides.filter((s) => !r.done.includes(s.side)), confirmed: [...x.confirmed, ...r.done] } : x));
          setState((s) => ({ ...s, [cur.id]: { ticked: false, refused: r.refused } }));
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setConfirmed((c) => c + ok);
    setBusy(false);
    // all went through: on to the next page, setting aside the tiles you
    // unticked. Refusals stay on screen until "Next page".
    if (untick.size === 0) nextPage(new Set(ticked.map((x) => x.id)));
  };
  // what wasn't confirmed (unticked, or refused) is set aside for the
  // one-at-a-time check; the page reloads when the set changes
  const nextPage = (justDone: Set<number> = new Set()) => {
    E.drop((items ?? []).flatMap((x) => x.sides.map((s) => edKey(x.id, s.side))));
    setAside((s) => new Set([...s, ...(items ?? []).filter((x) => !state[x.id]?.done && !justDone.has(x.id)).map((x) => x.id)]));
  };

  const left = Math.max(0, total - aside.size);
  // zoom makes every tile bigger, the whole card in view (no panning) and
  // never taller than the window
  const tileH = Math.min(TILE_H * v.zoom, Math.max(TILE_H, v.winH - 170));
  const bigH = Math.max(tileH, Math.min(EDIT_MIN_H, v.winH - 170));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg text-white">Quick confirm{label ? <span className="text-gray-400"> · {label}</span> : ""}</h2>
        <span className="text-sm text-gray-400">{left} left · {confirmed} confirmed · {aside.size} set aside</span>
        <button onClick={onStop} className="ml-auto px-2 py-1 rounded border border-gray-700 text-gray-300 hover:bg-gray-800 text-sm">Stop</button>
      </div>
      <p className="text-xs text-gray-400">
        {scope
          ? "This board's scans with a side still to confirm. The ones that passed the pre-grader's checks start ticked; tick the rest yourself once you've looked. "
          : "Scans whose lines passed the pre-grader's checks (template, catalog image, card shape), AI or not. Every tile starts ticked. "}
        Click a tile to untick it and leave it. {DRAG_HELP} {HELP}
      </p>
      <ViewControls v={v} sizes={false} grid />
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!items ? <p className="text-sm text-gray-500">Loading…</p> : items.length === 0 ? <p className="text-sm text-gray-300">Nothing left to quick-confirm.</p> : (
        <>
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${Math.round(2 * tileH * PREVIEW_ASPECT + 40)}px), 1fr))` }}>
            {items.map((it) => {
              const st = state[it.id] ?? { ticked: it.grid_ok };
              const isOpen = open === it.id;
              const big = isOpen || it.sides.some((s) => E.eds[edKey(it.id, s.side)]?.frame === "photo");
              const edited = it.sides.some((s) => isEdited(E.eds[edKey(it.id, s.side)]));
              const toggle = () => !st.done && !busy && setState((s) => ({ ...s, [it.id]: { ticked: !st.ticked } }));
              const tick = () => !st.done && !st.ticked && setState((s) => ({ ...s, [it.id]: { ticked: true } }));
              return (
                <div key={it.id} onClick={toggle} style={big ? { gridColumn: "1 / -1" } : undefined}
                  className={`cursor-pointer rounded border p-2 space-y-1 ${st.done ? "border-emerald-700 bg-emerald-950/30 opacity-60" : edited ? "border-yellow-600 bg-gray-950" : st.ticked ? "border-indigo-600 bg-gray-950" : "border-gray-800 bg-gray-950/40 opacity-70"}`}>
                  <div className="flex items-center gap-2 text-xs">
                    <input type="checkbox" readOnly checked={st.ticked || !!st.done} className="pointer-events-none" />
                    <span className="truncate text-gray-200">{it.name} #{it.number}</span>
                    {st.done && <span className="text-emerald-300">confirmed</span>}
                    {edited && !st.done && <span className="text-yellow-200">moved: saved on confirm</span>}
                    {!st.done && (
                      <button onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : it.id); }}
                        className="ml-auto px-1.5 py-0.5 rounded border border-gray-700 text-[11px] text-gray-300 hover:bg-gray-800"
                        title="Enlarge this tile, with its edge strips and corner views">{isOpen ? "close" : "open ⤢"}</button>
                    )}
                  </div>
                  {!it.grid_ok && !st.done && (
                    <div className="flex flex-wrap gap-2 text-[11px]">{it.sides.map((s) => <span key={s.side}><span className="capitalize text-gray-400">{s.side}</span> <CheckLabel s={s} /></span>)}</div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {it.sides.map((s) => (
                      <div key={s.side} className="space-y-1">
                        <SideView it={it} s={s} E={E} height={big ? bigH : tileH} zoom={1} eager={false} rectify={isOpen} onEdit={tick}
                          onGrab={() => setOpen(it.id)} />
                        {!st.done && <SideReadout it={it} s={s} E={E} compact={!isOpen} />}
                        {!st.done && isOpen && <SideBorders it={it} s={s} E={E} />}
                        {!st.done && <SideTools it={it} s={s} E={E} small />}
                      </div>
                    ))}
                  </div>
                  {isOpen && !st.done && <ItemViews it={it} E={E} />}
                  <div className="flex flex-wrap items-center gap-2"><ListingLine it={it} />
                    <a href={it.editor_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs text-gray-400 hover:text-gray-200">pre-grader ↗</a>
                  </div>
                  {st.refused && <div className="rounded border border-amber-700 bg-amber-950/40 p-1 text-[11px] text-amber-200">
                    {st.refused.map((r) => <div key={r.side + r.code}><b className="capitalize">{r.side}</b>: {r.reason}</div>)}
                  </div>}
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <button disabled={busy || ticked.length === 0} onClick={() => void confirmTicked()}
              className="px-3 py-1.5 rounded bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-40">
              {busy ? "Confirming…" : `Confirm ticked (${ticked.length})`}
            </button>
            {items.some((x) => state[x.id]?.done || state[x.id]?.refused) && !busy && (
              <button onClick={() => nextPage()} className="px-3 py-1.5 rounded border border-gray-700 text-gray-300 hover:bg-gray-800">Next page</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---- the watchlist page's two buttons (every watchlist card) ----

const ORDERS = ["newest", "ending", "price"] as const;

function OrderSelect({ order, pick }: { order: OutlineOrder; pick: (o: OutlineOrder) => void }) {
  return (
    <select value={order} onChange={(e) => pick(e.target.value as OutlineOrder)} className="rounded border border-gray-700 bg-gray-900 px-1 py-1 text-xs text-gray-300" title="Order of the run">
      <option value="newest">newest scans first</option><option value="ending">ending soonest</option><option value="price">highest price</option>
    </select>
  );
}

// The AI outline check paused on the pre-grader: these runs are a person
// confirming lines (no AI is queued) and Quick confirm goes by the
// pre-grader's programmatic checks, so they stay on.
const OUTLINE_PAUSED_NOTE = "The AI outline check is paused on the pre-grader. Quick confirm goes by the pre-grader's own checks and confirming by eye here still works.";
function PausedTag() {
  return <span className="px-1.5 py-0.5 rounded border border-amber-900/70 text-[11px] text-amber-300/80" title={OUTLINE_PAUSED_NOTE}>{AI_PAUSED_LABEL}</span>;
}

export function OutlineLaunch({ onStart }: { onStart: (mode: "one" | "grid", order: OutlineOrder) => void }) {
  const [counts, setCounts] = useState<{ one: number; grid: number } | null>(null);
  const [order, setOrder] = useState<OutlineOrder>(() => loadPref("outlineCheck.order", ORDERS, "newest"));
  const pause = useAIPause();
  const outlinePaused = !!pause && pause.paused.includes("outline");
  useEffect(() => {
    fetchOutlineQueue("one", "newest", 1).then((q) => setCounts({ one: q.one, grid: q.grid })).catch(() => setCounts(null));
  }, []);
  const pick = (o: OutlineOrder) => { setOrder(o); localStorage.setItem("outlineCheck.order", JSON.stringify(o)); };
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm print:hidden">
      <span className="text-xs text-gray-500">All watchlist scans:</span>
      <button onClick={() => onStart("one", order)} className="px-3 py-1 rounded border border-fuchsia-800 text-fuchsia-200 hover:bg-fuchsia-950/50"
        title="Confirm or drag the pre-grader's lines on watchlist listing scans, one at a time (keyboard: Enter, R, P, F, S, + / −, M)">
        Check outlines{counts ? ` (${counts.one})` : ""}
      </button>
      <button onClick={() => onStart("grid", order)} className="px-3 py-1 rounded border border-cyan-800 text-cyan-200 hover:bg-cyan-950/50"
        title={`Confirm, in pages, the watchlist scans whose lines passed the pre-grader's checks (or the AI's)${outlinePaused ? `\n\n${OUTLINE_PAUSED_NOTE}` : ""}`}>
        Quick confirm{counts ? ` (${counts.grid})` : ""}
      </button>
      <OrderSelect order={order} pick={pick} />
      {outlinePaused && <PausedTag />}
    </span>
  );
}

// ---- a board's own buttons: the run covers exactly what the board shows ----

// ai: also the AI centering button (the Consigner board, #46)
export function OutlineScope({ listings, label, onDone, ai }: { listings: OutlineScopeKey[]; label: string; onDone?: () => void; ai?: boolean }) {
  const keyStr = listings.map((k) => `${k.source}:${k.listing_id}`).join(",");
  // stable for the run: re-filtering the board behind it doesn't restart it
  const scope = useMemo(() => listings.slice(0, 5000), [keyStr]); // eslint-disable-line react-hooks/exhaustive-deps
  const [counts, setCounts] = useState<{ one: number; grid: number } | null>(null);
  const [order, setOrder] = useState<OutlineOrder>(() => loadPref("outlineCheck.boardOrder", ORDERS, "ending"));
  const pause = useAIPause();
  const outlinePaused = !!pause && pause.paused.includes("outline");
  const [run, setRun] = useState<{ mode: "one" | "grid"; scope: OutlineScopeKey[] } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (scope.length === 0) { setCounts({ one: 0, grid: 0 }); return; }
    let live = true;
    const t = setTimeout(() => {
      fetchOutlineQueue("one", "ending", 1, 0, false, scope).then((q) => live && setCounts({ one: q.one, grid: q.grid })).catch(() => live && setCounts(null));
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [scope, tick]);
  const pick = (o: OutlineOrder) => { setOrder(o); localStorage.setItem("outlineCheck.boardOrder", JSON.stringify(o)); };
  const confirmedIds = useRef(new Set<string>());
  const onConfirmed = useCallback((id: string) => { confirmedIds.current.add(id); }, []);
  if (counts && counts.one === 0 && !run) return ai ? <AICenteringButton listings={scope} label={label} /> : null;
  // what the run confirmed: on Stop the boards rebuild once and this one
  // reloads by itself, those rows showing as updating meanwhile
  const stop = () => {
    setRun(null);
    setTick((n) => n + 1);
    const ids = [...confirmedIds.current];
    confirmedIds.current = new Set();
    if (ids.length === 0) return;
    void outlineRunDone().catch(() => {}).finally(() => { announceOddsRefreshed(ids); onDone?.(); });
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs">
      <button onClick={() => setRun({ mode: "one", scope })} className="px-2 py-1 rounded border border-fuchsia-800 text-fuchsia-200 hover:bg-fuchsia-950/50"
        title="Check the outlines of this view's scans (as filtered), one at a time, and adjust them here">
        Check outlines{counts ? ` (${counts.one})` : ""}
      </button>
      <button onClick={() => setRun({ mode: "grid", scope })} className="px-2 py-1 rounded border border-cyan-800 text-cyan-200 hover:bg-cyan-950/50"
        title={`Quick-confirm this view's scans in pages: the ones that passed the checks start ticked${outlinePaused ? `\n\n${OUTLINE_PAUSED_NOTE}` : ""}`}>
        Quick confirm{counts ? ` (${counts.one}${counts.grid < counts.one ? ` · ${counts.grid} passed` : ""})` : ""}
      </button>
      {ai && <AICenteringButton listings={scope} label={label} />}
      <OrderSelect order={order} pick={pick} />
      {outlinePaused && <PausedTag />}
      {run && (
        <div className="fixed inset-0 z-40 overflow-auto bg-gray-950 p-4 text-sm">
          {run.mode === "grid"
            ? <OutlineGrid order={order} onStop={stop} scope={run.scope} label={label} onConfirmed={onConfirmed} />
            : <OutlineRun order={order} onStop={stop} scope={run.scope} label={label} onConfirmed={onConfirmed} />}
        </div>
      )}
    </span>
  );
}

// ---- a board's Outline filter ----

export type OutlineFilterValue = "" | "confirmed" | "unconfirmed" | "ai_adjusted" | "needs_me" | "borderline";
export function outlineMatches(o: GradeOdds | undefined, f: OutlineFilterValue): boolean {
  if (!f) return true;
  // an AI-adjusted outline is never "confirmed": only a person confirms
  if (f === "confirmed") return o?.outline === "confirmed";
  if (f === "ai_adjusted") return o?.outline === "ai_adjusted" || aiUnreviewed(o);
  if (f === "needs_me" || f === "borderline") return aiStateIs(o, f);
  return o?.outline === "open" || o?.outline === "partial" || o?.outline === "ai_adjusted";
}
export function OutlineFilter({ value, onChange }: { value: OutlineFilterValue; onChange: (v: OutlineFilterValue) => void }) {
  return (
    <label className="flex items-center gap-1.5" title="Outlines confirmed by a person: Check outlines, Quick confirm, an adjust here or in the pre-grader. AI-adjusted outlines aren't confirmed until a person approves them.">Outline
      <select value={value} onChange={(e) => onChange(e.target.value as OutlineFilterValue)}
        className="rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-gray-200">
        <option value="">Any</option><option value="confirmed">Confirmed ✓</option><option value="unconfirmed">Not confirmed yet</option>
        <option value="ai_adjusted">AI-adjusted, not reviewed</option><option value="needs_me">AI: needs me</option><option value="borderline">AI: borderline</option>
      </select>
    </label>
  );
}
