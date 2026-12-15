import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { announceOddsRefreshed } from "../lib/useOddsReload";
import { AI_PAUSED_LABEL, useAIPause } from "../lib/aiPause";
import {
  adjustOutline, fetchOutlineGeometry, fetchOutlineQueue, outlineImageURL, outlineRunDone, validateOutline,
  type GradeOdds,
  type OutlineGeometry, type OutlineInnerLines, type OutlineItem, type OutlineOrder, type OutlineRefusal,
  type OutlineScopeKey, type OutlineSide, type OutlineSideName,
} from "../lib/api";

// Outline check: confirm the pre-grader's lines on watchlist listing scans
// (magenta = the card's cut, cyan = the inner border) without opening the
// pre-grader. One at a time (keyboard: Enter, A, F, S, + / −, M) or a grid of
// the scans whose lines the AI outline check already passed. Confirming goes
// through the pre-grader's own validate; a side changed in its editor comes
// back into the queue as a new outline.

const HELP = "Magenta is the card's cut, cyan the inner border. Backdrop inside the magenta line, or card outside it: the cut is off.";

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

export function OutlinePicture({ id, side, measurementId, height, zoom, children }: {
  id: number; side: OutlineSideName; measurementId: number; height: number; zoom: Zoom;
  children?: (imgH: number) => ReactNode;
}) {
  const [src, setSrc] = useState<string>("");
  const [err, setErr] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  useEffect(() => {
    let live = true;
    setSrc(""); setErr("");
    outlineImageURL(id, side, measurementId).then((u) => live && setSrc(u)).catch((e) => live && setErr(String(e)));
    return () => { live = false; };
  }, [id, side, measurementId]);
  const imgH = height * zoom;
  const w = Math.round(height * PREVIEW_ASPECT);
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
      <div className="relative" style={{ height: imgH, width: Math.round(imgH * PREVIEW_ASPECT) }}>
        <img src={src} alt={`${side} outline`} style={{ height: imgH }} className="block max-w-none select-none" draggable={false} />
        {children?.(imgH)}
      </div>
    </div>
  );
}

// ---- the quick fix: drag the cut's corners / edges and the inner lines ----

type Pt = [number, number];
type Draft = { cut: Pt[]; inner: OutlineInnerLines; innerMoved: boolean };
type Grab = { kind: "corner"; i: number } | { kind: "edge"; e: number } | { kind: "inner"; k: keyof OutlineInnerLines };

function draftFrom(g: OutlineGeometry): Draft {
  const W = g.card_w_mm, H = g.card_h_mm;
  const i = g.inner_mm ?? { left: 3, right: 3, top: 3, bottom: 3 };
  return {
    cut: [[0, 0], [W, 0], [W, H], [0, H]],
    inner: { left: i.left, right: W - i.right, top: i.top, bottom: H - i.bottom },
    innerMoved: !g.inner_mm, // no inner measured: the lines are a guess to drag into place
  };
}

// centering from the draft, as the grader reads it (left share / top share)
function draftCentering(d: Draft) {
  const [tl, tr, br, bl] = d.cut;
  const l = d.inner.left - (tl[0] + bl[0]) / 2, r = (tr[0] + br[0]) / 2 - d.inner.right;
  const t = d.inner.top - (tl[1] + tr[1]) / 2, b = (bl[1] + br[1]) / 2 - d.inner.bottom;
  return { lr: (100 * l) / (l + r), tb: (100 * t) / (t + b), ok: l > 0 && r > 0 && t > 0 && b > 0 };
}

// edges: top = corners 0,1 · right = 1,2 · bottom = 2,3 · left = 3,0
const EDGES: [number, number, "x" | "y"][] = [[0, 1, "y"], [1, 2, "x"], [2, 3, "y"], [3, 0, "x"]];

function OutlineEditor({ g, imgH, draft, setDraft }: { g: OutlineGeometry; imgH: number; draft: Draft; setDraft: (d: Draft) => void }) {
  const ppmm = imgH / (g.card_h_mm + 2 * g.margin_mm);
  const px = (mm: number) => (mm + g.margin_mm) * ppmm;
  const drag = useRef<{ grab: Grab; x: number; y: number; d: Draft } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const mmAt = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / ppmm - g.margin_mm, (e.clientY - r.top) / ppmm - g.margin_mm] as Pt;
  };
  const start = (grab: Grab) => (e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault();
    const [x, y] = mmAt(e);
    drag.current = { grab, x, y, d: draft };
    svg.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const s = drag.current;
    if (!s) return;
    const [x, y] = mmAt(e);
    const dx = x - s.x, dy = y - s.y;
    const cut = s.d.cut.map((p) => [...p] as Pt);
    const inner = { ...s.d.inner };
    let innerMoved = s.d.innerMoved;
    if (s.grab.kind === "corner") {
      cut[s.grab.i] = [s.d.cut[s.grab.i][0] + dx, s.d.cut[s.grab.i][1] + dy];
    } else if (s.grab.kind === "edge") {
      const [a, b, axis] = EDGES[s.grab.e];
      for (const i of [a, b]) cut[i] = axis === "x" ? [s.d.cut[i][0] + dx, s.d.cut[i][1]] : [s.d.cut[i][0], s.d.cut[i][1] + dy];
    } else {
      const k = s.grab.k;
      inner[k] = s.d.inner[k] + (k === "left" || k === "right" ? dx : dy);
      innerMoved = true;
    }
    setDraft({ cut, inner, innerMoved });
  };
  const end = () => { drag.current = null; };
  const P = draft.cut.map(([x, y]) => [px(x), px(y)] as Pt);
  const ix0 = px(draft.inner.left), ix1 = px(draft.inner.right), iy0 = px(draft.inner.top), iy1 = px(draft.inner.bottom);
  const R = 7;
  const handle = (key: string, cx: number, cy: number, grab: Grab, color: string, cursor: string) => (
    <circle key={key} data-handle="1" cx={cx} cy={cy} r={R} fill={color} fillOpacity={0.35} stroke={color} strokeWidth={2}
      style={{ cursor }} onPointerDown={start(grab)} />
  );
  return (
    <svg ref={svg} className="absolute inset-0" width="100%" height="100%" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <rect x={ix0} y={iy0} width={Math.max(0, ix1 - ix0)} height={Math.max(0, iy1 - iy0)} fill="none" stroke="#a3e635" strokeWidth={1.5} strokeDasharray="6 4" />
      <polygon points={P.map((p) => p.join(",")).join(" ")} fill="none" stroke="#facc15" strokeWidth={1.5} strokeDasharray="6 4" />
      {EDGES.map(([a, b, axis], e) => handle(`e${e}`, (P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2, { kind: "edge", e }, "#facc15", axis === "x" ? "ew-resize" : "ns-resize"))}
      {P.map((p, i) => handle(`c${i}`, p[0], p[1], { kind: "corner", i }, "#facc15", "move"))}
      {handle("il", ix0, (iy0 + iy1) / 2, { kind: "inner", k: "left" }, "#a3e635", "ew-resize")}
      {handle("ir", ix1, (iy0 + iy1) / 2, { kind: "inner", k: "right" }, "#a3e635", "ew-resize")}
      {handle("it", (ix0 + ix1) / 2, iy0, { kind: "inner", k: "top" }, "#a3e635", "ns-resize")}
      {handle("ib", (ix0 + ix1) / 2, iy1, { kind: "inner", k: "bottom" }, "#a3e635", "ns-resize")}
    </svg>
  );
}

const ADJUST_HELP = "Drag the yellow corners or edge dots onto the card's real cut, and the green dots onto the inner border. Enter saves, Esc cancels, R resets.";

// one side being adjusted: its geometry, the draft, saving
function useAdjust(onSaved: (id: number, side: OutlineSideName) => void) {
  const [ed, setEd] = useState<{ id: number; side: OutlineSideName; g: OutlineGeometry | null; draft: Draft | null; err: string; busy: boolean } | null>(null);
  const open = useCallback(async (id: number, side: OutlineSideName) => {
    setEd({ id, side, g: null, draft: null, err: "", busy: false });
    try {
      const g = await fetchOutlineGeometry(id, side);
      setEd((e) => e && e.id === id && e.side === side ? { ...e, g, draft: draftFrom(g) } : e);
    } catch (err) {
      setEd((e) => e && { ...e, err: String(err) });
    }
  }, []);
  const save = useCallback(async () => {
    if (!ed?.g || !ed.draft || ed.busy) return;
    const { id, side, g, draft } = ed;
    setEd({ ...ed, busy: true, err: "" });
    try {
      const r = await adjustOutline(id, side, g.measurement_id, draft.cut, draft.innerMoved ? draft.inner : undefined);
      if (r.ok) { setEd(null); onSaved(id, side); return; }
      if (r.changed) { // reload the new outline
        setEd({ ...ed, busy: false, err: r.message });
        void open(id, side);
        return;
      }
      setEd({ ...ed, busy: false, err: r.message });
    } catch (err) {
      setEd({ ...ed, busy: false, err: String(err) });
    }
  }, [ed, onSaved, open]);
  const reset = useCallback(() => setEd((e) => e?.g ? { ...e, draft: draftFrom(e.g) } : e), []);
  return { ed, setEd, open, save, reset, close: () => setEd(null) };
}
type Adjust = ReturnType<typeof useAdjust>;

function AdjustBar({ a }: { a: Adjust }) {
  const ed = a.ed;
  if (!ed) return null;
  const c = ed.draft && draftCentering(ed.draft);
  return (
    <div className="space-y-1">
      <p className="text-xs text-gray-400">{ADJUST_HELP}</p>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button disabled={!ed.draft || ed.busy} onClick={() => void a.save()} className="px-3 py-1 rounded bg-yellow-600 text-gray-950 hover:bg-yellow-500 disabled:opacity-40">
          {ed.busy ? "Saving…" : `Save ${ed.side} outline`} <span className="opacity-70">Enter</span>
        </button>
        <button onClick={a.reset} className="px-2 py-1 rounded border border-gray-700 text-gray-300 hover:bg-gray-800">Reset <span className="text-gray-500">R</span></button>
        <button onClick={a.close} className="px-2 py-1 rounded border border-gray-700 text-gray-300 hover:bg-gray-800">Cancel <span className="text-gray-500">Esc</span></button>
        {c && <span className={c.ok ? "text-gray-300" : "text-rose-300"}>≈ {c.ok ? `${c.lr.toFixed(1)} / ${c.tb.toFixed(1)}` : "the green lines must sit inside the yellow cut"}</span>}
        {ed.g && !ed.g.inner_mm && <span className="text-amber-300">no inner border measured: place the green lines</span>}
      </div>
      {ed.err && <p className="text-xs text-rose-300">{ed.err}</p>}
    </div>
  );
}

// the picture of a side, with the editor on it while that side is adjusted
function SidePicture({ it, s, a, height, zoom }: { it: OutlineItem; s: OutlineSide; a: Adjust; height: number; zoom: Zoom }) {
  const ed = a.ed && a.ed.id === it.id && a.ed.side === s.side ? a.ed : null;
  const mid = ed?.g?.measurement_id ?? s.measurement_id;
  return (
    <OutlinePicture id={it.id} side={s.side} measurementId={mid} height={height} zoom={zoom}>
      {ed?.g && ed.draft ? (imgH) => <OutlineEditor g={ed.g!} imgH={imgH} draft={ed.draft!} setDraft={(d) => a.setEd((e) => e && { ...e, draft: d })} /> : undefined}
    </OutlinePicture>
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

function Refusals({ r, onForce, busy }: { r: { sides: OutlineRefusal[]; forceable: boolean }; onForce: () => void; busy: boolean }) {
  return (
    <div className="rounded border border-amber-700 bg-amber-950/40 p-2 text-xs text-amber-200 space-y-1">
      {r.sides.map((s) => <div key={s.side + s.code}><b className="capitalize">{s.side}</b>: {s.reason}</div>)}
      {r.forceable && (
        <button disabled={busy} onClick={onForce} className="mt-1 px-2 py-0.5 rounded border border-amber-600 text-amber-100 hover:bg-amber-900/60 disabled:opacity-40">
          I&apos;ve looked: confirm anyway
        </button>
      )}
    </div>
  );
}

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
};

// ---- one at a time ----

type RunProps = {
  order: OutlineOrder; onStop: () => void; scope?: OutlineScopeKey[]; label?: string;
  onConfirmed?: (listingId: string) => void; // a side confirmed or adjusted
};

export function OutlineRun({ order, onStop, scope, label, onConfirmed }: RunProps) {
  const v = useOutlineView();
  const [items, setItems] = useState<OutlineItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<{ sides: OutlineRefusal[]; forceable: boolean; asked: OutlineSideName[] } | null>(null);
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
    nx?.sides.forEach((s) => { void outlineImageURL(nx.id, s.side, s.measurement_id).catch(() => {}); });
  }, [items]);

  const advance = useCallback(() => {
    setRefused(null);
    setItems((xs) => {
      const rest = (xs ?? []).slice(1);
      if (rest.length < 5) void load();
      return rest;
    });
  }, [load]);

  // sides confirmed (or adjusted): stay on the other side, or move on
  const sidesDone = useCallback((sides: OutlineSideName[]) => {
    if (!cur) return;
    onConfirmed?.(cur.listing_id);
    const left = cur.sides.filter((s) => !sides.includes(s.side));
    if (left.length > 0) {
      setRefused(null);
      setItems((xs) => xs && [{ ...cur, sides: left, confirmed: [...cur.confirmed, ...sides] }, ...xs.slice(1)]);
    } else {
      setDone((d) => d + 1);
      setTotal((t) => Math.max(0, t - 1));
      advance();
    }
  }, [cur, advance, onConfirmed]);

  const a = useAdjust(useCallback((_id: number, side: OutlineSideName) => sidesDone([side]), [sidesDone]));

  const confirm = useCallback(async (sides: OutlineSideName[], force = false) => {
    if (!cur || busy || sides.length === 0) return;
    setBusy(true); setErr("");
    try {
      const r = await validateOutline(cur.id, sides, force);
      if (!r.ok) { setRefused({ sides: r.sides, forceable: r.forceable, asked: sides }); return; }
      sidesDone(sides);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  }, [cur, busy, sidesDone]);

  const skip = useCallback(() => {
    if (!cur) return;
    skipped.current.add(cur.id);
    a.close();
    advance();
  }, [cur, advance, a]);

  const openFix = useCallback((s?: OutlineSide) => {
    if (cur) window.open((s ?? cur.sides[0]).editor_url, "_blank", "noopener");
  }, [cur]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (a.ed) { // adjusting
        if (e.key === "Enter") { e.preventDefault(); void a.save(); }
        else if (e.key === "Escape") a.close();
        else if (e.key === "r" || e.key === "R") a.reset();
        else if (e.key === "+" || e.key === "=") v.step(1);
        else if (e.key === "-" || e.key === "_") v.step(-1);
        else v.zoomKey(e.key);
        return;
      }
      if (e.key === "Enter") { e.preventDefault(); if (cur) void confirm(cur.sides.map((s) => s.side)); }
      else if ((e.key === "a" || e.key === "A") && cur) void a.open(cur.id, cur.sides[0].side);
      else if (e.key === "f" || e.key === "F") openFix();
      else if (e.key === "s" || e.key === "S") skip();
      else if (e.key === "+" || e.key === "=") v.step(1);
      else if (e.key === "-" || e.key === "_") v.step(-1);
      else v.zoomKey(e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cur, confirm, openFix, skip, v, a]);

  const left = Math.max(0, total - skipped.current.size);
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
      <p className="text-xs text-gray-400">{HELP} A adjusts the lines here; F opens the pre-grader.</p>
      <ViewControls v={v} />
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!items ? <p className="text-sm text-gray-500">Loading…</p> : !cur ? (
        <p className="text-sm text-gray-300">Nothing left to check{skipped.current.size ? ` (${skipped.current.size} skipped this run)` : ""}.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-4">
            {cur.sides.map((s) => {
              const editing = a.ed?.id === cur.id && a.ed.side === s.side;
              return (
                <div key={s.side + s.measurement_id} className="space-y-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="capitalize text-gray-200">{s.side}</span>
                    <span className={AI_LABEL[s.ai][1]}>{AI_LABEL[s.ai][0]}</span>
                    {s.lr != null && s.tb != null && <span className="text-gray-500">{s.lr.toFixed(1)} / {s.tb.toFixed(1)}</span>}
                  </div>
                  <SidePicture it={cur} s={s} a={a} height={v.height} zoom={v.zoom} />
                  {editing ? <AdjustBar a={a} /> : (
                    <div className="flex gap-2 text-xs">
                      {cur.sides.length > 1 && (
                        <button disabled={busy || !!a.ed} onClick={() => void confirm([s.side])}
                          className="px-2 py-0.5 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/60 disabled:opacity-40">{s.side} looks right</button>
                      )}
                      <button disabled={!!a.ed} onClick={() => void a.open(cur.id, s.side)}
                        className="px-2 py-0.5 rounded border border-yellow-700 text-yellow-200 hover:bg-yellow-950/50 disabled:opacity-40">adjust {s.side}</button>
                      <button onClick={() => openFix(s)} className="px-2 py-0.5 rounded border border-gray-700 text-gray-400 hover:bg-gray-800">pre-grader ↗</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {cur.confirmed.length > 0 && <p className="text-xs text-gray-500">Already confirmed: {cur.confirmed.join(", ")}</p>}
          {refused && <Refusals r={refused} busy={busy} onForce={() => void confirm(refused.asked, true)} />}
          {!a.ed && (
            <div className="flex flex-wrap items-center gap-2">
              <button disabled={busy} onClick={() => void confirm(cur.sides.map((s) => s.side))}
                className="px-3 py-1.5 rounded bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-40">
                {cur.sides.length > 1 ? "Both look right ✓" : `${cur.sides[0].side[0].toUpperCase()}${cur.sides[0].side.slice(1)} looks right ✓`} <span className="text-emerald-200/70 text-xs">Enter</span>
              </button>
              <button onClick={() => void a.open(cur.id, cur.sides[0].side)} className="px-3 py-1.5 rounded border border-yellow-700 text-yellow-100 hover:bg-yellow-950/50">Adjust lines <span className="text-yellow-200/60 text-xs">A</span></button>
              <button onClick={() => openFix()} className="px-3 py-1.5 rounded border border-gray-700 text-gray-200 hover:bg-gray-800">Fix in pre-grader ↗ <span className="text-gray-500 text-xs">F</span></button>
              <button onClick={skip} className="px-3 py-1.5 rounded border border-gray-700 text-gray-300 hover:bg-gray-800">Skip <span className="text-gray-500 text-xs">S</span></button>
              {busy && <span className="text-xs text-gray-400">confirming…</span>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---- quick-confirm grid ----

const GRID_PAGE = 18;
const TILE_H = 220;
const EDIT_MIN_H = 600; // a small tile being adjusted grows to this, across the row
type TileState = { ticked: boolean; refused?: OutlineRefusal[]; done?: boolean };

export function OutlineGrid({ order, onStop, scope, label, onConfirmed }: RunProps) {
  const v = useOutlineView();
  const [items, setItems] = useState<OutlineItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<Record<number, TileState>>({});
  const [confirmed, setConfirmed] = useState(0);
  const [aside, setAside] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async (refresh = false) => {
    try {
      // set-aside tiles stay in the queue: ask for enough to fill a page past them
      const q = await fetchOutlineQueue("grid", order, GRID_PAGE + aside.size, 0, refresh, scope);
      const page = q.items.filter((x) => !aside.has(x.id)).slice(0, GRID_PAGE);
      setItems(page);
      setTotal(q.total);
      // a board's run shows the sides the AI didn't pass too, unticked
      setState(Object.fromEntries(page.map((x) => [x.id, { ticked: x.grid_ok }])));
      setErr("");
    } catch (e) {
      setErr(String(e));
    }
  }, [order, aside, scope]);
  useEffect(() => { void load(true); }, [load]);

  // a side adjusted in place: the tile is done when no side is left
  const a = useAdjust(useCallback((id: number, side: OutlineSideName) => {
    setItems((xs) => xs && xs.map((x) => x.id === id ? { ...x, sides: x.sides.filter((s) => s.side !== side), confirmed: [...x.confirmed, side] } : x));
    const it = items?.find((x) => x.id === id);
    if (it) onConfirmed?.(it.listing_id);
    if (it && it.sides.every((s) => s.side === side)) {
      setState((s) => ({ ...s, [id]: { ticked: true, done: true } }));
      setConfirmed((c) => c + 1);
    }
  }, [items, onConfirmed]));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (a.ed) {
        if (e.key === "Enter") { e.preventDefault(); void a.save(); return; }
        if (e.key === "Escape") { a.close(); return; }
        if (e.key === "r" || e.key === "R") { a.reset(); return; }
        if (e.key === "+" || e.key === "=") { v.step(1); return; }
        if (e.key === "-" || e.key === "_") { v.step(-1); return; }
      }
      v.zoomKey(e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [v, a]);

  const ticked = useMemo(() => (items ?? []).filter((x) => state[x.id]?.ticked && !state[x.id]?.done && x.sides.length > 0), [items, state]);

  const confirmTicked = async () => {
    setBusy(true); setErr("");
    let ok = 0;
    const untick = new Set<number>();
    const queue = [...ticked];
    const worker = async () => {
      for (let it = queue.shift(); it; it = queue.shift()) {
        const cur = it;
        try {
          // a tile the AI didn't pass is only ticked by hand: that's "I've looked"
          const r = await validateOutline(cur.id, cur.sides.map((s) => s.side), !cur.grid_ok);
          if (r.ok) {
            ok++;
            onConfirmed?.(cur.listing_id);
            setState((s) => ({ ...s, [cur.id]: { ticked: true, done: true } }));
          } else {
            untick.add(cur.id);
            setState((s) => ({ ...s, [cur.id]: { ticked: false, refused: r.sides } }));
          }
        } catch (e) {
          untick.add(cur.id);
          setState((s) => ({ ...s, [cur.id]: { ticked: false, refused: [{ side: cur.sides[0].side, code: "error", reason: String(e) }] } }));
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
  // what wasn't confirmed (unticked, or refused) is set aside for the editor;
  // the page reloads when the set changes
  const nextPage = (justDone: Set<number> = new Set()) => {
    a.close();
    setAside((s) => new Set([...s, ...(items ?? []).filter((x) => !state[x.id]?.done && !justDone.has(x.id)).map((x) => x.id)]));
  };

  const left = Math.max(0, total - aside.size);
  // zoom makes every tile bigger, the whole card in view (no panning) and
  // never taller than the window
  const tileH = Math.min(TILE_H * v.zoom, Math.max(TILE_H, v.winH - 170));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg text-white">Quick confirm{label ? <span className="text-gray-400"> · {label}</span> : ""}</h2>
        <span className="text-sm text-gray-400">{left} left · {confirmed} confirmed · {aside.size} set aside</span>
        <button onClick={onStop} className="ml-auto px-2 py-1 rounded border border-gray-700 text-gray-300 hover:bg-gray-800 text-sm">Stop</button>
      </div>
      <p className="text-xs text-gray-400">
        {scope
          ? "This board's scans with a side still to confirm. The ones the AI outline check passed start ticked; tick the rest yourself once you've looked. "
          : "Scans whose lines the AI outline check passed. Every tile starts ticked. "}
        Click a tile to untick it and leave it, or “adjust” to drag its lines here. {HELP}
      </p>
      <ViewControls v={v} sizes={false} grid />
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!items ? <p className="text-sm text-gray-500">Loading…</p> : items.length === 0 ? <p className="text-sm text-gray-300">Nothing left to quick-confirm.</p> : (
        <>
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${Math.round(2 * tileH * PREVIEW_ASPECT + 40)}px), 1fr))` }}>
            {items.map((it) => {
              const st = state[it.id] ?? { ticked: it.grid_ok };
              const editing = a.ed?.id === it.id;
              const toggle = () => !st.done && !busy && !editing && setState((s) => ({ ...s, [it.id]: { ticked: !st.ticked } }));
              return (
                <div key={it.id} onClick={toggle} style={editing && tileH < EDIT_MIN_H ? { gridColumn: "1 / -1" } : undefined}
                  className={`rounded border p-2 space-y-1 ${editing ? "border-yellow-600 bg-gray-950" : "cursor-pointer"} ${!editing && (st.done ? "border-emerald-700 bg-emerald-950/30 opacity-60" : st.ticked ? "border-indigo-600 bg-gray-950" : "border-gray-800 bg-gray-950/40 opacity-70")}`}>
                  <div className="flex items-center gap-2 text-xs">
                    <input type="checkbox" readOnly checked={st.ticked || !!st.done} className="pointer-events-none" />
                    <span className="truncate text-gray-200">{it.name} #{it.number}</span>
                    {st.done && <span className="text-emerald-300">confirmed</span>}
                    {!it.grid_ok && !st.done && <span className="text-amber-300/80">{it.sides.map((s) => `${s.side}: ${AI_LABEL[s.ai][0].replace("AI: ", "AI ")}`).join(" · ")}</span>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {it.sides.map((s) => (
                      <div key={s.side} className="space-y-1" onClick={(e) => editing && e.stopPropagation()}>
                        <SidePicture it={it} s={s} a={a} height={editing ? Math.max(tileH, Math.min(EDIT_MIN_H, v.winH - 170)) : tileH} zoom={1} />
                        {editing && a.ed?.side === s.side ? <AdjustBar a={a} /> : !st.done && (
                          <button disabled={busy || (!!a.ed && !editing)} onClick={(e) => { e.stopPropagation(); void a.open(it.id, s.side); }}
                            className="text-[11px] px-1.5 py-0.5 rounded border border-yellow-800 text-yellow-200 hover:bg-yellow-950/50 disabled:opacity-40">adjust {s.side}</button>
                        )}
                      </div>
                    ))}
                  </div>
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
            <button disabled={busy || ticked.length === 0 || !!a.ed} onClick={() => void confirmTicked()}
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
// confirming lines (no AI is queued), so they stay on; only the "AI ✓"
// list stops growing until it's resumed.
const OUTLINE_PAUSED_NOTE = "The AI outline check is paused on the pre-grader: no new scans get an AI ✓ until it's resumed. Confirming by eye here still works.";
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
        title="Confirm the pre-grader's lines on watchlist listing scans, one at a time (keyboard: Enter, A, F, S, + / −, M)">
        Check outlines{counts ? ` (${counts.one})` : ""}
      </button>
      <button onClick={() => onStart("grid", order)} className="px-3 py-1 rounded border border-cyan-800 text-cyan-200 hover:bg-cyan-950/50"
        title={`Confirm, in pages, the watchlist scans whose lines the AI outline check passed${outlinePaused ? `\n\n${OUTLINE_PAUSED_NOTE}` : ""}`}>
        Quick confirm{counts ? ` (${counts.grid})` : ""}
      </button>
      <OrderSelect order={order} pick={pick} />
      {outlinePaused && <PausedTag />}
    </span>
  );
}

// ---- a board's own buttons: the run covers exactly what the board shows ----

export function OutlineScope({ listings, label, onDone }: { listings: OutlineScopeKey[]; label: string; onDone?: () => void }) {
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
  if (counts && counts.one === 0 && !run) return null;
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
        title={`Quick-confirm this view's scans in pages: the AI-passed ones start ticked${outlinePaused ? `\n\n${OUTLINE_PAUSED_NOTE}` : ""}`}>
        Quick confirm{counts ? ` (${counts.one}${counts.grid < counts.one ? ` · ${counts.grid} AI ✓` : ""})` : ""}
      </button>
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

export type OutlineFilterValue = "" | "confirmed" | "unconfirmed";
export function outlineMatches(o: GradeOdds | undefined, f: OutlineFilterValue): boolean {
  if (!f) return true;
  if (f === "confirmed") return o?.outline === "confirmed";
  return o?.outline === "open" || o?.outline === "partial";
}
export function OutlineFilter({ value, onChange }: { value: OutlineFilterValue; onChange: (v: OutlineFilterValue) => void }) {
  return (
    <label className="flex items-center gap-1.5" title="Outlines confirmed by a person: Check outlines, Quick confirm, an adjust here or in the pre-grader">Outline
      <select value={value} onChange={(e) => onChange(e.target.value as OutlineFilterValue)}
        className="rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-gray-200">
        <option value="">Any</option><option value="confirmed">Confirmed ✓</option><option value="unconfirmed">Not confirmed yet</option>
      </select>
    </label>
  );
}
