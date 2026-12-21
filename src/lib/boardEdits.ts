// Phil's own saved changes, kept until the board copies catch up.
//
// The server serves its saved copy of a board at once, even while it is
// rebuilding after a change (market-tracker-backend respcache.go). So a reload
// right after a pass, a tier or a removal can return a copy built before it.
// Each write helper in api.ts records its change here after the server has
// confirmed it; every board fetch applies the changes saved after its copy
// was built (X-Cache-Built-At). Older ones are already in the copy and are
// dropped. Applying a change twice does nothing, so a copy that already has
// it is unharmed. Nothing outlives EDIT_TTL_MS.

import type { WatchTarget } from "./api";

export type WatchTier = "S" | "A" | "B" | "C" | "D";

export type BoardEdit = { at: number } & (
  | { kind: "tier"; key: string; tier: WatchTier | null }
  | { kind: "remove"; key: string }
  | { kind: "star"; key: string; on: boolean }
  | { kind: "hunt"; key: string; on: boolean }
  | { kind: "targets"; key: string; targets: WatchTarget[] }
  // A hit review: set (pass, note, interested, shortlist with its fields) or cleared (null).
  | { kind: "review"; source: string; listing_id: string; review: Record<string, unknown> | null }
  // A bid result step: the fields it sets (undefined clears one).
  | { kind: "bid"; source: string; listing_id: string; fields: Record<string, unknown> }
);

// Distributive Omit, so each union member keeps its own fields.
export type NewBoardEdit = BoardEdit extends infer E ? (E extends BoardEdit ? Omit<E, "at"> : never) : never;

export const EDIT_TTL_MS = 2 * 60 * 60 * 1000;
// Client and server clocks differ a little: an edit is dropped only once a
// copy was built this long after it.
export const CLOCK_SLACK_MS = 5_000;

const STORE_KEY = "board.edits";

function load(): BoardEdit[] {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(STORE_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function save(list: BoardEdit[]) {
  try {
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    // private window or full: this page only
  }
}

let memory: BoardEdit[] | null = null;
const all = () => (memory ??= load());

// recordEdit: call after the server confirmed the change (never on failure).
export function recordEdit(e: NewBoardEdit, now = Date.now()) {
  const list = all().filter((x) => now - x.at < EDIT_TTL_MS);
  list.push({ ...e, at: now } as BoardEdit);
  memory = list;
  save(list);
}

// Changes a copy built at builtAt doesn't have yet (no builtAt: an
// uncached answer, which has them all).
export function liveEdits(builtAt: number | null, now = Date.now(), list: BoardEdit[] = all()): BoardEdit[] {
  return list.filter((e) => now - e.at < EDIT_TTL_MS && builtAt != null && builtAt < e.at + CLOCK_SLACK_MS);
}

// For tests.
export function resetEdits(list: BoardEdit[] = []) {
  memory = list;
  save(list);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

// Every object anywhere in data (arrays and nested objects), for listing rows.
function walk(v: unknown, fn: (o: Obj) => void) {
  if (Array.isArray(v)) v.forEach((x) => walk(x, fn));
  else if (isObj(v)) {
    fn(v);
    for (const k of Object.keys(v)) walk(v[k], fn);
  }
}

const sameListing = (o: Obj, source: string, id: string) =>
  o.listing_id === id && (o.source == null || o.source === source);

function applyTargets(it: Obj, targets: WatchTarget[]) {
  const old = new Map(((it.targets_detail as WatchTarget[] | undefined) ?? []).map((t) => [t.target, t]));
  it.targets = targets.map((t) => t.target);
  it.targets_detail = targets.map((t) => {
    const o = old.get(t.target);
    // The same rule keeps its worked-out price and hits until the rebuild.
    return o && o.rule_kind === t.rule_kind && o.rule_value === t.rule_value ? { ...o, ...t } : { ...t, hits: [] };
  });
}

// applyBoardEdits returns data (a copy) with the edits applied, for the
// board at path (with its query string).
export function applyBoardEdits<T>(path: string, data: T, edits: BoardEdit[]): T {
  if (edits.length === 0 || data == null) return data;
  const out = structuredClone(data) as unknown;
  const p = path.split("?")[0];
  const watchlist = p === "/v1/admin/watchlist";
  const hunting = p === "/v1/admin/watchlist/hunting";
  const q = new URLSearchParams(path.split("?")[1] ?? "");
  // A star adds a bare row to the key lists only (the Cards view needs the
  // full row, which comes with the rebuild), and only to its own game's.
  const keysOnly = q.get("keys_only") === "1";
  const game = q.get("game") === "riftbound" ? "riftbound" : "pokemon";

  for (const e of edits) {
    switch (e.kind) {
      case "review":
        walk(out, (o) => {
          if (!sameListing(o, e.source, e.listing_id)) return;
          if (e.review) o.review = { ...(isObj(o.review) ? o.review : {}), ...e.review };
          else delete o.review;
        });
        break;
      case "bid":
        walk(out, (o) => {
          if (!sameListing(o, e.source, e.listing_id) || !("stage" in o || "reviewed_at" in o)) return;
          for (const [k, v] of Object.entries(e.fields)) {
            if (v === undefined) delete o[k];
            else o[k] = v;
          }
        });
        break;
    }
  }

  if (watchlist && isObj(out) && Array.isArray(out.items)) {
    let items = out.items as Obj[];
    for (const e of edits) {
      if (e.kind === "remove" || (e.kind === "star" && !e.on)) items = items.filter((it) => it.display_key !== e.key);
      else if (e.kind === "star" && e.on && keysOnly && e.key.startsWith(`${game}-`) && !items.some((it) => it.display_key === e.key)) items = [...items, { display_key: e.key, intent: "watch" }];
      else if (e.kind === "tier" || e.kind === "hunt" || e.kind === "targets") {
        for (const it of items) {
          if (it.display_key !== e.key) continue;
          if (e.kind === "tier") it.tier = e.tier;
          else if (e.kind === "hunt") it.hunting = e.on;
          else applyTargets(it, e.targets);
        }
      }
    }
    out.items = items;
    if (typeof out.count === "number") out.count = items.length;
  }

  if (hunting) {
    const gone = new Set<string>();
    for (const e of edits) {
      if (e.kind === "remove" || (e.kind === "hunt" && !e.on)) gone.add(e.key);
      else if (e.kind === "hunt" && e.on) gone.delete(e.key);
    }
    if (gone.size > 0) {
      const prune = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.filter((x) => !(isObj(x) && typeof x.display_key === "string" && gone.has(x.display_key))).map(prune);
        if (isObj(v)) for (const k of Object.keys(v)) v[k] = prune(v[k]);
        return v;
      };
      prune(out);
    }
  }
  return out as T;
}

// The fields a bid result step sets on a Bids & results row.
export function bidFields(step: string, b: Record<string, unknown>): Record<string, unknown> {
  switch (step) {
    case "result": return { result: b.result, result_cents: b.cents };
    case "in_hand": return { in_hand: b.in_hand, in_hand_note: b.note };
    case "graded": return { graded_grader: b.grader, graded_grade: b.grade, graded_fee_cents: b.fee_cents };
    case "sold": return { sold_cents: b.sold_cents, sold_fees_cents: b.sold_fees_cents, sold_channel: b.sold_channel };
    case "clear_result": return { result: undefined, result_cents: undefined };
    case "clear_in_hand": return { in_hand: undefined, in_hand_note: undefined };
    case "clear_graded": return { graded_grader: undefined, graded_grade: undefined, graded_fee_cents: undefined };
    case "clear_sold": return { sold_cents: undefined, sold_fees_cents: undefined, sold_channel: undefined };
  }
  return {};
}
