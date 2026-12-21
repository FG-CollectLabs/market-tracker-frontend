// Set page Market view: PSA and CGC EV side by side (same grading maths as
// the Grading views, src/lib/grading.ts).

// A plain CGC 10 breaks even when selling it after fees covers the cost
// (profit zero or more).
export const breaksEven = (profitCents: number | null | undefined): boolean => profitCents != null && profitCents >= 0;

// A comparator for "highest first" (desc) or "lowest first" (asc) where a
// missing value is always last.
export function compareMissingLast(a: number | null | undefined, b: number | null | undefined, dir: "desc" | "asc" = "desc"): number {
  const an = a == null || !Number.isFinite(a), bn = b == null || !Number.isFinite(b);
  if (an || bn) return an === bn ? 0 : an ? 1 : -1;
  return dir === "desc" ? b! - a! : a! - b!;
}
