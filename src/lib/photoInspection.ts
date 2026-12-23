import type { HitReview, PIFeedback, PIInspection, PIItem, PIJob, PIListingStatus, PIPrep, PISettings, PITile, PIVerdict } from "./api";

// Photo inspection (collectibles-hq#49): the pure parts of the board's button,
// dialog, progress, Photo check column and report, kept out of the components
// so they can be tested. Results are shown beside the odds only.

// R35: never "Clean", "OK" or "Good".
export const VERDICT_LABEL: Record<PIVerdict, string> = {
  skip: "Skip",
  look_closer: "Look closer",
  cannot_judge: "Can't judge",
  no_red_flags: "No red flags visible",
};
export const VERDICT_HINT: Record<PIVerdict, string> = {
  skip: "A visible reason not to bid (a major finding, or findings at two or more places)",
  look_closer: "Something worth a closer look before bidding",
  cannot_judge: "The photos can't settle it (resolution too low, or most back corners unreadable)",
  no_red_flags: "No red flags visible in these photos: not a grade, and some areas may be unreadable",
};
// R34: skip, look closer, cannot judge, no red flags, not inspected
const RANK: Record<PIVerdict, number> = { skip: 0, look_closer: 1, cannot_judge: 2, no_red_flags: 3 };
export const NOT_INSPECTED_RANK = 4;

export type VerdictFilter = "" | PIVerdict | "none";
export const VERDICT_FILTERS: [VerdictFilter, string][] = [
  ["", "Any"], ["skip", "Skip"], ["look_closer", "Look closer"], ["cannot_judge", "Can't judge"],
  ["no_red_flags", "No red flags visible"], ["none", "Not inspected"],
];

export const keyOf = (l: { source?: string; listing_id: string }) => `${l.source || "ebay"}:${l.listing_id}`;

export function verdictOf(s?: PIListingStatus | null): PIVerdict | undefined {
  return s?.final_verdict ?? undefined;
}
export function verdictRank(s?: PIListingStatus | null): number {
  const v = verdictOf(s);
  return v ? RANK[v] : NOT_INSPECTED_RANK;
}

// hasCurrent: a successful inspection whose photos still match (R28).
export function hasCurrent(s?: PIListingStatus | null): boolean {
  return !!(s && s.current && s.final_verdict);
}

// chipText: "Skip: back top-left corner cut flat" (R34).
export function chipText(verdict: PIVerdict, headline?: string | null): string {
  const label = VERDICT_LABEL[verdict];
  const h = (headline ?? "").trim();
  if (!h || h.toLowerCase().startsWith(label.toLowerCase())) return h || label;
  return `${label}: ${h.charAt(0).toLowerCase()}${h.slice(1)}`;
}

export function matchesVerdict(s: PIListingStatus | undefined, f: VerdictFilter): boolean {
  if (!f) return true;
  const v = verdictOf(s);
  return f === "none" ? !v : v === f;
}

// sortByVerdict: stable, worst first, not inspected last.
export function sortByVerdict<T>(rows: T[], statusOf: (r: T) => PIListingStatus | undefined): T[] {
  return rows.map((r, i) => ({ r, i, k: verdictRank(statusOf(r)) })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.r);
}

export interface ScopeRow { source?: string; listing_id: string; manual?: boolean; hasCopy?: boolean }
export interface BatchScope { listings: { source: string; listing_id: string }[]; leftOut: { manual_centering: number; current: number; no_copy: number } }

// scopeForBatch: what Inspect photos (N) sends (R28-R30): copies without a
// current inspection; those waiting on manual centering left out unless included.
export function scopeForBatch(rows: ScopeRow[], status: Record<string, PIListingStatus | undefined>, includeManual: boolean): BatchScope {
  const out: BatchScope = { listings: [], leftOut: { manual_centering: 0, current: 0, no_copy: 0 } };
  for (const r of rows) {
    const s = status[keyOf(r)];
    if (r.hasCopy === false) { out.leftOut.no_copy++; continue; }
    if (hasCurrent(s)) { out.leftOut.current++; continue; }
    if (r.manual && !includeManual) { out.leftOut.manual_centering++; continue; }
    out.listings.push({ source: r.source || "ebay", listing_id: r.listing_id });
  }
  return out;
}

// needsInspection: N on the button (R28, R29).
export function needsInspection(rows: ScopeRow[], status: Record<string, PIListingStatus | undefined>): number {
  return rows.filter((r) => r.hasCopy !== false && !hasCurrent(status[keyOf(r)])).length;
}

// buttonState: disabled with a reason when N is 0, paused, or the cap is used up (R29).
export function buttonState(n: number, settings?: PISettings | null, max = 500): { disabled: boolean; why: string } {
  if (settings?.paused) return { disabled: true, why: "Photo inspection is paused on the tracker (Settings)." };
  if (settings?.pregrader?.mode === "paused") return { disabled: true, why: "Photo inspection is paused on the pre-grader (Settings › AI jobs)." };
  if (settings && settings.left === 0) return { disabled: true, why: `AI limit reached: today's ${settings.daily_cap} copies are used up.` };
  if (n === 0) return { disabled: true, why: "Every pre-graded copy in this view already has a current inspection." };
  if (n > max) return { disabled: true, why: `At most ${max} cards at a time: filter the board down first.` };
  return { disabled: false, why: "" };
}

const fmtTokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);

// estimateText: copies, estimated tokens and what's left today (R31).
export function estimateText(prep: Pick<PIPrep, "counts" | "estimate" | "tracker">): string {
  const n = prep.counts.copies;
  const parts = [`${n} ${n === 1 ? "copy" : "copies"}`];
  const e = prep.estimate;
  if (e) {
    parts.push(`about ${fmtTokens(e.tokens)} tokens (${fmtTokens(e.tokens_per_copy)} a copy${e.is_default ? ", a default: no recent runs to go by" : ", from recent runs"})`);
  }
  const t = prep.tracker;
  if (t) {
    parts.push(`${t.left} of ${t.daily_cap} left today`);
    if (n > t.left) parts.push(`only the first ${t.left} (soonest ending) run today; the rest show "AI limit reached"`);
  }
  return parts.join(" · ");
}

export const LEFT_OUT_TEXT: Record<string, string> = {
  manual_centering: "need manual centering", current: "already inspected (current)", no_copy: "not on the pre-grader",
  no_back_photo: "no back photo", in_live_job: "already in a running job", over_limit: "over the limit",
};

// progressCounts: done, running, failed, waiting (R32), plus skipped and cancelled.
export function progressCounts(job: Pick<PIJob, "counts">): { done: number; running: number; failed: number; waiting: number; skipped: number; cancelled: number } {
  const c = job.counts ?? {};
  return { done: c.done ?? 0, running: c.running ?? 0, failed: c.failed ?? 0, waiting: c.queued ?? 0, skipped: c.skipped ?? 0, cancelled: c.cancelled ?? 0 };
}

const REASONS: Record<string, string> = {
  ai_limit: "AI limit reached", tracker_cap: "AI limit reached", cap_reached: "AI limit reached", reused: "reused: no AI call",
  no_back_photo: "no back photo", no_outline: "no outline", worker_failed: "the AI worker failed", invalid_output: "the AI's answer was malformed twice",
  service_lost: "the AI service restarted", queue_failed: "couldn't queue", result_not_stored: "the result couldn't be stored", paused: "paused",
};
// itemReason: an item's reasons in words; any limit reads "AI limit reached" (R33).
export function itemReason(it: Pick<PIItem, "reasons" | "state">): string {
  const r = (it.reasons ?? []).map((x) => REASONS[x.split(":")[0]] ?? x.replace(/_/g, " "));
  return [...new Set(r)].join(" · ");
}

// circleFor: a finding's box (fractions of its tile) → a circle in the tile's
// displayed pixels, a little larger than the box so the defect stays visible.
export function circleFor(box: [number, number, number, number] | undefined, tile: Pick<PITile, "w" | "h">, scale = 1): { cx: number; cy: number; r: number } | null {
  if (!box || box.length !== 4) return null;
  const [x0, y0, x1, y1] = box.map((v) => Math.min(1, Math.max(0, v)));
  const w = tile.w * scale, h = tile.h * scale;
  const cx = ((x0 + x1) / 2) * w, cy = ((y0 + y1) / 2) * h;
  const r = Math.max(Math.abs(x1 - x0) * w, Math.abs(y1 - y0) * h) / 2 + 6 * scale;
  return { cx, cy, r: Math.max(r, 10 * scale) };
}

// passReminder: passing a card on Bidding leaves the Gixen snipe alone (R38).
export function passReminder(review?: HitReview): string {
  if (review?.status === "interested" && !review.result) {
    return "Your Gixen snipe is separate and still active: cancel it in Gixen if you don't want to bid. This app doesn't touch Gixen.";
  }
  return "";
}

// decisionOf: Phil's latest Pass / Keep bidding on this inspection's copy (R37, R45).
export function decisionOf(feedback: PIFeedback[] | undefined): "pass" | "keep_bidding" | undefined {
  const d = (feedback ?? []).filter((f) => f.kind === "decision" && (f.label === "pass" || f.label === "keep_bidding"));
  d.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  return d.length ? (d[d.length - 1].label as "pass" | "keep_bidding") : undefined;
}
// findingLabel: the latest Right / False alarm / Can't tell for a finding (R42).
export function findingLabel(feedback: PIFeedback[] | undefined, inspectionId: number, index: number): string | undefined {
  const f = (feedback ?? []).filter((x) => x.kind === "finding" && x.inspection_id === inspectionId && x.finding_index === index);
  f.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  return f.length ? f[f.length - 1].label ?? undefined : undefined;
}

// placeText: "corner_top_left" → "corner top-left".
export function placeText(loc: string): string {
  return loc.replace(/_/g, " ").replace(/\b(top|bottom) (left|right)\b/g, "$1-$2").trim();
}

// unreadableList: everything that couldn't be read, from the model and from the
// corner measurements, never shown as fine (R21, R39).
export function unreadableList(insp: Pick<PIInspection, "raw_output" | "measurements">): { location: string; why: string }[] {
  const out: { location: string; why: string }[] = [];
  const seen = new Set<string>();
  for (const u of insp.raw_output?.unreadable ?? []) {
    const k = placeText(u.location).toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push({ location: placeText(u.location), why: u.why }); }
  }
  for (const [corner, m] of Object.entries(insp.measurements?.sides?.back ?? {})) {
    if (!m.unreadable) continue;
    const loc = `back corner ${placeText(corner)}`;
    if (!seen.has(loc.toLowerCase())) { seen.add(loc.toLowerCase()); out.push({ location: loc, why: m.why ?? "the measurement couldn't read it" }); }
  }
  return out;
}

// tileFor: a finding's tile (by id), else the side's corner tile at that place.
export function tileFor(tiles: PITile[] | null | undefined, tileId?: string, side?: string, location?: string): PITile | undefined {
  const ts = tiles ?? [];
  const byId = tileId ? ts.find((t) => t.id === tileId) : undefined;
  if (byId) return byId;
  const m = /(top|bottom)_(left|right)/.exec(location ?? "");
  if (m) return ts.find((t) => t.side === side && t.kind === "corner" && t.position === m[0]);
  return ts.find((t) => t.side === side && t.kind === "whole");
}

// peerTileFor: the typical peer's tile at the same back corner (R36).
export function peerTileFor(tiles: PITile[] | null | undefined, tile?: PITile): PITile | undefined {
  if (!tile || tile.side !== "back" || (tile.kind !== "corner" && tile.kind !== "corner_close")) return undefined;
  return (tiles ?? []).find((t) => t.side === "peer" && t.position === tile.position);
}
