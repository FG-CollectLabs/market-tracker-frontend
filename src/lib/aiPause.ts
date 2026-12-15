import { useEffect, useState } from "react";
import { fetchAIPause, type AIPause } from "./api";

// The pre-grader's AI pause, shared by every button on the page: read once a
// minute at most. Unknown (not signed in, no answer) counts as not paused.
export const AI_PAUSED_LABEL = "AI paused on the pre-grader";
export const AI_PAUSED_TITLE = "The pre-grader's AI jobs are paused (its Settings › AI jobs): nothing would run until they're resumed. Outlines, certs and engine readings already there still show.";

export const AI_LIMIT_LABEL = "AI limit reached";
export const AI_LIMIT_TITLE = "Today's AI jobs on the pre-grader are used up (its daily Claude cap). Nothing more is sent until tomorrow; the programmatic pre-grade and the readings already there still show.";
// "N left today" from the pre-grader's budget, or "" when it didn't say
export function budgetNote(b?: AIPause["budget"]): string {
  if (!b) return "";
  return `${b.left} of ${b.daily_cap} AI jobs left today`;
}

let cached: { at: number; v: AIPause | null; p?: Promise<AIPause | null> } = { at: 0, v: null };
const subs = new Set<(v: AIPause | null) => void>();

function load(force = false): Promise<AIPause | null> {
  if (!force && cached.p) return cached.p;
  if (!force && Date.now() - cached.at < 60_000) return Promise.resolve(cached.v);
  const p = fetchAIPause(force).then((v) => v, () => null).then((v) => {
    cached = { at: Date.now(), v };
    subs.forEach((f) => f(v));
    return v;
  });
  cached = { ...cached, p };
  void p.finally(() => { if (cached.p === p) cached = { at: cached.at, v: cached.v }; });
  return p;
}

// an AI request answered 409 paused: re-read now
export function aiPauseChanged() { void load(true); }

export function isPausedError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /^409:.*\bpaused\b/i.test(m);
}

// an AI request answered 429 ai_limit: re-read the budget now
export function isLimitError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /^429:.*ai.?limit/i.test(m);
}

export function useAIPause(): AIPause | null {
  const [v, setV] = useState<AIPause | null>(cached.v);
  useEffect(() => {
    subs.add(setV);
    void load().then(setV);
    const t = window.setInterval(() => void load(), 60_000);
    return () => { subs.delete(setV); window.clearInterval(t); };
  }, []);
  return v;
}
