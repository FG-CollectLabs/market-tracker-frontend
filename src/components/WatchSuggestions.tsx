import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  approveWatchSuggestions,
  decideWatchSuggestion,
  fetchWatchSuggestions,
  runWatchSuggestions,
  type SuggestionType,
  type WatchSuggestion,
} from "../lib/api";
import { cardThumb } from "../lib/thumb";
import {
  approveMessage,
  CONFIDENCE_BADGE,
  confidenceOf,
  confirmAllText,
  groupByType,
  reasonOf,
  runMessage,
  selectedOfType,
  SUGGESTION_TYPES,
  tierChange,
  toggleSelected,
  TYPE_LABEL,
} from "../lib/watchSuggestions";

// Weekly watchlist suggestions (the suggest-watch job): cards to add, tier
// moves and removals. Nothing changes until you approve; dismiss hides that
// type for that card for 60 days.

const RULE: Record<WatchSuggestion["rule"], { label: string; cls: string }> = {
  raw_window: { label: "Raw copies", cls: "bg-green-900/50 text-green-200" },
  under_make: { label: "Slab under cost", cls: "bg-sky-900/50 text-sky-200" },
  auction_discount: { label: "Auction discount", cls: "bg-amber-900/50 text-amber-200" },
  tier_add: { label: "Suggested tier", cls: "bg-indigo-900/50 text-indigo-200" },
  tier_move: { label: "Tier move", cls: "bg-violet-900/50 text-violet-200" },
  tier_remove: { label: "Remove", cls: "bg-red-900/50 text-red-200" },
};

const TYPE_HELP: Record<SuggestionType, string> = {
  add: "Cards you aren't watching. Approve watches the card with its targets (and suggested tier).",
  move: "Same new tier two weekly runs in a row. Approve sets the tier. Tiers you set yourself are never moved.",
  remove: "Losing money after FanCash and combined shipping two weekly runs in a row. Approve removes the card and its targets.",
};

const OPEN_KEY = "watchlist.suggestions.open";

export default function WatchSuggestions({ onAccepted }: { onAccepted: () => void }) {
  const [xs, setXs] = useState<WatchSuggestion[] | null>(null);
  // Collapsed unless you left it open (remembered per browser).
  const [open, setOpenState] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const setOpen = (f: (v: boolean) => boolean) => setOpenState((v) => {
    const n = f(v);
    try {
      localStorage.setItem(OPEN_KEY, n ? "1" : "0");
    } catch {
      // not remembered; fine
    }
    return n;
  });
  const [busy, setBusy] = useState<number | "run" | "bulk" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const load = () => fetchWatchSuggestions().then((r) => setXs(r.suggestions)).catch(() => setXs([]));
  useEffect(() => { load(); }, []);
  if (xs == null) return null;

  const groups = groupByType(xs);
  const selected = SUGGESTION_TYPES.flatMap((t) => selectedOfType(xs, sel, t));

  const decide = async (x: WatchSuggestion, action: "accept" | "dismiss") => {
    setBusy(x.id);
    setMsg(null);
    try {
      await decideWatchSuggestion(x.id, action);
      if (action === "accept") onAccepted();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setXs((cur) => (cur ?? []).filter((y) => y.id !== x.id));
      setSel((s) => { const n = new Set(s); n.delete(x.id); return n; });
      setBusy(null);
    }
  };
  const approve = async (ids: number[]) => {
    if (ids.length === 0) return;
    setBusy("bulk");
    setMsg(null);
    try {
      const r = await approveWatchSuggestions(ids);
      setMsg(approveMessage(r));
      setSel(new Set());
      await load();
      if (r.applied > 0) onAccepted();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const approveAll = (type: SuggestionType) => {
    const ids = groups[type].map((x) => x.id);
    if (ids.length === 0 || !window.confirm(confirmAllText(type, ids.length))) return;
    approve(ids);
  };
  const run = async () => {
    setBusy("run");
    setMsg(null);
    try {
      setMsg(runMessage(await runWatchSuggestions()));
      setSel(new Set());
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const btn = "px-2 py-0.5 rounded border border-gray-700 text-xs text-gray-300 hover:text-white disabled:opacity-50";

  return (
    <section className="rounded-lg border border-indigo-900/60 bg-gray-900 p-3 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setOpen((v) => !v)} className="text-sm font-semibold text-indigo-200">
          {open ? "▾" : "▸"} Suggestions <span className="font-normal text-gray-500">{xs.length} to review</span>
        </button>
        <span className="text-xs text-gray-500">
          Proposed every Monday: cards to add, tier moves and removals. Nothing changes until you approve.
        </span>
        <span className="flex-1" />
        {msg && <span className="text-xs text-gray-400">{msg}</span>}
        {open && selected.length > 0 && (
          <button onClick={() => approve(selected)} disabled={busy != null}
            className="px-2 py-0.5 rounded bg-indigo-600 text-xs text-white hover:bg-indigo-500 disabled:opacity-50">
            {busy === "bulk" ? "Approving…" : `Approve selected (${selected.length})`}
          </button>
        )}
        <button onClick={run} disabled={busy === "run"} className={btn}>
          {busy === "run" ? "Running… (a minute or two)" : "Run now"}
        </button>
      </div>
      {open && (xs.length === 0 ? <p className="mt-2 text-xs text-gray-500">Nothing to review.</p> : (
        <div className="mt-2 space-y-3">
          {SUGGESTION_TYPES.filter((t) => groups[t].length > 0).map((t) => (
            <div key={t}>
              <div className="flex flex-wrap items-center gap-2 border-b border-gray-800 pb-1">
                <h3 className="text-xs font-semibold text-gray-200">{TYPE_LABEL[t]} <span className="font-normal text-gray-500">{groups[t].length}</span></h3>
                <span className="text-xs text-gray-500">{TYPE_HELP[t]}</span>
                <span className="flex-1" />
                <button onClick={() => approveAll(t)} disabled={busy != null} className={btn}>
                  Approve all ({groups[t].length})
                </button>
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-gray-800">
                  {groups[t].map((x) => {
                    const conf = confidenceOf(x);
                    const change = tierChange(x);
                    return (
                      <tr key={x.id} className="align-top">
                        <td className="py-1.5 pr-2 w-5">
                          <input type="checkbox" checked={sel.has(x.id)} onChange={() => setSel((s) => toggleSelected(s, x.id))}
                            aria-label={`Select ${x.name}`} />
                        </td>
                        <td className="py-1.5 pr-2 w-9">{x.image_url && <img src={cardThumb(x.image_url)} alt="" loading="lazy" className="w-8 h-11 object-cover rounded-sm" />}</td>
                        <td className="py-1.5 pr-3 whitespace-nowrap">
                          <Link to={`/cards/${encodeURIComponent(x.display_key)}`} className="text-gray-100 hover:text-indigo-300">{x.name}</Link>
                          <div className="text-gray-500 font-mono">{x.set_code.replace(/^jp-/, "JP ").replace(/^cn-/, "CN ").toUpperCase()}</div>
                        </td>
                        <td className="py-1.5 pr-3 whitespace-nowrap">
                          <span className={`px-1.5 rounded ${RULE[x.rule]?.cls ?? ""}`}>{RULE[x.rule]?.label ?? x.rule}</span>
                          {change && <div className="mt-0.5 text-gray-300 font-semibold">{change}</div>}
                        </td>
                        <td className="py-1.5 pr-3 text-gray-300">
                          {reasonOf(x)}
                          {conf && (
                            <div className="mt-0.5">
                              <span className={`px-1.5 rounded ${CONFIDENCE_BADGE[conf].cls}`}>{CONFIDENCE_BADGE[conf].label} confidence</span>
                              {x.confidence_note && <span className="ml-1.5 text-gray-500">{x.confidence_note}</span>}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 whitespace-nowrap text-right">
                          <button disabled={busy === x.id || busy === "bulk"} onClick={() => decide(x, "accept")}
                            title={t === "add" ? `Watch it with: ${x.targets.map((tg) => `${tg.target} ${tg.rule_kind}${tg.rule_value ? ` ${Math.round(tg.rule_value * 100)}%` : ""}${tg.channels !== "any" ? ` (${tg.channels})` : ""}`).join(", ")}` : undefined}
                            className="px-2 py-0.5 rounded bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50">Approve</button>
                          <button disabled={busy === x.id || busy === "bulk"} onClick={() => decide(x, "dismiss")} title="Hide for 60 days"
                            className="ml-1 px-2 py-0.5 rounded border border-gray-700 text-gray-400 hover:text-gray-200 disabled:opacity-50">Dismiss</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
