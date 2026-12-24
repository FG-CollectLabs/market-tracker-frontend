import { useRef, useState } from "react";
import { bulkRefreshOdds } from "../lib/api";
import { BULK_CHUNK, needsConfirm, progressText, runBulk, summaryText, type BulkAnswer, type BulkSummary } from "../lib/bulkRefresh";

// "Refresh all (N)": re-read every listed copy's saved pre-grade from the
// pre-grader (collectibles-hq#76). Sent in chunks of six; each chunk's rows
// replace the ones on screen as it lands (odds, EV and max bid together),
// with progress, Cancel, a summary and Retry failed. The board isn't
// reloaded. Nothing is sent to the AI and nothing is re-measured.
//
// scope: "shown" (every copy listed) or "matching" (every copy matching the
// filters, including ones below "show more"; onScreen of them shown).
export default function RefreshAllOdds({ ids, board, onRows, onUpdating, onFailed, onReload, scope, onScreen, disabled }: {
  ids: number[];
  board?: string;
  onRows: (rows: unknown[]) => void;
  onUpdating?: (ids: number[], on: boolean) => void;
  onFailed?: (errors: Record<number, string>) => void;
  onReload?: () => void; // an older backend sends no rows: reload instead
  scope: "shown" | "matching";
  onScreen?: number;
  disabled?: boolean;
}) {
  const [run, setRun] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [sum, setSum] = useState<BulkSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const active = useRef(false);

  const start = async (list: number[]) => {
    if (active.current || list.length === 0) return; // a double click while running does nothing
    if (needsConfirm(list.length) && !window.confirm(`Refresh ${list.length} copies' pre-grades? About ${Math.ceil(list.length / BULK_CHUNK) * 2} s.`)) return;
    active.current = true;
    const c = new AbortController();
    ctl.current = c;
    setSum(null); setErr(null);
    setRun({ done: 0, total: list.length, failed: 0 });
    let reload = false;
    const send = async (chunk: number[]): Promise<BulkAnswer> => {
      onUpdating?.(chunk, true);
      try {
        const a = await bulkRefreshOdds(chunk, board);
        if (!a.results) { // the backend before this change: counts only
          reload = true;
          return { results: chunk.map((id) => ({ id, outcome: a.failed ? "unchanged" : "updated" })), rows: [] };
        }
        return { results: a.results, rows: a.rows ?? [], remaining_ids: a.remaining_ids };
      } finally {
        onUpdating?.(chunk, false);
      }
    };
    try {
      const s = await runBulk(list, send, (ans, p) => {
        if (ans.rows.length) onRows(ans.rows);
        setRun(p);
      }, c.signal);
      if (s) {
        setSum(s);
        if (s.failed) onFailed?.(s.errors);
      }
      if (reload) onReload?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      active.current = false;
      ctl.current = null;
      setRun(null);
    }
  };

  const btn = "px-2 py-1 rounded border text-xs disabled:opacity-40 disabled:cursor-default";
  const label = scope === "shown" ? `Refresh all (${ids.length} shown)` : `Refresh all (${ids.length} matching)`;
  const title = scope === "shown"
    ? "Re-read every shown copy's saved pre-grade (and AI status) from the pre-grader: rows update in place as they come back"
    : `Re-read the saved pre-grade of the ${ids.length} copies matching the filters${onScreen != null ? `, ${Math.min(onScreen, ids.length)} of them on screen` : ""}: rows update in place as they come back`;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button disabled={disabled || run != null || ids.length === 0} onClick={() => start(ids)} className={`${btn} border-gray-700 text-gray-200 hover:bg-gray-800`} title={title}>
        {run ? "Refreshing…" : label}
      </button>
      {run && (
        <span className="text-gray-300 tabular-nums">
          {progressText(run.done, run.total, run.failed)}
          <button onClick={() => ctl.current?.abort()} className="ml-2 text-indigo-300 hover:text-indigo-200">Cancel</button>
        </span>
      )}
      {!run && sum && (
        <span className={sum.failed ? "text-amber-300" : "text-green-300"} title={sum.failed ? Object.values(sum.errors).slice(0, 3).join("\n") : undefined}>
          {summaryText(sum)}
          {sum.failed > 0 && (
            <button onClick={() => start(sum.failedIds)} className="ml-2 text-indigo-300 hover:text-indigo-200">Retry failed ({sum.failed})</button>
          )}
          <button onClick={() => setSum(null)} className="ml-2 text-gray-500 hover:text-gray-300">dismiss</button>
        </span>
      )}
      {err && <span className="text-amber-300">Refresh failed: {err}</span>}
    </span>
  );
}
