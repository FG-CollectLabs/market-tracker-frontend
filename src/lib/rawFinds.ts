import type { GradeOdds, LinesFix, PhotoCheckStatus, TargetHit, WatchItem } from "./api";
import { aiUnreviewed } from "./aiCentering";

// Raw finds (collectibles-hq#301): the filters, counts, tags and URL state over
// the watchlist's Raw to grade hits, and the AI run order the three boards share.
// Pure: the page wires them up.

export type Row = { item: WatchItem; h: TargetHit };

// ---- odds and lines ----

// lift: adjusted PSA 10 odds minus the gem rate, measured copies only.
export function lift(h: Pick<TargetHit, "adj_ev">): number | null {
  const a = h.adj_ev;
  if (!a || a.ev_source !== "measured" || a.population_p10 == null) return null;
  return a.p10 - a.population_p10;
}
export function bestEv(h: Pick<TargetHit, "adj_ev">): number | undefined {
  const p = h.adj_ev?.ev_cents, c = h.adj_ev?.cgc?.ev_cents;
  return p == null ? c : c == null ? p : Math.max(p, c);
}

export type Bucket = "scored" | "held" | "unmeasured";
// scored: the pre-grader's odds; held: held back for doubtful lines; the rest
// (never sent, pending, failed, unmeasurable) not measured.
export function oddsBucket(h: TargetHit): Bucket {
  const s = h.grade_odds?.status;
  return s === "ready" ? "scored" : s === "needs_manual_centering" ? "held" : "unmeasured";
}
export const underMax = (h: Pick<TargetHit, "all_in_cents" | "max_cents">) => h.all_in_cents <= h.max_cents;

// only a person confirms: an AI-adjusted side isn't confirmed until approved
export const personConfirmed = (o?: GradeOdds) => o?.outline === "confirmed";

// The pre-grader's doubt flags the tracker knows (its outlineDoubts), in words.
export const DOUBT_FLAGS: Record<string, string> = {
  ai_fix_failed: "the AI's fix of the outline failed its re-check",
  ai_outline_off: "the AI found the outline off the card's cut",
  check_outer_edge_lr: "doesn't fit the card's template left-right",
  check_outer_edge_tb: "doesn't fit the card's template top-bottom",
  template_frame_outside_cut: "the template's frame falls outside the outline",
  template_no_match: "the photo didn't match the card's template",
  cut_not_card_shaped: "the outline isn't card-shaped",
  cut_unconfirmed: "the outline and the catalog image's cut disagree",
  full_art_unmeasured: "full-art front that didn't match its catalog image",
  off_size: "no card-sized outline on the flatbed scan",
  flatbed_cut_disagrees: "the template puts the cut elsewhere on the flatbed scan",
};

// the listed doubt flags on either side, once each
export function doubtFlags(o?: GradeOdds): string[] {
  const out: string[] = [];
  for (const side of ["front", "back"] as const) {
    for (const f of o?.doubts?.[side] ?? []) if (f in DOUBT_FLAGS && !out.includes(f)) out.push(f);
  }
  return out;
}
function doubtWords(o?: GradeOdds): string[] {
  const out: string[] = [];
  for (const side of ["front", "back"] as const) {
    for (const f of o?.doubts?.[side] ?? []) if (f in DOUBT_FLAGS) out.push(`${side === "front" ? "Front" : "Back"}: ${DOUBT_FLAGS[f]}`);
  }
  return out;
}

export type LinesTagKind = "confirmed" | "ai" | "script" | "doubtful";
export const LINES_TAG_LABEL: Record<LinesTagKind, string> = {
  confirmed: "Confirmed by me", ai: "AI proposed", script: "Script only", doubtful: "Doubtful",
};
// The row's lines tag: held back → doubtful (with the reasons); a person's lines →
// confirmed; an AI side nobody reviewed → ai; the script's own reading → script.
// null: no lines yet (not measured).
export function linesTag(o?: GradeOdds): { tag: LinesTagKind | null; reasons: string[] } {
  if (!o) return { tag: null, reasons: [] };
  if (o.status === "needs_manual_centering") {
    const reasons = [...(o.centering_check?.reasons ?? []), ...doubtWords(o)];
    return { tag: "doubtful", reasons: reasons.length ? reasons : ["The pre-grader holds the odds until a person checks the lines"] };
  }
  if (o.outline === "confirmed") return { tag: "confirmed", reasons: ["Both sides' lines confirmed by you"] };
  if (o.outline === "ai_adjusted" || aiUnreviewed(o)) return { tag: "ai", reasons: ["The AI adjusted a side nobody has reviewed yet"] };
  if (o.outline === "open" || o.outline === "partial" || (o.status === "ready" && !o.outline)) {
    const why = o.outline === "partial" ? "One side confirmed by you; the other is the script's own reading" : "The script's own reading: no person or AI has checked these lines";
    return { tag: "script", reasons: [why, ...doubtWords(o)] };
  }
  return { tag: null, reasons: [] };
}

// Scored, below the gem rate, lines not confirmed by a person, and at least one
// doubt flag: the copy may be better than its odds say (R10).
export function couldBeBetter(h: TargetHit): boolean {
  const l = lift(h);
  return oddsBucket(h) === "scored" && l != null && l < 0 && !personConfirmed(h.grade_odds) && doubtFlags(h.grade_odds).length > 0;
}

// Copies per doubt flag (each copy once per flag).
export function flagCounts(rows: Pick<Row, "h">[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { h } of rows) for (const f of doubtFlags(h.grade_odds)) out[f] = (out[f] ?? 0) + 1;
  return out;
}

// The pre-grader's script photo check passed (good or usable: #299's "to run")
// with a front and a back photo. Not checked = not clean.
export const cleanPhotos = (pc?: PhotoCheckStatus) => !!pc && (pc.result === "good" || pc.result === "usable") && pc.pairing === "both_sides";

// ---- card filters ----

export const TIER_CHOICES = ["S", "A", "B", "C", "D", "none"] as const;
export type TierChoice = (typeof TIER_CHOICES)[number];
export function tierMatch(item: Pick<WatchItem, "tier">, tiers: Set<TierChoice>): boolean {
  if (tiers.size === 0) return true;
  return tiers.has((item.tier ?? "none") as TierChoice);
}
export const huntMatch = (item: Pick<WatchItem, "hunting">, on: boolean) => !on || !!item.hunting;

// "X scored · Y held back · Z not measured": the card filters and the max only;
// no odds or EV filter goes in (R4, R5).
export function countLine(rows: Row[], tiers: Set<TierChoice>, hunting: boolean): Record<Bucket, number> {
  const out = { scored: 0, held: 0, unmeasured: 0 };
  for (const { item, h } of rows) {
    if (!tierMatch(item, tiers) || !huntMatch(item, hunting) || !underMax(h)) continue;
    out[oddsBucket(h)]++;
  }
  return out;
}

// ---- the Copies menu ----

export type Copies = "above15" | "above30" | "above5" | "measured" | "held" | "unmeasured" | "unconfirmed" | "better" | "";
export const COPIES_CHOICES: [Copies, string][] = [
  ["above15", "Measured 15+ pts above the gem rate"], ["above30", "Measured 30+ pts above"], ["above5", "Measured 5+ pts above"],
  ["measured", "Scored (has odds)"], ["held", "Held back: lines doubtful"], ["unmeasured", "Not measured yet"],
  ["unconfirmed", "Lines not confirmed by me"], ["better", "Could be better than it looks"], ["", "All"],
];
export function copiesMatch(h: TargetHit, c: Copies): boolean {
  const l = lift(h);
  switch (c) {
    case "above5": return l != null && l >= 0.05 - 1e-9;
    case "above15": return l != null && l >= 0.15 - 1e-9;
    case "above30": return l != null && l >= 0.3 - 1e-9;
    case "measured": return oddsBucket(h) === "scored";
    case "held": return oddsBucket(h) === "held";
    case "unmeasured": return oddsBucket(h) === "unmeasured";
    case "unconfirmed": return linesTag(h.grade_odds).tag !== null && !personConfirmed(h.grade_odds);
    case "better": return couldBeBetter(h);
  }
  return true;
}

// ---- the page address (R3) ----

export interface FindsParams { tiers: Set<TierChoice>; hunting: boolean; copies: Copies; max: boolean }
const COPIES_VALUES = COPIES_CHOICES.map(([v]) => v);
export function readFindsParams(p: URLSearchParams): FindsParams {
  const tiers = new Set<TierChoice>();
  for (const t of (p.get("finds_tier") ?? "").split(",")) if ((TIER_CHOICES as readonly string[]).includes(t)) tiers.add(t as TierChoice);
  const raw = p.get("finds_copies");
  const c = raw === "all" ? "" : raw; // "All" is written as "all" ("" means the default)
  const copies = c != null && (COPIES_VALUES as string[]).includes(c) ? (c as Copies) : "above15";
  return { tiers, hunting: p.get("finds_hunting") === "1", copies, max: p.get("finds_max") === "1" };
}
// Writes the state into p (the default Copies choice and off switches are left out).
export function writeFindsParams(p: URLSearchParams, s: FindsParams): URLSearchParams {
  const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
  set("finds_tier", TIER_CHOICES.filter((t) => s.tiers.has(t)).join(","));
  set("finds_hunting", s.hunting ? "1" : "");
  set("finds_copies", s.copies === "above15" ? "" : s.copies === "" ? "all" : s.copies);
  set("finds_max", s.max ? "1" : "");
  return p;
}

// A click on a count opens exactly those copies (R6): the card filters stay,
// every odds/EV filter is cleared.
export interface CountClick { copies: Copies; max: true; evPos: false; aiOnly: false; ending: ""; outline: ""; clean: false; show: "all" }
export function countClick(b: Bucket): CountClick {
  return { copies: b === "scored" ? "measured" : b, max: true, evPos: false, aiOnly: false, ending: "", outline: "", clean: false, show: "all" };
}

// ---- the AI run order (R13): the same on Raw finds, Hunting and the hunt list ----

export interface RunKey { auction: boolean; endsAt?: string | null; hunting?: boolean; tier?: string | null; copyId?: number; listingId: string }
const TIER_RANK: Record<string, number> = { S: 0, A: 1, B: 2, C: 3, D: 4 };
// auctions ending soonest, then hunted cards, then tier S..D, then the rest;
// ties by copy id (missing last), then listing id (as the pre-grader's batchOrderLess)
export function aiRunOrder<T>(rows: T[], key: (r: T) => RunKey): T[] {
  const end = (k: RunKey) => (k.auction && k.endsAt ? new Date(k.endsAt).getTime() : Infinity);
  const keyed = rows.map((r) => ({ r, k: key(r) }));
  keyed.sort((a, b) => {
    const ea = end(a.k), eb = end(b.k);
    if (ea !== eb) return ea < eb ? -1 : 1;
    const ha = a.k.hunting ? 0 : 1, hb = b.k.hunting ? 0 : 1;
    if (ha !== hb) return ha - hb;
    const ta = TIER_RANK[a.k.tier ?? ""] ?? 5, tb = TIER_RANK[b.k.tier ?? ""] ?? 5;
    if (ta !== tb) return ta - tb;
    const ca = a.k.copyId ?? Infinity, cb = b.k.copyId ?? Infinity;
    if (ca !== cb) return ca < cb ? -1 : 1;
    return a.k.listingId < b.k.listingId ? -1 : a.k.listingId > b.k.listingId ? 1 : 0;
  });
  return keyed.map((x) => x.r);
}

// ---- was → now (R17) ----

const pctText = (p?: number) => (p == null ? "?" : `${Math.round(p * 100)}%`);
export function wasNow(fix?: LinesFix): string | null {
  if (!fix) return null;
  const was = fix.was_held ? "held back" : pctText(fix.was_p10);
  const now = fix.now_held ? "held back" : pctText(fix.now_p10);
  return `was ${was} → now ${now}`;
}
