import type { Assumption, BoughtCopy, RejectBasis } from "./api";

// Learn from bought cards (collectibles-hq#55): pure helpers for the Bought tab.

// parseCents: a dollar amount typed by hand ("26", "$1,234.50") in cents.
// null for blank (clears an override); undefined for anything invalid.
export function parseCents(input: string): number | null | undefined {
  const t = input.trim();
  if (t === "") return null;
  const m = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return undefined;
  const dollars = parseInt(m[1].replace(/,/g, ""), 10);
  const cents = m[2] ? parseInt(m[2].padEnd(2, "0"), 10) : 0;
  return dollars * 100 + cents;
}

export function basisLabel(basis?: RejectBasis): string {
  switch (basis) {
    case "seller": return "seller's own";
    case "overall": return "overall";
    case "start": return "starting value";
    default: return basis ?? "";
  }
}

export function needsLabel(a: Pick<Assumption, "needed">): string {
  return a.needed > 0 ? `needs ${a.needed} more` : "";
}

const round = (v: number, places: number) => {
  const p = 10 ** places;
  return Math.round(v * p) / p;
};

export function pct(v?: number | null): string {
  return v == null ? "–" : `${round(v * 100, 1)}%`;
}

function money(c: number): string {
  const sign = c < 0 ? "-" : "";
  return `${sign}$${(Math.abs(c) / 100).toFixed(2)}`;
}

function fmt(v: number | undefined, unit: string, signed = false): string {
  if (v == null) return "–";
  const plus = signed && v > 0 ? "+" : "";
  switch (unit) {
    case "share": return signed ? `${plus}${round(v * 100, 1)} pts` : pct(v);
    case "cents": return `${plus}${money(Math.round(v))}`;
    case "multiplier": return `${plus}${round(v, 2)}×`;
    default: return `${plus}${v}`;
  }
}

export type AssumptionText = {
  assumed: string;
  actual: string;
  gap: string;
  suggested: string; // "" until there are 30 results
};

// formatAssumption: the comparison row's figures, by unit (share as %,
// cents as $, multiplier as ×). No suggestion below 30 results (R11).
export function formatAssumption(a: Assumption): AssumptionText {
  const sugUnit = a.suggested_unit || a.unit;
  return {
    assumed: fmt(a.assumed, a.unit),
    actual: fmt(a.actual, a.unit),
    gap: fmt(a.gap, a.unit, true),
    suggested: a.needed > 0 || a.suggested == null ? "" : fmt(a.suggested, sugUnit),
  };
}

// snapshotOdds: the P(10) shown when the copy was bought, or "no snapshot"
// for copies bought before snapshots were kept (R2).
export function snapshotOdds(c: BoughtCopy): string {
  if (!c.snapshot) return "no snapshot";
  const p = c.snapshot.odds?.psa10_p;
  return p == null ? "P(10) –" : `P(10) ${pct(p)}`;
}
