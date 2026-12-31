import type { AICBudgetUse, AICSubscription, AICTokenPair, AICTokenSummary, AICTokensPrep, AICPhotoCheck, AICenteringPrep, AICenteringState, AISideState, GradeOdds, OutlineScopeKey } from "./api";

// AI centering (collectibles-hq#46): the pure parts of the board's dialog,
// progress and review, kept out of the components so they can be tested.

// scopeOf: the listings the job covers: exactly the rows the board shows as
// filtered (R7), not the whole board.
export function scopeOf(rows: { source?: string; listing_id: string }[]): OutlineScopeKey[] {
  return rows.map((r) => ({ source: r.source || "ebay", listing_id: r.listing_id }));
}

export const PROGRESS_STATES: AICenteringState[] = ["queued", "running", "proposed", "applied", "needs_me", "borderline", "skipped", "failed", "cancelled"];
export const STATE_LABEL: Record<AICenteringState, string> = {
  queued: "queued", running: "running", proposed: "proposed", applied: "applied", needs_me: "needs me",
  borderline: "borderline", skipped: "skipped", failed: "failed", cancelled: "cancelled",
};

// progressCounts: every count the progress panel shows (R10), missing ones 0.
export function progressCounts(job: { counts?: Partial<Record<string, number>>; total?: number; cost_usd?: number }): Record<AICenteringState, number> {
  const out = {} as Record<AICenteringState, number>;
  for (const s of PROGRESS_STATES) out[s] = job.counts?.[s] ?? 0;
  return out;
}

// estimateText: what starting would cost, against today's AI centering budget (R5, R8).
export function estimateText(prep: Pick<AICenteringPrep, "counts" | "est_calls" | "budget" | "would_exceed" | "model" | "escalation_model">): string {
  const { copies, sides } = prep.counts;
  const model = prep.model ? ` · ${prep.model}${prep.escalation_model && prep.escalation_model !== prep.model ? ` (${prep.escalation_model} when unsure)` : ""}` : "";
  const base = `${copies} card${copies === 1 ? "" : "s"} · ${sides} side${sides === 1 ? "" : "s"}${model} · about ${prep.est_calls.expected} AI calls, at most ${prep.est_calls.max}`;
  const left = `${prep.budget.left} of ${prep.budget.daily_cap} left today`;
  if (prep.would_exceed) {
    return `${base}. That could exceed today's AI centering budget (${prep.budget.left} calls left of ${prep.budget.daily_cap}): the job pauses when the budget runs out and can be resumed tomorrow.`;
  }
  return `${base} · ${left}`;
}

const SIDES = ["front", "back"] as const;
export function aiSides(o?: Pick<GradeOdds, "ai_centering">): AISideState[] {
  return SIDES.map((s) => o?.ai_centering?.[s]).filter((x): x is AISideState => !!x);
}

// canRejectFor10: a side the AI applied and nobody reviewed can't reject a
// copy for a 10 on its own (R26): a person looks first.
export function canRejectFor10(o?: Pick<GradeOdds, "ai_centering">): boolean {
  return !aiSides(o).some((s) => s.ai_state === "applied" && !s.ai_reviewed);
}

// aiUnreviewed: a side the AI adjusted (proposed or applied) that nobody reviewed.
export function aiUnreviewed(o?: Pick<GradeOdds, "ai_centering">): boolean {
  return aiSides(o).some((s) => (s.ai_state === "proposed" || s.ai_state === "applied") && !s.ai_reviewed);
}
export function aiStateIs(o: Pick<GradeOdds, "ai_centering"> | undefined, state: AICenteringState): boolean {
  return aiSides(o).some((s) => s.ai_state === state);
}

// reasonText: an item's reasons (gate names from the pre-grader) in words.
const REASONS: Record<string, string> = {
  residual: "readings off the fitted line", aspect: "cut not 63:88", confidence: "the AI wasn't sure", not_settled: "lines still moving",
  verdict_flip: "PSA 10 verdict flips within the tolerance", slab: "slabbed: the case hides the cut", outline_changed: "the outline changed meanwhile",
  readback_failed: "the saved outline didn't read back", ai_limit: "AI limit reached", no_answer: "no answer", service_lost: "the AI service restarted",
};
export function reasonText(r: string): string {
  const [base, edge] = r.split(":");
  const t = REASONS[base] ?? base.replace(/_/g, " ");
  return edge ? `${t} (${edge})` : t;
}

// ---- the photo check in the confirm box (collectibles-hq#299 R9, R11) ----

// photoCheckLine: "N copies: A to run, B without both sides, C poor photos" ("" when there's no check).
export function photoCheckLine(pc?: AICPhotoCheck | null): string {
  if (!pc || pc.unavailable) return "";
  const nc = pc.not_checked.count;
  const without = `${pc.without_both_sides.count} without both sides`;
  const poor = `${pc.poor.count} poor photos`;
  if (pc.skip) {
    return `${pc.copies} copies: ${pc.to_run.count} to run, ${without}, ${poor}${nc ? ` (${nc} not checked, they run)` : ""}`;
  }
  return `${pc.copies} copies: ${pc.to_run.count} to run, would skip ${without} and ${poor}${nc ? ` (${nc} not checked)` : ""} · skipping is off: all run`;
}

// toggleInclude: the include list with one copy added or taken out (sorted, unique, a new array).
export function toggleInclude(include: number[], id: number): number[] {
  const set = new Set(include);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  return [...set].sort((a, b) => a - b);
}

// ---- tokens (collectibles-hq#300) ----

const n0 = (n: number | null | undefined) => Math.round(n ?? 0).toLocaleString("en-US");

// fmtTokens: both figures everywhere (R4): weighted standard tokens and the plain total.
export function fmtTokens(p?: AICTokenPair | null): string {
  return `${n0(p?.standard)} standard · ${n0(p?.plain)} total`;
}

// usdText: every dollar figure is API-equivalent (the jobs run on subscriptions, R3).
export function usdText(usd?: number | null): string {
  const v = usd ?? 0;
  return `$${v > 0 && v < 0.01 ? v.toFixed(4) : v.toFixed(2)} API-equivalent`;
}

// tokenEstimateText: how many copies fit in what's left (R10), or the trial offer (R11).
export function tokenEstimateText(t: AICTokensPrep | null | undefined, copies: number): string {
  const e = t?.estimate;
  if (!e) {
    const n = t?.trial_offer?.copies ?? 20;
    return `No figures yet: run a ${n}-copy trial to get them (it ignores the token budgets; the safety stop and the subscription stop still apply).`;
  }
  const sample = `last ${e.sampled} ${e.sampled === 1 ? "copy" : "copies"}`;
  const avg = `average ${n0(e.avg_per_copy.standard)} standard / ${n0(e.avg_per_copy.plain)} total per copy, ${sample}`;
  const usd = e.avg_per_copy.usd != null ? ` (${usdText(e.avg_per_copy.usd)})` : "";
  if (!t?.decides || e.fit == null) return `No token budget is set · ${avg}${usd}`;
  const upTo = e.fit_up_to != null && e.fit_up_to > e.fit ? ` (up to ${n0(e.fit_up_to)})` : "";
  return `About ${n0(e.fit)} copies fit in this budget${upTo} · this selection has ${copies} · ${avg}${usd}`;
}

// usedLeftText: a budget's used and left (R6); never a negative left after an overshoot.
export function usedLeftText(b?: AICBudgetUse | null): string {
  if (!b || !b.budget) return `off · ${n0(b?.used?.standard)} used`;
  const left = Math.max(b.left ?? b.budget - b.used.standard, 0);
  return `${n0(b.used.standard)} of ${n0(b.budget)} used · ${n0(left)} left`;
}

// subscriptionText: the account's latest utilisation (R7).
export function subscriptionText(s?: AICSubscription | null): string {
  if (!s || (s.five_hour_pct == null && s.seven_day_pct == null)) return "no subscription figures";
  const p = (v?: number | null) => (v == null ? "?" : `${Math.round(v)}%`);
  return `Subscription ${p(s.five_hour_pct)} (5 h) · ${p(s.seven_day_pct)} (7 days)`;
}

const PAUSED: Record<string, string> = {
  tokens_run: "this run's token budget is used up",
  tokens_day: "today's token budget is used up",
  subscription: "the AI subscription is at its limit",
  ai_limit: "the daily safety stop or the AI limit was reached",
  person: "paused by a person",
};
// pausedReasonText: why a job paused, in words.
export function pausedReasonText(r?: string | null): string {
  if (!r) return "";
  return PAUSED[r] ?? r.split("_").join(" ");
}

// summaryLines: the job's token summary (R9, R12).
export function summaryLines(s?: AICTokenSummary | null): string[] {
  if (!s) return [];
  const out = [
    `Per side: ${s.per_side ? fmtTokens(s.per_side) : "none yet"} · per copy: ${s.per_copy ? fmtTokens(s.per_copy) : "none yet"}`,
  ];
  if (s.total) out.push(`Total: ${fmtTokens(s.total)} · ${usdText(s.total.usd)}`);
  for (const m of s.by_model ?? []) out.push(`${m.model}: ${fmtTokens(m)} in ${m.jobs} AI calls · ${usdText(m.usd)}`);
  out.push(`Sides that needed the larger model: ${s.escalated_sides ?? 0}`);
  out.push(s.approved && s.per_approved
    ? `Per reading you approved: ${fmtTokens(s.per_approved)} (${s.approved} approved)`
    : "Per reading you approved: none approved yet");
  if (s.no_figures_jobs) out.push(`No figures: ${s.no_figures_jobs} AI calls on ${s.no_figures_sides ?? 0} sides saved no tokens (counted as 0)`);
  return out;
}

// "first N of M" (collectibles-hq#301 R14): N = the distinct copies the job will cover (the prepared
// items, capped at the token budget's fit when a budget decides and it isn't a trial); M = the copies in view.
export function firstNofM(prep: Pick<AICenteringPrep, "items" | "tokens">, listingCount: number): { n: number; m: number } {
  const copies = new Set((prep.items ?? []).map((i) => i.copy_id)).size;
  const t = prep.tokens;
  const fit = t?.decides && !t.trial ? t.estimate?.fit : null;
  return { n: fit != null ? Math.min(copies, fit) : copies, m: listingCount };
}

// Why #300 would refuse Start right now (collectibles-hq#301 R14), so the box blocks it with #300's
// message: today's token budget used up (not for a trial), or a subscription share at its stop.
export function startBlock(t: AICTokensPrep | null | undefined, trial: boolean): "" | "day_budget_used" | "subscription_limit" {
  if (!t) return "";
  const s = t.subscription;
  const at = (v?: number | null, stop?: number) => v != null && !!stop && stop > 0 && v >= stop; // already percent (the pre-grader converts)
  if (s && (at(s.five_hour_pct, s.stop_5h_pct) || at(s.seven_day_pct, s.stop_7d_pct))) return "subscription_limit";
  if (!trial && t.decides && (t.day_budget ?? 0) > 0 && t.day_left != null && t.day_left <= 0) return "day_budget_used";
  return "";
}
