import { useEffect, useRef } from "react";
import { bulkRefreshOdds, checkNewerOdds } from "./api";
import { runBulk } from "./bulkRefresh";
import { shouldCheck, visibleRefs } from "./tabReturn";

// When Phil comes back to the tab, ask which visible copies have a newer
// pre-grade than the page holds (at most once a minute) and refresh only
// those rows, through the same row path as ↻ (collectibles-hq#76, R16). No AI
// work, no board reload. Quiet on failure (an older backend has no /newer).
export function useTabReturnRefresh(
  rows: { grade_odds?: { id: number; read_at?: string } | null }[],
  board: string,
  onRows: (rows: unknown[]) => void,
  onUpdating?: (ids: number[], on: boolean) => void,
) {
  const latest = useRef({ rows, board, onRows, onUpdating });
  latest.current = { rows, board, onRows, onUpdating };
  const last = useRef(Date.now()); // the page was just loaded: nothing to check yet
  useEffect(() => {
    const on = async () => {
      if (document.visibilityState !== "visible" || !shouldCheck(last.current, Date.now())) return;
      last.current = Date.now();
      const { rows, board, onRows, onUpdating } = latest.current;
      const refs = visibleRefs(rows);
      if (!refs.length) return;
      try {
        const { newer } = await checkNewerOdds(refs.slice(0, 500));
        if (!newer?.length) return;
        onUpdating?.(newer, true);
        await runBulk(newer, (ids) => bulkRefreshOdds(ids, board).then((a) => ({ results: a.results ?? [], rows: a.rows ?? [], remaining_ids: a.remaining_ids })),
          (ans) => { if (ans.rows.length) onRows(ans.rows); });
        onUpdating?.(newer, false);
      } catch {
        /* quiet: the next return tries again */
      }
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
}
