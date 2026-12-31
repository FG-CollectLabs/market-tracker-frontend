// Return on cash (#305): the sort, the return-on-cash filter, "What limits
// me" and the ticked-cards summary, as plain functions. The backend decides
// what is kept out of the return-on-cash sort (roc_excluded, from the
// settings); these functions only apply it.

import type { GraderProfit, ProfitCard } from "./api";

export type RocSort = "roc" | "roc30" | "profit" | "return";
export type Limit = "cash" | "slots"; // cash: return on cash; grading slots: profit per card

export const ROC_SORT_LABELS: Record<RocSort, string> = {
  roc: "Return on cash",
  roc30: "Return on cash / 30 days",
  profit: "Profit per card",
  return: "Return",
};

const metric = (g: GraderProfit | undefined, key: RocSort): number | undefined =>
  g == null ? undefined : key === "roc" ? g.return_on_cash : key === "roc30" ? g.return_on_cash_30d : key === "profit" ? g.profit_cents : g.return;

export const isRocSort = (s: string): s is "roc" | "roc30" => s === "roc" || s === "roc30";

// Highest first; missing ("–") last; ties keep their order. A new array.
export function sortRows<T>(rows: T[], get: (r: T) => GraderProfit | undefined, key: RocSort): T[] {
  return rows
    .map((r, i) => ({ r, i, v: metric(get(r), key) }))
    .sort((a, b) => {
      if (a.v == null || b.v == null) return a.v == null && b.v == null ? a.i - b.i : a.v == null ? 1 : -1;
      return b.v - a.v || a.i - b.i;
    })
    .map((x) => x.r);
}

// The return-on-cash sort's filter: rows the backend keeps out (profit
// under the minimum, losing money if 10s drop, no return on cash, thin
// data unless includeThin) are hidden and counted.
export function rocFilter<T>(rows: T[], get: (r: T) => GraderProfit | undefined, includeThin: boolean): { shown: T[]; hiddenCount: number } {
  const shown: T[] = [];
  let hiddenCount = 0;
  for (const r of rows) {
    const g = get(r);
    const ex: string[] = g ? (g.roc_excluded ?? []) : ["missing"];
    const hide = ex.some((e) => e !== "thin") || (!includeThin && ex.includes("thin"));
    if (hide) hiddenCount++;
    else shown.push(r);
  }
  return { shown, hiddenCount };
}

// "What limits me", kept in this browser.
const LIMIT_KEY = "fg:what-limits-me-v1";
interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void }
const store = (): KV | null => (typeof localStorage === "undefined" ? null : localStorage);

export function loadLimit(kv: KV | null = store()): Limit {
  try {
    return kv?.getItem(LIMIT_KEY) === "cash" ? "cash" : "slots";
  } catch {
    return "slots";
  }
}

export function saveLimit(l: Limit, kv: KV | null = store()) {
  try {
    kv?.setItem(LIMIT_KEY, l);
  } catch {
    /* private mode */
  }
}

export const defaultSort = (l: Limit): RocSort => (l === "cash" ? "roc" : "profit");

export const fmtRoc = (v?: number | null) => (v == null ? "–" : `${Math.round(v * 100)}%`);

// Why a card's data is thin, for the tag's title ("" = not thin).
export const thinText = (g?: GraderProfit) => (g?.thin_data?.length ? g.thin_data.join("; ") : "");

// The line under a list sorted by return on cash.
export const hiddenLine = (n: number) =>
  `${n} hidden: under the minimum profit, lose money if 10s drop, no return on cash, or thin data`;

export interface TicketSummary {
  cardCashNowCents: number; // card cash, and fees billed when sent
  feesLaterCents: number; // fees billed when graded
  profitCents: number;
  tensToPay?: number; // 10s it takes to pay all the fees, rounded up
  counted: number;
  leftOut: string[]; // cards with missing figures, by name
}

// The ticked cards' money (R11). A card missing card cash, fee or profit is
// left out and named, never counted as $0.
export function ticketSummary(cards: ProfitCard[]): TicketSummary {
  const s: TicketSummary = { cardCashNowCents: 0, feesLaterCents: 0, profitCents: 0, counted: 0, leftOut: [] };
  let fees = 0;
  let tenNet = 0;
  let tens = 0;
  for (const c of cards) {
    const g = c.profit?.best;
    if (!g || g.card_cash_cents == null || g.fee_cents == null || g.profit_cents == null) {
      s.leftOut.push(c.name);
      continue;
    }
    s.counted++;
    s.cardCashNowCents += g.card_cash_cents;
    if (g.fee_billed === "graded") s.feesLaterCents += g.fee_cents;
    else s.cardCashNowCents += g.fee_cents;
    s.profitCents += g.profit_cents;
    fees += g.fee_cents;
    const ten = g.gains?.rows.find((r) => r.outcome === "10")?.net_cents;
    if (ten != null && ten > 0) {
      tenNet += ten;
      tens++;
    }
  }
  if (tens > 0 && fees > 0) s.tensToPay = Math.ceil(fees / (tenNet / tens));
  return s;
}
