import type { AICPhotoCheck, AICenteringPrep, AICenteringState, AISideState, GradeOdds, OutlineScopeKey } from "./api";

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
