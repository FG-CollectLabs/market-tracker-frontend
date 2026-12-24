// Board rows refreshed in place (collectibles-hq#76): a refreshed row comes
// back whole from the server (odds, EV and max bid from one calculation)
// and replaces the row on screen by its key. Never adds a row, keeps the
// order, doesn't change the list it is given.

export function mergeRows<T>(list: T[], rows: T[], keyOf: (r: T) => string): T[] {
  if (!rows.length) return list;
  const by = new Map<string, T>();
  for (const r of rows) by.set(keyOf(r), r);
  let changed = false;
  const out = list.map((r) => {
    const n = by.get(keyOf(r));
    if (n === undefined) return r;
    changed = true;
    return n;
  });
  return changed ? out : list;
}

// A row's refresh: updating while its call runs, error (old values kept,
// marked old) when it failed. No entry: current.
export type RowState = { state: "updating" } | { state: "error"; error: string };
export type RowStates = Record<string, RowState>;

export function setRowState(m: RowStates, keys: string[], s: RowState | null): RowStates {
  const out = { ...m };
  for (const k of keys) {
    if (s) out[k] = s;
    else delete out[k];
  }
  return out;
}
