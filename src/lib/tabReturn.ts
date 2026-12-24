// Coming back to the tracker tab (collectibles-hq#76, R16): ask the server
// which visible copies have a newer pre-grade than the page holds, at most
// once a minute, and refresh only those rows.

export const TAB_CHECK_MIN_MS = 60_000;

export const shouldCheck = (lastAt: number, now: number) => !lastAt || now - lastAt >= TAB_CHECK_MIN_MS;

export interface OddsRef { id: number; read_at?: string }

// The rows on screen as {id, read_at}, once each; rows with no odds are skipped.
export function visibleRefs(rows: { grade_odds?: { id: number; read_at?: string } | null }[]): OddsRef[] {
  const out = new Map<number, OddsRef>();
  for (const r of rows) {
    const o = r.grade_odds;
    if (!o || o.id == null || out.has(o.id)) continue;
    out.set(o.id, o.read_at ? { id: o.id, read_at: o.read_at } : { id: o.id });
  }
  return [...out.values()];
}
