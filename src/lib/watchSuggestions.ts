import type { ApproveResult, SuggestionConfidence, SuggestionType, SuggestRunReport, WatchSuggestion } from "./api";

// Watchlist suggestions panel logic (collectibles-hq#54): Add, Move and
// Remove suggestions, each with a reason and a confidence. Rows from an older
// backend have no type or confidence: they are Adds with no badge.

export const SUGGESTION_TYPES: SuggestionType[] = ["add", "move", "remove"];

export const TYPE_LABEL: Record<SuggestionType, string> = { add: "Add", move: "Move", remove: "Remove" };

export function suggestionType(x: WatchSuggestion): SuggestionType {
  if (x.type === "add" || x.type === "move" || x.type === "remove") return x.type;
  if (x.rule === "tier_move") return "move";
  if (x.rule === "tier_remove") return "remove";
  return "add";
}

// groupByType: add, move, remove, each in the server's order.
export function groupByType(xs: WatchSuggestion[]): Record<SuggestionType, WatchSuggestion[]> {
  const out: Record<SuggestionType, WatchSuggestion[]> = { add: [], move: [], remove: [] };
  for (const x of xs) out[suggestionType(x)].push(x);
  return out;
}

export function reasonOf(x: WatchSuggestion): string {
  return x.reason || x.summary;
}

export function confidenceOf(x: WatchSuggestion): SuggestionConfidence | null {
  return x.confidence ?? null;
}

export const CONFIDENCE_BADGE: Record<SuggestionConfidence, { label: string; cls: string }> = {
  high: { label: "High", cls: "bg-green-900/60 text-green-200" },
  medium: { label: "Medium", cls: "bg-amber-900/60 text-amber-200" },
  low: { label: "Low", cls: "bg-gray-800 text-gray-300" },
};

// runMessage: what "Run now" did.
export function runMessage(r: SuggestRunReport): string {
  const parts: string[] = [];
  if (r.by_type) {
    const per = SUGGESTION_TYPES.map((t) => `${r.by_type?.[t]?.added ?? 0} ${t}`).join(", ");
    parts.push(`${r.added} new (${per})`);
  } else {
    parts.push(`${r.added} new`);
  }
  parts.push(`${r.updated} refreshed`);
  if (r.withdrawn) parts.push(`${r.withdrawn} withdrawn`);
  if (r.skipped_recently_dismissed) parts.push(`${r.skipped_recently_dismissed} recently dismissed skipped`);
  let msg = parts.join(", ");
  if (r.tier_runs != null && r.tier_runs < 2) {
    msg += `. Move and Remove start after 2 runs (${r.tier_runs} so far)`;
  }
  return msg;
}

// approveMessage: "Applied 3, skipped 1 (tier set by you)".
export function approveMessage(r: ApproveResult): string {
  const reasons = [...new Set(r.results.filter((x) => x.status !== "applied" && x.reason).map((x) => x.reason as string))];
  return `Applied ${r.applied}, skipped ${r.skipped}${reasons.length ? ` (${reasons.join("; ")})` : ""}`;
}

export function confirmAllText(type: SuggestionType, n: number): string {
  const what = { add: `adds ${n} cards to the watchlist`, move: `changes ${n} tiers`, remove: `takes ${n} cards and their targets off the watchlist` }[type];
  return `Approve all ${n} ${TYPE_LABEL[type]} suggestions? This ${what}.`;
}

export function toggleSelected(sel: Set<number>, id: number): Set<number> {
  const out = new Set(sel);
  if (out.has(id)) out.delete(id);
  else out.add(id);
  return out;
}

// selectedOfType: the ticked ids among one type's rows, in row order.
export function selectedOfType(xs: WatchSuggestion[], sel: Set<number>, type: SuggestionType): number[] {
  return xs.filter((x) => sel.has(x.id) && suggestionType(x) === type).map((x) => x.id);
}

// tierChange: the short tier note on a row ("B → A", "as A", "tier C").
export function tierChange(x: WatchSuggestion): string {
  switch (suggestionType(x)) {
    case "move":
      return `${x.current_tier || "none"} → ${x.suggested_tier ?? "?"}`;
    case "remove":
      return x.current_tier ? `tier ${x.current_tier}` : "";
    default:
      return x.suggested_tier ? `as ${x.suggested_tier}` : "";
  }
}
