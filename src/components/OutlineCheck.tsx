import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchOutlineQueue, outlineImageURL, validateOutline,
  type OutlineItem, type OutlineOrder, type OutlineRefusal, type OutlineSide, type OutlineSideName,
} from "../lib/api";

// Outline check: confirm the pre-grader's lines on watchlist listing scans
// (magenta = the card's cut, cyan = the inner border) without opening the
// pre-grader. One at a time (keyboard: Enter, F, S, + / −, M) or a grid of
// the scans whose lines the AI outline check already passed. Confirming goes
// through the pre-grader's own validate; a side changed in its editor comes
// back into the queue as a new outline.

const HELP = "Magenta is the card's cut, cyan the inner border. Backdrop inside the magenta line, or card outside it: the cut is off.";

// ---- view settings (saved) ----

type Size = "S" | "M" | "L" | "Full";
const SIZES: Size[] = ["S", "M", "L", "Full"];
const MAGS = [0, 2, 3, 5] as const;
type Mag = (typeof MAGS)[number];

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
  const [mag, setMagS] = useState<Mag>(() => loadPref("outlineCheck.mag", MAGS, 0));
  const [winH, setWinH] = useState(() => window.innerHeight);
  useEffect(() => {
    const f = () => setWinH(window.innerHeight);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  const setSize = (s: Size) => { setSizeS(s); localStorage.setItem("outlineCheck.size", JSON.stringify(s)); };
  const setMag = (m: Mag) => { setMagS(m); localStorage.setItem("outlineCheck.mag", JSON.stringify(m)); };
  const height = size === "S" ? 420 : size === "M" ? 600 : size === "L" ? 800 : Math.max(300, winH - 140);
  const step = (d: 1 | -1) => setSize(SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(size) + d))]);
  return { size, setSize, mag, setMag, height, step };
}

function ViewControls({ v, sizes = true }: { v: ReturnType<typeof useOutlineView>; sizes?: boolean }) {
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
      <span className="inline-flex items-center gap-1 text-gray-500">Magnifier
        <span className="inline-flex rounded border border-gray-700 overflow-hidden">
          {MAGS.map((m) => <button key={m} onClick={() => v.setMag(m)} className={btn(v.mag === m)}>{m ? `${m}×` : "off"}</button>)}
        </span>
        <span className="text-gray-600">M</span>
      </span>
    </div>
  );
}

// ---- the picture, with a lens that follows the mouse ----

const LENS = 240;

export function OutlinePicture({ id, side, height, mag }: { id: number; side: OutlineSide; height: number; mag: Mag }) {
  const [src, setSrc] = useState<string>("");
  const [err, setErr] = useState("");
  const [lens, setLens] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    let live = true;
    setSrc(""); setErr("");
    outlineImageURL(id, side.side, side.measurement_id).then((u) => live && setSrc(u)).catch((e) => live && setErr(String(e)));
    return () => { live = false; };
  }, [id, side.side, side.measurement_id]);
  if (err) return <div style={{ height }} className="flex items-center justify-center rounded border border-rose-900 px-3 text-xs text-rose-300">{err}</div>;
  if (!src) return <div style={{ height, width: height * 0.72 }} className="animate-pulse rounded bg-gray-900" />;
  return (
    <div className="relative inline-block" style={{ cursor: mag ? "none" : undefined }}
      onMouseMove={(e) => {
        if (!mag) return;
        const r = e.currentTarget.getBoundingClientRect();
        setLens({ x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height });
      }}
      onMouseLeave={() => setLens(null)}>
      <img src={src} alt={`${side.side} outline`} style={{ height }} className="block select-none rounded" draggable={false} />
      {mag > 0 && lens && (
        <div className="pointer-events-none absolute rounded-full border-2 border-white/80 shadow-2xl" style={{
          width: LENS, height: LENS, left: lens.x - LENS / 2, top: lens.y - LENS / 2,
          backgroundImage: `url(${src})`, backgroundRepeat: "no-repeat",
          backgroundSize: `${lens.w * mag}px ${lens.h * mag}px`,
          backgroundPosition: `${LENS / 2 - lens.x * mag}px ${LENS / 2 - lens.y * mag}px`,
        }} />
      )}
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

export function OutlineRun({ order, onStop }: { order: OutlineOrder; onStop: () => void }) {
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
      const q = await fetchOutlineQueue("one", order, 200, 0, refresh);
      setTotal(q.total);
      setItems(q.items.filter((x) => !skipped.current.has(x.id)));
      setErr("");
    } catch (e) {
      setErr(String(e));
    }
  }, [order]);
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

  const confirm = useCallback(async (sides: OutlineSideName[], force = false) => {
    if (!cur || busy || sides.length === 0) return;
    setBusy(true); setErr("");
    try {
      const r = await validateOutline(cur.id, sides, force);
      if (!r.ok) { setRefused({ sides: r.sides, forceable: r.forceable, asked: sides }); return; }
      const left = cur.sides.filter((s) => !sides.includes(s.side));
      if (left.length > 0) { // one side confirmed: stay on the other
        setRefused(null);
        setItems((xs) => xs && [{ ...cur, sides: left, confirmed: [...cur.confirmed, ...sides] }, ...xs.slice(1)]);
      } else {
        setDone((d) => d + 1);
        setTotal((t) => Math.max(0, t - 1));
        advance();
      }
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  }, [cur, busy, advance]);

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
      if (e.key === "Enter") { e.preventDefault(); if (cur) void confirm(cur.sides.map((s) => s.side)); }
      else if (e.key === "f" || e.key === "F") openFix();
      else if (e.key === "s" || e.key === "S") skip();
      else if (e.key === "+" || e.key === "=") v.step(1);
      else if (e.key === "-" || e.key === "_") v.step(-1);
      else if (e.key === "m" || e.key === "M") v.setMag(v.mag ? 0 : 3);
      else return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cur, confirm, openFix, skip, v]);

  const left = Math.max(0, total - skipped.current.size);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg text-white">
          {cur ? <>{cur.name} <span className="text-gray-400">#{cur.number}</span></> : "Check outlines"}
          <span className="ml-2 text-sm text-gray-400">— {left} left{done ? ` · ${done} confirmed` : ""}{skipped.current.size ? ` · ${skipped.current.size} skipped` : ""}</span>
        </h2>
        {cur && <ListingLine it={cur} />}
        <button onClick={onStop} className="ml-auto px-2 py-1 rounded border border-gray-700 text-gray-300 hover:bg-gray-800 text-sm">Stop</button>
      </div>
      <p className="text-xs text-gray-400">{HELP}</p>
      <ViewControls v={v} />
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!items ? <p className="text-sm text-gray-500">Loading…</p> : !cur ? (
        <p className="text-sm text-gray-300">Nothing left to check{skipped.current.size ? ` (${skipped.current.size} skipped this run)` : ""}.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-4">
            {cur.sides.map((s) => (
              <div key={s.side + s.measurement_id} className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="capitalize text-gray-200">{s.side}</span>
                  <span className={AI_LABEL[s.ai][1]}>{AI_LABEL[s.ai][0]}</span>
                  {s.lr != null && s.tb != null && <span className="text-gray-500">{s.lr.toFixed(1)} / {s.tb.toFixed(1)}</span>}
                </div>
                <OutlinePicture id={cur.id} side={s} height={v.height} mag={v.mag} />
                <div className="flex gap-2 text-xs">
                  {cur.sides.length > 1 && (
                    <button disabled={busy} onClick={() => void confirm([s.side])}
                      className="px-2 py-0.5 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/60 disabled:opacity-40">{s.side} looks right</button>
                  )}
                  <button onClick={() => openFix(s)} className="px-2 py-0.5 rounded border border-gray-700 text-gray-300 hover:bg-gray-800">fix {s.side} ↗</button>
                </div>
              </div>
            ))}
          </div>
          {cur.confirmed.length > 0 && <p className="text-xs text-gray-500">Already confirmed: {cur.confirmed.join(", ")}</p>}
          {refused && <Refusals r={refused} busy={busy} onForce={() => void confirm(refused.asked, true)} />}
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={busy} onClick={() => void confirm(cur.sides.map((s) => s.side))}
              className="px-3 py-1.5 rounded bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-40">
              {cur.sides.length > 1 ? "Both look right ✓" : `${cur.sides[0].side[0].toUpperCase()}${cur.sides[0].side.slice(1)} looks right ✓`} <span className="text-emerald-200/70 text-xs">Enter</span>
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
type TileState = { ticked: boolean; refused?: OutlineRefusal[]; done?: boolean };

export function OutlineGrid({ order, onStop }: { order: OutlineOrder; onStop: () => void }) {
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
      const q = await fetchOutlineQueue("grid", order, GRID_PAGE + aside.size, 0, refresh);
      const page = q.items.filter((x) => !aside.has(x.id)).slice(0, GRID_PAGE);
      setItems(page);
      setTotal(q.total);
      setState(Object.fromEntries(page.map((x) => [x.id, { ticked: true }])));
      setErr("");
    } catch (e) {
      setErr(String(e));
    }
  }, [order, aside]);
  useEffect(() => { void load(true); }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "m" || e.key === "M") v.setMag(v.mag ? 0 : 3);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [v]);

  const ticked = useMemo(() => (items ?? []).filter((x) => state[x.id]?.ticked && !state[x.id]?.done), [items, state]);

  const confirmTicked = async () => {
    setBusy(true); setErr("");
    let ok = 0;
    const untick = new Set<number>();
    const queue = [...ticked];
    const worker = async () => {
      for (let it = queue.shift(); it; it = queue.shift()) {
        const cur = it;
        try {
          const r = await validateOutline(cur.id, cur.sides.map((s) => s.side));
          if (r.ok) {
            ok++;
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
    setAside((a) => new Set([...a, ...(items ?? []).filter((x) => !state[x.id]?.done && !justDone.has(x.id)).map((x) => x.id)]));
  };

  const left = Math.max(0, total - aside.size);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg text-white">Quick confirm</h2>
        <span className="text-sm text-gray-400">{left} left · {confirmed} confirmed · {aside.size} set aside</span>
        <button onClick={onStop} className="ml-auto px-2 py-1 rounded border border-gray-700 text-gray-300 hover:bg-gray-800 text-sm">Stop</button>
      </div>
      <p className="text-xs text-gray-400">
        Scans whose lines the AI outline check passed. Every tile starts ticked; click one to untick it and leave it for the editor. {HELP}
      </p>
      <ViewControls v={v} sizes={false} />
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!items ? <p className="text-sm text-gray-500">Loading…</p> : items.length === 0 ? <p className="text-sm text-gray-300">Nothing left to quick-confirm.</p> : (
        <>
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))" }}>
            {items.map((it) => {
              const st = state[it.id] ?? { ticked: true };
              return (
                <div key={it.id} onClick={() => !st.done && !busy && setState((s) => ({ ...s, [it.id]: { ticked: !st.ticked } }))}
                  className={`cursor-pointer rounded border p-2 space-y-1 ${st.done ? "border-emerald-700 bg-emerald-950/30 opacity-60" : st.ticked ? "border-indigo-600 bg-gray-950" : "border-gray-800 bg-gray-950/40 opacity-70"}`}>
                  <div className="flex items-center gap-2 text-xs">
                    <input type="checkbox" readOnly checked={st.ticked || !!st.done} className="pointer-events-none" />
                    <span className="truncate text-gray-200">{it.name} #{it.number}</span>
                    {st.done && <span className="text-emerald-300">confirmed</span>}
                  </div>
                  <div className="flex gap-2" onClick={(e) => v.mag && e.stopPropagation()}>
                    {it.sides.map((s) => <OutlinePicture key={s.side} id={it.id} side={s} height={220} mag={v.mag} />)}
                  </div>
                  <div className="flex flex-wrap items-center gap-2"><ListingLine it={it} />
                    <a href={it.editor_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs text-gray-400 hover:text-gray-200">fix ↗</a>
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

// ---- the page's two buttons ----

export function OutlineLaunch({ onStart }: { onStart: (mode: "one" | "grid", order: OutlineOrder) => void }) {
  const [counts, setCounts] = useState<{ one: number; grid: number } | null>(null);
  const [order, setOrder] = useState<OutlineOrder>(() => loadPref("outlineCheck.order", ["newest", "ending", "price"] as const, "newest"));
  useEffect(() => {
    fetchOutlineQueue("one", "newest", 1).then((q) => setCounts({ one: q.one, grid: q.grid })).catch(() => setCounts(null));
  }, []);
  const pick = (o: OutlineOrder) => { setOrder(o); localStorage.setItem("outlineCheck.order", JSON.stringify(o)); };
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm print:hidden">
      <button onClick={() => onStart("one", order)} className="px-3 py-1 rounded border border-fuchsia-800 text-fuchsia-200 hover:bg-fuchsia-950/50"
        title="Confirm the pre-grader's lines on watchlist listing scans, one at a time (keyboard: Enter, F, S, + / −, M)">
        Check outlines{counts ? ` (${counts.one})` : ""}
      </button>
      <button onClick={() => onStart("grid", order)} className="px-3 py-1 rounded border border-cyan-800 text-cyan-200 hover:bg-cyan-950/50"
        title="Confirm, in pages, the scans whose lines the AI outline check passed">
        Quick confirm{counts ? ` (${counts.grid})` : ""}
      </button>
      <select value={order} onChange={(e) => pick(e.target.value as OutlineOrder)} className="rounded border border-gray-700 bg-gray-900 px-1 py-1 text-xs text-gray-300" title="Order of the run">
        <option value="newest">newest scans first</option><option value="ending">ending soonest</option><option value="price">highest price</option>
      </select>
    </span>
  );
}
