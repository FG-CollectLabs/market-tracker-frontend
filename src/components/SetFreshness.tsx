import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { fetchRechecks, recheckSetSource, type BrowseSet, type RecheckStatus } from "../lib/api";
import { useSession } from "../lib/auth";
import { ago, shortDate } from "../lib/freshness";
import { FRESH_LABELS, FRESH_SOURCES, filterRows, outOfDateCount, setFreshnessRows, type FreshCell, type FreshSource } from "../lib/setFreshness";
import PopPaste from "./PopPaste";
import type { BlockSource } from "../lib/api";
import { staleBlockNote } from "../lib/sourceBlocks";
import { useSourceBlocks } from "../lib/useSourceBlocks";

// Sets › Data freshness: every tracked set in the language with the age of
// its newest PriceCharting, Fanatics, PSA and CGC gem rate data, out-of-date
// sets first. Signed in, each source can be rechecked from here (and gem
// rates pasted). eBay isn't here: it comes from a weekly paid run.

// The price source a freshness column depends on, when it can be blocked.
const BLOCK_SOURCE: Partial<Record<FreshSource, BlockSource>> = { pricecharting: "pricecharting", fanatics: "fanatics_sales" };

type Rechecks = Record<string, Partial<Record<string, RecheckStatus>>>;
const open = (rc?: RecheckStatus) => !!rc && (rc.status === "queued" || rc.status === "running");

export default function SetFreshness({ sets, lang }: { sets: BrowseSet[]; lang: string }) {
  const session = useSession();
  const [onlyOut, setOnlyOut] = useState(false);
  const [src, setSrc] = useState<FreshSource | "">("");
  const [rechecks, setRechecks] = useState<Rechecks>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const blocks = useSourceBlocks();

  const rows = useMemo(() => setFreshnessRows(sets, lang), [sets, lang]);
  const shown = useMemo(() => filterRows(rows, onlyOut, src), [rows, onlyOut, src]);
  // The newest gem-rate week per set (the week the pop rows are for, not when they were pulled).
  const weeks = useMemo(() => new Map(sets.map((x) => [x.code, { psa_pop: x.psa_gem_rate_week, cgc_pop: x.cgc_gem_rate_week }])), [sets]);

  const loadRechecks = useCallback(() => {
    if (!session) return;
    fetchRechecks().then((r) => setRechecks(r.rechecks ?? {})).catch(() => undefined);
  }, [session]);
  useEffect(() => loadRechecks(), [loadRechecks]);
  // Follow queued and running rechecks.
  const anyOpen = Object.values(rechecks).some((m) => Object.values(m).some(open));
  useEffect(() => {
    if (!anyOpen) return;
    const t = setInterval(loadRechecks, 20_000);
    return () => clearInterval(t);
  }, [anyOpen, loadRechecks]);

  const recheck = async (code: string, s: FreshSource) => {
    const k = `${code}|${s}`;
    setBusy(k);
    setErr((e) => ({ ...e, [k]: "" }));
    try {
      const r = await recheckSetSource(code, s);
      setRechecks((m) => ({ ...m, [code]: { ...(m[code] ?? {}), [s]: r.recheck } }));
    } catch (e) {
      setErr((x) => ({ ...x, [k]: (e as Error).message }));
    } finally {
      setBusy(null);
    }
  };

  const cell = (code: string, name: string, s: FreshSource, c: FreshCell) => {
    const k = `${code}|${s}`;
    const rc = rechecks[code]?.[s];
    return (
      <td key={s} className={`px-2 py-1.5 align-top ${c.state === "fresh" ? "" : "bg-red-950/20"}`}
        title={`${FRESH_LABELS[s]}: ${c.at ? `${shortDate(c.at)} (${ago(c.at)})` : "never pulled"} · stale after ${c.limit} days`}>
        <div className={c.state === "fresh" ? "text-gray-200" : c.state === "stale" ? "text-red-300" : "text-red-400 font-medium"}>
          {c.state === "never" ? "never" : ago(c.at)}
          {c.state === "stale" && <span className="ml-1 text-[10px] uppercase text-red-400">stale</span>}
        </div>
        {c.state === "stale" && BLOCK_SOURCE[s] && (() => {
          const note = staleBlockNote(blocks, BLOCK_SOURCE[s]!, c.at);
          return note ? <div className="text-[10px] text-amber-300/90 max-w-[14rem]">⛔ {note}</div> : null;
        })()}
        {(s === "psa_pop" || s === "cgc_pop") && weeks.get(code)?.[s] && (
          <div className="text-[10px] text-gray-500">week of {weeks.get(code)![s]}</div>
        )}
        {rc && (
          <div className={`text-[10px] ${rc.status === "failed" ? "text-red-400" : open(rc) ? "text-indigo-300" : rc.status === "done" ? "text-green-400/90" : "text-gray-500"}`} title={rc.error ?? undefined}>
            {rc.status === "queued" ? "recheck queued…" : rc.status === "running" ? "rechecking now…" : rc.status === "done" ? `rechecked ${ago(rc.finished_at)}` : `recheck ${rc.status}`}
          </div>
        )}
        {session && (
          <div className="flex flex-wrap gap-1 mt-0.5 text-[10px]">
            <button onClick={() => recheck(code, s)} disabled={open(rc) || busy === k}
              className="px-1 rounded border border-gray-700 text-gray-300 hover:text-white hover:border-indigo-500 disabled:opacity-40">
              {busy === k ? "…" : "↻ Recheck"}
            </button>
            {(s === "psa_pop" || s === "cgc_pop") && (
              <PopPaste game="pokemon" code={code} setName={name} grader={s === "psa_pop" ? "psa" : "cgc"} label="⎘ Paste" />
            )}
          </div>
        )}
        {err[k] && <div className="text-[10px] text-red-400">{err[k]}</div>}
      </td>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className={outOfDateCount(rows) > 0 ? "text-amber-300" : "text-green-300"}>
          {outOfDateCount(rows)} of {rows.length} sets out of date
        </span>
        <label className="flex items-center gap-1.5 text-gray-300">
          <input type="checkbox" className="accent-indigo-500" checked={onlyOut} onChange={(e) => setOnlyOut(e.target.checked)} /> Only out of date
        </label>
        <select value={src} onChange={(e) => setSrc(e.target.value as FreshSource | "")} className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-gray-200">
          <option value="">Every source</option>
          {FRESH_SOURCES.map((s) => <option key={s} value={s}>Stale or missing: {FRESH_LABELS[s]}</option>)}
        </select>
        <span className="text-xs text-gray-500">
          Stale after 8 days for PriceCharting and Fanatics; gem rates after 8 days in a set's first 3 months, 30 to a year, 90 after.
          Judged by each set's newest data. eBay comes from a weekly run and isn't listed.
        </span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-gray-800">
        <table className="w-full text-xs">
          <thead className="bg-gray-900/60 text-gray-400">
            <tr>
              <th className="text-left px-3 py-2 font-medium">Set</th>
              {FRESH_SOURCES.map((s) => <th key={s} className="text-left px-2 py-2 font-medium">{FRESH_LABELS[s]}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800/70">
            {shown.map((r) => (
              <tr key={r.code}>
                <td className="px-3 py-1.5 align-top">
                  <Link to={`/browse/${r.code}`} className="text-gray-100 hover:text-indigo-300">{r.name}</Link>
                  <div className="text-[10px] text-gray-500">
                    <span className="font-mono">{r.code.toUpperCase()}</span>{r.release_date && <> · {r.release_date}</>}
                    {r.outOfDate > 0 && <span className="ml-1 text-amber-400">· {r.outOfDate} out of date</span>}
                  </div>
                </td>
                {FRESH_SOURCES.map((s) => cell(r.code, r.name, s, r.cells[s]))}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="text-sm text-gray-500 p-4">{rows.length === 0 ? "No tracked sets in this language." : "Every set is up to date."}</p>}
      </div>
    </div>
  );
}
