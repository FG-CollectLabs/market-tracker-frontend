// "Refresh all (N)" (collectibles-hq#76): re-read the shown copies' saved
// pre-grades in chunks, so rows fill in as each chunk lands, with progress,
// Cancel, a summary and Retry failed. Plain logic, no React: RefreshAllOdds
// renders it. The server reads six at a time, so a chunk is one round.

export const BULK_CHUNK = 6;
// Above this many copies the button asks first.
export const CONFIRM_ABOVE = 100;

export type BulkOutcome = "updated" | "unchanged" | "failed" | "not_sent";

export interface BulkAnswer {
  results: { id: number; outcome: BulkOutcome | string; error?: string }[];
  rows: unknown[];
  remaining_ids?: number[];
}

export interface BulkProgress { done: number; total: number; failed: number }

export interface BulkSummary {
  updated: number;
  unchanged: number;
  failed: number;
  failedIds: number[];
  errors: Record<number, string>;
  cancelled: boolean;
}

export const needsConfirm = (n: number) => n > CONFIRM_ABOVE;

export function progressText(done: number, total: number, failed: number): string {
  return `Refreshing ${done} of ${total}${failed ? ` · ${failed} failed` : ""}`;
}

export function summaryText(s: BulkSummary): string {
  const n = s.updated + s.unchanged + s.failed;
  const parts = [`${s.updated} updated`, `${s.unchanged} unchanged`];
  if (s.failed) parts.push(`${s.failed} failed`);
  return `${s.cancelled ? "Stopped after" : "Refreshed"} ${n}: ${parts.join(" · ")}`;
}

// One run at a time on the page: a second press (or a double click) while one
// is going does nothing.
let running = false;
export const bulkRunning = () => running;

// runBulk sends ids in chunks of BULK_CHUNK, one request at a time, and hands
// each answer to onChunk as it lands. Ids the server didn't read
// (remaining_ids) go back in the queue; a chunk whose request throws fails
// its ids and the next chunk still goes. Aborting the signal stops further
// chunks (the one in flight still lands). Resolves undefined when a run was
// already going.
export async function runBulk(
  ids: number[],
  send: (chunk: number[]) => Promise<BulkAnswer>,
  onChunk: (answer: BulkAnswer, p: BulkProgress) => void,
  signal?: AbortSignal,
): Promise<BulkSummary | undefined> {
  if (running) return undefined;
  running = true;
  const queue = [...new Set(ids)];
  const total = queue.length;
  const s: BulkSummary = { updated: 0, unchanged: 0, failed: 0, failedIds: [], errors: {}, cancelled: false };
  const fail = (id: number, err: string) => {
    s.failed++;
    s.failedIds.push(id);
    s.errors[id] = err;
  };
  let done = 0;
  try {
    while (queue.length > 0) {
      if (signal?.aborted) { s.cancelled = true; break; }
      const chunk = queue.splice(0, BULK_CHUNK);
      let ans: BulkAnswer;
      try {
        ans = await send(chunk);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        for (const id of chunk) fail(id, msg);
        done += chunk.length;
        onChunk({ results: chunk.map((id) => ({ id, outcome: "failed", error: msg })), rows: [] }, { done, total, failed: s.failed });
        continue;
      }
      const back = new Set(ans.remaining_ids ?? []);
      const seen = new Set<number>();
      for (const r of ans.results ?? []) {
        if (back.has(r.id) || seen.has(r.id)) continue;
        seen.add(r.id);
        if (r.outcome === "updated") s.updated++;
        else if (r.outcome === "unchanged") s.unchanged++;
        else fail(r.id, r.error ?? r.outcome);
      }
      // anything the answer didn't mention and didn't hand back: failed
      for (const id of chunk) if (!seen.has(id) && !back.has(id)) fail(id, "no answer for this copy");
      if (back.size) queue.unshift(...chunk.filter((id) => back.has(id)));
      done += chunk.length - chunk.filter((id) => back.has(id)).length;
      onChunk(ans, { done, total, failed: s.failed });
    }
    if (signal?.aborted && queue.length > 0) s.cancelled = true;
    return s;
  } finally {
    running = false;
  }
}
