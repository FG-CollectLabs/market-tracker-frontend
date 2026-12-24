// The two PSA 10 numbers on a row (collectibles-hq#76, R18): the
// pre-grader's own odds for the copy against its prior for the card, and the
// tracker's adjusted odds (the pre-grader's change moved onto the card's
// PSA gem rate), which EV and max bid use.

const pct = (v?: number | null) => (v == null || !Number.isFinite(v) ? null : `${Math.round(v * 100)}%`);

export function psa10Explain(
  odds?: { psa10_p?: number | null; psa10_prior?: number | null } | null,
  adj?: { p10?: number | null; population_p10?: number | null } | null,
): string {
  const p = pct(odds?.psa10_p), prior = pct(odds?.psa10_prior);
  const a = pct(adj?.p10), gem = pct(adj?.population_p10);
  const lines: string[] = [];
  if (p) {
    const d = odds?.psa10_prior != null && odds?.psa10_p != null ? Math.round((odds.psa10_p - odds.psa10_prior) * 100) : null;
    lines.push(prior
      ? `Pre-grader: ${prior} → ${p} for this copy (its own PSA 10 odds against its prior for the card${d ? `, ${d > 0 ? "+" : "−"}${Math.abs(d)} pts` : ""}).`
      : `Pre-grader: ${p} for this copy (its own PSA 10 odds).`);
  } else {
    lines.push("Pre-grader: no PSA 10 odds for this copy yet.");
  }
  if (a) {
    if (p && a === p) {
      lines.push(`Tracker: ${a}, the same as the pre-grader (it already started from the card's PSA gem rate${gem ? ` of ${gem}` : ""}). EV and max bid use it.`);
    } else {
      lines.push(gem
        ? `Tracker: gem rate ${gem} → ${a} for this copy (the pre-grader's change moved onto the card's PSA gem rate). EV and max bid use ${a}.`
        : `Tracker: ${a} for this copy (no PSA gem rate to move the pre-grader's change onto). EV and max bid use ${a}.`);
    }
  } else {
    lines.push("Tracker: no adjusted odds; EV and max bid use the card's PSA gem rate when known.");
  }
  return lines.join("\n");
}
