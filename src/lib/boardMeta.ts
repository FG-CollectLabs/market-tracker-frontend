// How old each board's copy is, as the server said (X-Cache-Built-At) and
// whether it was rebuilding (X-Cache-Updating), by board path. BoardAge
// shows it on the page.

import { useEffect, useState } from "react";

export interface BoardMeta {
  builtAt: number | null; // ms; null: the server didn't say (not cached)
  updating: boolean;
  fetchedAt: number;
}

const metas = new Map<string, BoardMeta>();
const subs = new Set<() => void>();

export function setBoardMeta(path: string, m: BoardMeta) {
  metas.set(path.split("?")[0], m);
  subs.forEach((f) => f());
}

export function getBoardMeta(path: string): BoardMeta | undefined {
  return metas.get(path.split("?")[0]);
}

// useBoardMeta: the latest meta for a board path, re-rendering when it changes.
export function useBoardMeta(path: string): BoardMeta | undefined {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);
  return getBoardMeta(path);
}

// "just now", "6 min old", "2 h 5 min old", "3 days old".
export function boardAgeText(builtAt: number, now = Date.now()): string {
  const min = Math.max(0, Math.floor((now - builtAt) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min old`;
  const h = Math.floor(min / 60);
  if (h < 48) return min % 60 ? `${h} h ${min % 60} min old` : `${h} h old`;
  return `${Math.floor(h / 24)} days old`;
}

// parseBuiltAt reads X-Cache-Built-At (null when missing or bad).
export function parseBuiltAt(v: string | null | undefined): number | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}
