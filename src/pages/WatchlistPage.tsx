import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OutlineGrid, OutlineLaunch, OutlineRun } from "../components/OutlineCheck";
import { outlineRunDone, type OutlineOrder } from "../lib/api";
import { Link, useSearchParams } from "react-router-dom";
import { BUY_TARGETS, clearHitReview, fetchWatchlist, watchlistPath, putTargets, reviewHit, setHunting, setWatchTier, unwatchCard, type BuyTarget, type HitReason, type PlaySummary, type TargetHit, type Tiering, type WatchItem, type WatchIntent, type WatchTarget, type WatchTier } from "../lib/api";
import GradeProfitPanel from "../components/GradeProfitPanel";
import { TIER_HINT, TIER_KEYS, WATCH_TIERS, sortByTier, sortByValue, tierCounts, tierKeyOf, tierMatches, type TierKey } from "../lib/tiers";
import { useSession } from "../lib/auth";
import { STANCE } from "../components/BuyingGuide";
import { CardPrepButtons, PresetBar, TARGET_LABEL, TargetEditor, usePresets } from "../components/WatchTargets";
import { cardThumb } from "../lib/thumb";
import { gradingIntakeUrl } from "../lib/gradingApp";
import { Spinner, ErrorMsg } from "../components/Spinner";
import WatchSuggestions from "../components/WatchSuggestions";
import { watchChanged } from "../components/WatchButton";
import ReleaseVs from "../components/ReleaseVs";
import ReviewLog from "../components/ReviewLog";
import { Drawer, HitRow, Reviewer, cardHits, loadHitFilters, saveHitFilters, sortHits, useNow, type CardHit, type HitFilters } from "../components/WatchHits";
import ConsignerWatch from "../components/ConsignerWatch";
import HuntListings from "../components/HuntListings";
import ConsignerBoard from "../components/ConsignerBoard";
import RegradeBoard from "../components/RegradeBoard";
import CCTens from "../components/CCTens";
import type { CCLang } from "../lib/api";
import FilterActions from "../components/FilterActions";
import BidsResults from "../components/BidsResults";
import RawFinds from "../components/RawFinds";
import BoughtToGrade from "../components/BoughtToGrade";
import HuntingBoard from "../components/HuntingBoard";
import { useColumns } from "../lib/useColumns";
import ColumnPicker from "../components/ColumnPicker";
import BoardAge from "../components/BoardAge";
import { mergeRows } from "../lib/rowRefresh";
import { useTabReturnRefresh } from "../lib/useTabReturnRefresh";

const usd = (c?: number | null) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);
const INTENT_LABEL: Record<WatchIntent, string> = { grade: "Grade", invest: "Invest", flip: "Flip", watch: "Watch" };
const sel = "bg-gray-950 border border-gray-700 rounded px-2 py-1 text-sm text-gray-200";

const BEST_HITS = 8;
const UNDO_MS = 5000;

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <span className="inline-flex rounded border border-gray-700 overflow-hidden">
      {options.map(([k, label]) => (
        <button key={k} onClick={() => onChange(k)}
          className={`px-2 py-0.5 text-xs ${value === k ? "bg-indigo-600 text-white" : "text-gray-400 hover:text-gray-200"}`}>{label}</button>
      ))}
    </span>
  );
}

const signed = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`;

// Raw on its tier's release curve: the drop still to come (and by when),
// or where it sits past the low, then what the tier did after its low.
function ToLow({ p }: { p?: PlaySummary }) {
  if (!p?.raw_phase || p.raw_phase === "unknown") return <>—</>;
  const after = p.raw_after_low_yearly;
  // This card's own expected low (its launch price x the curve's low) when
  // it has one, else the tier's typical drop from here.
  const own = p.raw_cents && p.exp_bottom_cents ? Math.min(0, p.exp_bottom_cents / p.raw_cents - 1) : undefined;
  const drop = own ?? p.raw_to_bottom;
  return (
    <>
      {p.raw_phase === "falling" && drop != null ? (
        <span className={drop <= -0.25 ? "text-red-400" : drop <= -0.1 ? "text-amber-300" : "text-gray-200"}
          title={p.raw_to_bottom != null ? `Tier typically falls ${signed(p.raw_to_bottom)} more from this month` : undefined}>
          {signed(drop)}
          {p.raw_bottom_month != null && <span className="text-gray-500 text-[11px]"> by M{p.raw_bottom_month}</span>}
        </span>
      ) : (
        <span className="text-gray-400">{p.raw_phase === "bottom" ? "at the low" : "past the low"}</span>
      )}
      {after != null && (
        <div className={`text-[10px] ${after > 0.05 ? "text-green-400" : after < 0 ? "text-red-400" : "text-gray-500"}`} title="The tier's yearly change after its low (release curve)">
          then {signed(after)}/yr
        </div>
      )}
    </>
  );
}

// Tabs: one per buy target, each with the columns that decide it.
type Tab = BuyTarget | "" | "none";
type ColId = "play" | "raw" | "low" | "to_low" | "grade_le" | "be" | "be_psa" | "be_cgc" | "psa10" | "cgc10" | "bid10" | "held10" | "held_raw" | "held_grade" | "score_psa" | "score_cgc"
  | "cost" | "profit10" | "result9" | "psa_gem" | "cgc_rates" | "psa_ev" | "cgc_ev" | "p10_at_sale";
const COLS: Record<ColId, { label: string; title?: string }> = {
  play: { label: "Play" },
  raw: { label: "Raw now", title: "Raw market price, and where it sits vs its release price and expected low" },
  low: { label: "Exp. low", title: "Expected raw low (release curve)" },
  to_low: { label: "To low", title: "How much further raw copies of this tier typically fall from here and by which month since release (release curve), then the tier's yearly change after its low. Big drops ahead: bid less hard, hold the ungradable copies until the low, or sell them now if nothing grows after" },
  grade_le: { label: "Grade ≤", title: "Most to pay raw to grade (your return bar, better grader)" },
  be: { label: "Break-even", title: "Grading nets $0 at this raw price (better grader): never pay more" },
  be_psa: { label: "PSA BE", title: "Highest raw price at which grading with PSA nets $0 at the public gem rate (sold at whatever grade it gets)" },
  be_cgc: { label: "CGC BE", title: "The same with CGC, Pristine 10s valued at their own price" },
  psa10: { label: "PSA 10", title: "PSA 10 market price" },
  cgc10: { label: "CGC 10", title: "CGC Gem Mint 10 market price; Pristine 10 under it" },
  bid10: { label: "10 bid ≤", title: "The most to bid (hammer, before the buyer's premium) on a PSA 10 at a Fanatics auction to still clear your return bar" },
  held10: { label: "10 held/yr", title: "Buying a PSA 10 and holding it two years: projected yearly return after fees" },
  score_psa: { label: "PSA score", title: "Buy raw to grade with PSA: score 0-100 (A 70+, B 50-69, C under 50). Expected return after fees, adjusted for release age, sell speed and collectibility" },
  score_cgc: { label: "CGC score", title: "The same for CGC, Pristine 10s counted" },
  held_raw: { label: "Raw held/yr", title: "A raw copy's projected yearly return held two years, after fees (tier curve + its own trend)" },
  held_grade: { label: "Gradable held/yr", title: "Grade later: a gradable raw copy bought today, held two years as raw, then graded at PSA once 10s have appreciated (PSA 10 tier curve), or sold raw if that nets more. Yearly on today's cost, after grading fees, shipping and the selling fee. Hover a value for the working" },
  cost: { label: "Cost to grade", title: "Raw + PSA grading fee + shipping for one copy (fees from Settings)" },
  profit10: { label: "Profit PSA 10", title: "A PSA 10 sold after the selling fee, minus the cost to grade" },
  result9: { label: "PSA 9 result", title: "A PSA 9 sold after the selling fee, minus the cost to grade: the gain or loss if it comes back a 9" },
  psa_gem: { label: "PSA gem", title: "Share of PSA copies graded 10" },
  cgc_rates: { label: "CGC 10 / Pristine", title: "Share of CGC copies at any 10, and at Pristine 10" },
  psa_ev: { label: "PSA EV", title: "Expected profit from grading one raw copy with PSA, after fees (the set page's Grading (PSA) formula)" },
  cgc_ev: { label: "CGC EV", title: "Expected profit from grading one raw copy with CGC, after fees; Pristine 10s at their own price" },
  p10_at_sale: { label: "PSA 10 at sale", title: "The PSA 10 price on its release curve by the time a copy bought today is graded and sold" },
};
// "Tiering": the numbers to pick a tier by, in one click.
const TIERING_COLS: ColId[] = ["raw", "cost", "profit10", "result9", "psa_gem", "cgc_rates", "psa_ev", "cgc_ev", "low", "p10_at_sale"];
// Columns a click on the header sorts by (highest first, again for lowest).
const SORT_VALUE: Partial<Record<ColId, (it: WatchItem) => number | null | undefined>> = {
  raw: (it) => it.tiering?.raw_cents ?? it.play?.raw_cents,
  low: (it) => it.play?.exp_bottom_cents ?? it.play?.bottom_cents,
  psa10: (it) => it.psa10_cents,
  cgc10: (it) => it.cgc10_cents,
  score_psa: (it) => it.score_grade_psa,
  score_cgc: (it) => it.score_grade_cgc,
  cost: (it) => it.tiering?.cost_cents,
  profit10: (it) => it.tiering?.profit10_cents,
  result9: (it) => it.tiering?.result9_cents,
  psa_gem: (it) => it.tiering?.psa_gem_rate,
  cgc_rates: (it) => it.tiering?.cgc10_rate,
  psa_ev: (it) => it.tiering?.psa_ev_cents,
  cgc_ev: (it) => it.tiering?.cgc_ev_cents,
  p10_at_sale: (it) => it.tiering?.psa10_at_sale_cents,
};
const COL_META = (Object.keys(COLS) as ColId[]).map((id) => ({ id, label: COLS[id].label, title: COLS[id].title }));
const TAB_COLS: Record<Tab, ColId[]> = {
  "": ["raw", "low", "to_low", "score_psa", "score_cgc", "be_psa", "be_cgc", "psa10", "cgc10", "held_raw", "held_grade", "play"],
  raw_grade: ["raw", "low", "to_low", "score_psa", "score_cgc", "be_psa", "be_cgc", "grade_le", "psa10", "cgc10", "held_raw", "held_grade"],
  raw_invest: ["raw", "low", "to_low", "held_raw", "held_grade", "play"],
  cgc_10: ["play", "cgc10", "be_cgc", "held10"],
  psa_10: ["play", "psa10", "bid10", "held10"],
  regrade: ["play", "psa10", "cgc10", "held10"],
  none: ["play", "raw", "low", "held_raw"],
};

// Grading tiers from the 0-100 buy-raw-to-grade scores (the set pages' colors).
type TierFilter = "" | "A" | "B" | "C";
const tierOf = (s?: number): TierFilter => (s == null ? "" : s >= 70 ? "A" : s >= 50 ? "B" : "C");
const scoreBy = (it: WatchItem, by: "best" | "psa" | "cgc") =>
  by === "psa" ? it.score_grade_psa : by === "cgc" ? it.score_grade_cgc
    : it.score_grade_psa == null && it.score_grade_cgc == null ? undefined : Math.max(it.score_grade_psa ?? 0, it.score_grade_cgc ?? 0);

function ScoreCell({ s }: { s?: number }) {
  if (s == null) return <span className="text-gray-600">—</span>;
  const cls = s >= 70 ? "bg-green-900/60 text-green-300" : s >= 50 ? "bg-amber-900/50 text-amber-300" : "bg-gray-800 text-gray-400";
  return <span title="Automatic grading score (0-100), not your own tier" className={`inline-block min-w-[2.75rem] text-center px-1 rounded font-mono font-semibold ${cls}`}>{tierOf(s)} {s}</span>;
}
const TAB_KEY = "watchlist.tab";
const loadTab = (): Tab => {
  try {
    const v = localStorage.getItem(TAB_KEY) ?? "";
    return (v in TAB_COLS ? v : "") as Tab;
  } catch {
    return "";
  }
};
const usd0 = (c: number) => `$${(c / 100).toLocaleString(undefined, { maximumFractionDigits: c >= 10000 ? 0 : 2 })}`;

// Grade later: the yearly figure, colored, with the working on hover and
// the difference from holding a raw copy under it.
function GradeLaterCell({ p }: { p?: PlaySummary }) {
  const g = p?.grade_later;
  if (!g || p?.projection_gradable == null) return <>—</>;
  const v = p.projection_gradable;
  const vsRaw = p.projection_raw != null ? v - p.projection_raw : undefined;
  const tip = [
    `Buy a gradable copy now: ${usd0(g.cost_cents)} (raw + sourcing premium)`,
    `In ${g.years} years: PSA 10 ${usd0(g.ten_then_cents)} (${yearly(g.ten_growth)}/yr), raw ${usd0(g.raw_then_cents)} (${yearly(g.raw_growth)}/yr)`,
    `Grade then: nets ${usd0(g.graded_cents)} after fees · sell raw then: ${usd0(g.sold_raw_cents)}`,
    `So ${g.then === "grade" ? "grade it" : "sell it raw"}: ${usd0(g.value_cents)}, ${yearly(v)}/yr`,
  ].join("\n");
  return (
    <span title={tip} className={v > 0.15 ? "text-green-400" : v < 0 ? "text-red-400" : "text-gray-200"}>
      {yearly(v)}
      {g.then === "sell_raw" && <span className="ml-1 text-[10px] text-gray-500">raw</span>}
      {vsRaw != null && Math.abs(vsRaw) >= 0.01 && <div className="text-[10px] text-gray-500">{vsRaw > 0 ? "+" : ""}{Math.round(vsRaw * 100)} pts vs raw</div>}
    </span>
  );
}

const yearly = (v?: number) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`);

// Tiering cells: "—" when it can't be worked out, the working on hover.
const sUsd = (c?: number | null) => (c == null ? "—" : `${c > 0 ? "+" : c < 0 ? "−" : ""}$${(Math.abs(c) / 100).toFixed(2)}`);
const rate = (v?: number | null) => (v == null ? "—" : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`);
const feeTxt = (t: Tiering) => `${Math.round(t.sell_fee_pct * 1000) / 10}%`;

function tieringTip(c: ColId, t?: Tiering): string | undefined {
  if (!t) return undefined;
  const cost = t.cost_cents != null ? `cost ${usd(t.cost_cents)} = raw ${usd(t.raw_cents)} + PSA fee ${usd(t.psa_fee_cents)} + shipping ${usd(t.psa_ship_cents)}` : "no raw price or PSA fee";
  switch (c) {
    case "cost": return cost;
    case "profit10": return `PSA 10 ${usd(t.psa10_cents)} × (1 − ${feeTxt(t)} selling fee) − ${cost}`;
    case "result9": return `PSA 9 ${usd(t.psa9_cents)} × (1 − ${feeTxt(t)} selling fee) − ${cost}`;
    case "psa_gem": return t.psa_gem_rate == null ? "No PSA population" : `PSA 10s ${rate(t.psa_gem_rate)} of graded copies${t.psa9_rate != null ? ` · 9s ${rate(t.psa9_rate)}` : ""}`;
    case "cgc_rates": return t.cgc10_rate == null ? "No CGC population" : `Any CGC 10 ${rate(t.cgc10_rate)} · Pristine ${rate(t.pristine_rate)}`;
    case "psa_ev": return t.psa_ev_cents == null ? "Needs the raw and PSA 10 prices and the PSA gem rate"
      : `(${rate(t.psa_gem_rate)} × PSA 10 ${usd(t.psa10_cents)} + ${rate(t.psa9_rate ?? 0)} × PSA 9 ${usd(t.psa9_cents)} + the rest at raw ${usd(t.raw_cents)}) × (1 − ${feeTxt(t)}) − ${cost}`;
    case "cgc_ev": return t.cgc_ev_cents == null ? "Needs the raw and CGC 10 prices and the CGC population"
      : `(Pristine ${rate(t.pristine_rate)} × ${usd(t.pristine_cents ?? t.cgc10_cents)} + other 10s × CGC 10 ${usd(t.cgc10_cents)} + the rest at raw) × (1 − ${feeTxt(t)}) − cost ${usd(t.cgc_cost_cents)} (raw + CGC fee ${usd(t.cgc_fee_cents)} + shipping ${usd(t.cgc_ship_cents)})`;
    case "p10_at_sale": return t.psa10_at_sale_cents == null ? "No release curve for this card"
      : `PSA 10 ${usd(t.psa10_cents)} moved ${t.ten_drift != null ? `${t.ten_drift > 0 ? "+" : ""}${Math.round(t.ten_drift * 100)}%` : ""} on its release curve over ${t.sale_days} days (PSA turnaround + selling)`;
  }
  return undefined;
}

const signCls = (v?: number | null) => (v == null ? "text-gray-600" : v > 0 ? "text-green-400" : v < 0 ? "text-red-400" : "text-gray-200");

function cell(c: ColId, it: WatchItem, p: PlaySummary | undefined) {
  const over = (be?: number) => p?.raw_cents != null && be != null && p.raw_cents >= be;
  switch (c) {
    case "play":
      return (
        <td key={c} className="py-1.5 pr-2 max-w-xs">
          {p && <span className={`px-1 rounded border text-[10px] mr-1 ${STANCE[p.stance].cls}`}>{STANCE[p.stance].label}</span>}
          <span className="text-gray-400 print:text-black">{p?.headline}</span>
        </td>
      );
    case "raw":
      return (
        <td key={c} className="py-1.5 pr-2 text-right">
          {usd(p?.raw_cents)}
          {p && <div className="text-[10px]"><ReleaseVs f={{ ...p, bottom_cents: p.exp_bottom_cents }} /></div>}
        </td>
      );
    case "low": return <td key={c} className="py-1.5 pr-2 text-right">{usd(p?.exp_bottom_cents ?? p?.bottom_cents)}</td>;
    case "to_low": return <td key={c} className="py-1.5 pr-2 text-right"><ToLow p={p} /></td>;
    case "grade_le": return <td key={c} className="py-1.5 pr-2 text-right font-medium">{usd(p?.target_cents)}</td>;
    case "be": return <td key={c} className={`py-1.5 pr-2 text-right ${over(p?.break_even_cents) ? "text-red-400" : ""}`}>{usd(p?.break_even_cents)}</td>;
    case "be_psa": return <td key={c} className={`py-1.5 pr-2 text-right ${over(p?.break_even_psa_cents) ? "text-red-400" : ""}`}>{usd(p?.break_even_psa_cents)}</td>;
    case "be_cgc": return <td key={c} className={`py-1.5 pr-2 text-right ${over(p?.break_even_cgc_cents) ? "text-red-400" : ""}`}>{usd(p?.break_even_cgc_cents)}</td>;
    case "psa10": return <td key={c} className="py-1.5 pr-2 text-right">{usd(it.psa10_cents)}</td>;
    case "cgc10": return (
      <td key={c} className="py-1.5 pr-2 text-right">
        {usd(it.cgc10_cents)}
        {it.pristine_cents != null && <div className="text-[10px] text-gray-500" title="CGC Pristine 10">P {usd(it.pristine_cents)}</div>}
      </td>
    );
    case "score_psa": return <td key={c} className="py-1.5 pr-2 text-right"><ScoreCell s={it.score_grade_psa} /></td>;
    case "score_cgc": return <td key={c} className="py-1.5 pr-2 text-right"><ScoreCell s={it.score_grade_cgc} /></td>;
    case "bid10": return <td key={c} className="py-1.5 pr-2 text-right">{usd(p?.bid_cents)}</td>;
    case "held10": return <td key={c} className="py-1.5 pr-2 text-right">{yearly(p?.projection)}</td>;
    case "held_raw": return <td key={c} className="py-1.5 pr-2 text-right">{yearly(p?.projection_raw)}</td>;
    case "held_grade": return <td key={c} className="py-1.5 pr-2 text-right"><GradeLaterCell p={p} /></td>;
    case "cost": return <td key={c} className="py-1.5 pr-2 text-right" title={tieringTip(c, it.tiering)}>{usd(it.tiering?.cost_cents)}</td>;
    case "profit10": return <td key={c} className={`py-1.5 pr-2 text-right ${signCls(it.tiering?.profit10_cents)}`} title={tieringTip(c, it.tiering)}>{sUsd(it.tiering?.profit10_cents)}</td>;
    case "result9": return <td key={c} className={`py-1.5 pr-2 text-right ${signCls(it.tiering?.result9_cents)}`} title={tieringTip(c, it.tiering)}>{sUsd(it.tiering?.result9_cents)}</td>;
    case "psa_gem": return <td key={c} className="py-1.5 pr-2 text-right" title={tieringTip(c, it.tiering)}>{rate(it.tiering?.psa_gem_rate)}</td>;
    case "cgc_rates": return (
      <td key={c} className="py-1.5 pr-2 text-right" title={tieringTip(c, it.tiering)}>
        {rate(it.tiering?.cgc10_rate)}
        {it.tiering?.cgc10_rate != null && <div className="text-[10px] text-gray-500">P {rate(it.tiering?.pristine_rate)}</div>}
      </td>
    );
    case "psa_ev": return (
      <td key={c} className={`py-1.5 pr-2 text-right ${signCls(it.tiering?.psa_ev_cents)}`} title={tieringTip(c, it.tiering)}>
        {sUsd(it.tiering?.psa_ev_cents)}
        {it.tiering?.psa_roi != null && <div className="text-[10px] text-gray-500">{yearly(it.tiering.psa_roi)}</div>}
      </td>
    );
    case "cgc_ev": return (
      <td key={c} className={`py-1.5 pr-2 text-right ${signCls(it.tiering?.cgc_ev_cents)}`} title={tieringTip(c, it.tiering)}>
        {sUsd(it.tiering?.cgc_ev_cents)}
        {it.tiering?.cgc_roi != null && <div className="text-[10px] text-gray-500">{yearly(it.tiering.cgc_roi)}</div>}
      </td>
    );
    case "p10_at_sale": return <td key={c} className="py-1.5 pr-2 text-right" title={tieringTip(c, it.tiering)}>{usd(it.tiering?.psa10_at_sale_cents)}</td>;
  }
}

// Phil's own tier for a card: S–D or none. Labelled "Tier" so it's never
// confused with the automatic grading score.
const TIER_CLS: Record<WatchTier, string> = {
  S: "bg-fuchsia-900/60 text-fuchsia-200 border-fuchsia-700/60",
  A: "bg-emerald-900/50 text-emerald-200 border-emerald-700/60",
  B: "bg-sky-900/50 text-sky-200 border-sky-700/60",
  C: "bg-amber-900/40 text-amber-200 border-amber-700/60",
  D: "bg-gray-800 text-gray-300 border-gray-600",
};

function TierSelect({ tier, onChange, disabled }: { tier?: WatchTier | null; onChange: (t: WatchTier | null) => void; disabled?: boolean }) {
  const t = tier ?? null;
  return (
    <label className="inline-flex items-center gap-1 text-[11px] text-gray-500 print:hidden" title="Your own tier (S best … D), separate from the automatic grading score">
      Tier
      <select value={t ?? ""} disabled={disabled} onChange={(e) => onChange((e.target.value || null) as WatchTier | null)}
        className={`rounded border px-1 py-0 text-[11px] font-semibold ${t ? TIER_CLS[t] : "bg-gray-950 border-gray-700 text-gray-400"}`}>
        <option value="">none</option>
        {WATCH_TIERS.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </label>
  );
}

const ORDER_KEY = "watchlist.order";
const loadOrder = (): "tier" | "set" => {
  try {
    return localStorage.getItem(ORDER_KEY) === "set" ? "set" : "tier";
  } catch {
    return "tier";
  }
};

// The buy list, by set: each card's buy targets, and (click the row) the
// live listings under them, which can be set aside with a reason or noted.
// Prints cleanly (Ctrl+P / the Print button); open cards print their listings.
function WatchCards() {
  const session = useSession();
  const presets = usePresets();
  const [items, setItems] = useState<WatchItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [intent, setIntent] = useState<WatchIntent | "">("");
  const [target, setTargetState] = useState<Tab>(loadTab);
  const [unpricedOnly, setUnpricedOnly] = useState(false);
  const [tier, setTier] = useState<TierFilter>("");
  const [tierBy, setTierBy] = useState<"best" | "psa" | "cgc">("best");
  const [history, setHistory] = useState(false);
  const [preset, setPreset] = useState("");
  const [setCode, setSetCode] = useState("");
  const [onlyHits, setOnlyHits] = useState(false);
  const [q, setQ] = useState("");
  const [drawer, setDrawer] = useState<string | null>(null); // display_key whose strategies are open
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [filters, setFiltersState] = useState<HitFilters>(loadHitFilters);
  const [showPassed, setShowPassed] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set()); // set aside, save in flight
  const [undo, setUndo] = useState<{ key: string; displayKey: string; title: string; source: string; listing_id: string } | null>(null);
  const [hitErr, setHitErr] = useState<Record<string, string>>({});
  const [viewer, setViewer] = useState<{ displayKey: string; title: string; hits: CardHit[]; start: number } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeErr, setRemoveErr] = useState<{ key: string; msg: string } | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  const [bulkResult, setBulkResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [order, setOrderState] = useState<"tier" | "set">(loadOrder);
  const [tierPick, setTierPick] = useState<Set<TierKey>>(new Set());
  const [sortCol, setSortCol] = useState<{ id: ColId; dir: "desc" | "asc" } | null>(null);
  const [tierErr, setTierErr] = useState<{ key: string; msg: string } | null>(null);
  const [bulkTier, setBulkTier] = useState<WatchTier | "">("");

  const load = useCallback(() => {
    fetchWatchlist(false, showPassed).then((r) => { setItems(r.items); setHidden(new Set()); }).catch((e: Error) => setError(e.message));
  }, [showPassed]);
  useEffect(() => {
    if (session) load();
  }, [session, load]);

  // Run one action on every selected card, one at a time; a failure doesn't
  // stop the rest. The confirm says when some selected cards aren't shown by
  // the current filters (selected before a filter changed).
  const runBulk = async (doing: string, done: string, note: string, act: (key: string) => Promise<unknown>) => {
    const list = [...picked];
    const shownKeys = new Set(filtered.map((i) => i.display_key));
    const hidden = list.filter((k) => !shownKeys.has(k)).length;
    const verb = doing === "Removing" ? "Remove" : "Clear strategies on";
    if (!window.confirm(`${verb} ${list.length} cards${hidden ? ` (${hidden} not shown by the current filters)` : ""}? ${note}`)) return;
    setBulkRunning(true);
    setBulkResult(null);
    const failed: string[] = [];
    for (let i = 0; i < list.length; i++) {
      setBulkProgress(`${doing} ${i + 1} / ${list.length}…`);
      try {
        await act(list[i]);
      } catch {
        failed.push(items?.find((it) => it.display_key === list[i])?.name ?? list[i]);
      }
    }
    watchChanged();
    setPicked(new Set());
    load();
    setBulkRunning(false);
    setBulkProgress(null);
    setBulkResult(failed.length === 0
      ? { ok: true, text: `${done} ${list.length}` }
      : { ok: false, text: `${done} ${list.length - failed.length}; ${failed.length} failed: ${failed.join(", ")}` });
  };

  // Targets a card keeps under the target / strategy filters.
  const shownTargets = useCallback((it: WatchItem): WatchTarget[] => {
    let ts = it.targets_detail ?? [];
    if (target && target !== "none") ts = ts.filter((t) => t.target === target);
    if (unpricedOnly) ts = ts.filter((t) => t.max_cents == null);
    if (preset) ts = ts.filter((t) => (preset === "custom" ? !t.preset : t.preset === preset));
    return ts;
  }, [target, preset, unpricedOnly]);

  const preTier = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items ?? []).filter((it) => {
      if (intent && it.intent !== intent) return false;
      if (setCode && it.set_code !== setCode) return false;
      if (tier && tierOf(scoreBy(it, tierBy)) !== tier) return false;
      if (needle && !`${it.name} ${it.number} ${it.set_name}`.toLowerCase().includes(needle)) return false;
      const all = it.targets_detail ?? [];
      if (target === "none") return all.length === 0;
      const ts = shownTargets(it);
      if ((target || preset || unpricedOnly) && ts.length === 0) return false;
      if (onlyHits && cardHits(ts, filters, false, hidden).length === 0) return false;
      return true;
    });
  }, [items, intent, setCode, q, target, preset, unpricedOnly, onlyHits, shownTargets, filters, hidden, tier, tierBy]);
  // Tier counts under the other filters; the tier chips then narrow it.
  const counts = useMemo(() => tierCounts(preTier), [preTier]);
  const filtered = useMemo(() => preTier.filter((it) => tierMatches(it.tier, tierPick)), [preTier, tierPick]);

  // By tier (default): S…D then none across every set, by set inside a
  // tier. By set: today's grouping. A clicked column sorts the list (by
  // set: inside each set), missing values last.
  const bySet = useMemo(() => {
    const get = sortCol ? SORT_VALUE[sortCol.id] : undefined;
    const sorted = get ? sortByValue(filtered, get, sortCol!.dir) : order === "tier" ? sortByTier(filtered) : filtered;
    const m = new Map<string, { name: string; code: string; items: WatchItem[] }>();
    for (const it of sorted) {
      const k = order === "set" ? it.set_code : get ? "all" : tierKeyOf(it.tier);
      const name = order === "set" ? it.set_name : get ? "Every set" : k === "none" ? "No tier" : `Tier ${k}`;
      const g = m.get(k) ?? { name, code: order === "set" ? it.set_code : "", items: [] };
      g.items.push(it);
      m.set(k, g);
    }
    return [...m.values()];
  }, [filtered, order, sortCol]);

  // Each shown card's listings under the filters (set-aside ones too with
  // Show set-aside), and the live ones not set aside, for counts and Best hits.
  const hitsByCard = useMemo(() => {
    const m = new Map<string, { all: CardHit[]; live: CardHit[] }>();
    for (const it of filtered) {
      const all = cardHits(shownTargets(it), filters, showPassed, hidden);
      m.set(it.display_key, { all, live: all.filter((x) => x.h.review?.status !== "pass") });
    }
    return m;
  }, [filtered, shownTargets, filters, showPassed, hidden]);

  const best = useMemo(() => {
    const out: { it: WatchItem; ch: CardHit }[] = [];
    for (const it of filtered) for (const ch of hitsByCard.get(it.display_key)?.live ?? []) out.push({ it, ch });
    const total = out.length;
    return { total, top: out.sort((a, b) => b.ch.under - a.ch.under).slice(0, BEST_HITS) };
  }, [filtered, hitsByCard]);

  // Every listing shown under the filters (one per listing), for the bulk
  // pre-grade / AI check / refresh buttons.
  const shownHits = useMemo(() => {
    const m = new Map<string, TargetHit>();
    for (const v of hitsByCard.values()) for (const x of v.live) m.set(`${x.h.source}|${x.h.listing_id}`, x.h);
    return [...m.values()];
  }, [hitsByCard]);

  // Refreshed pre-grades come back as whole cards (odds, EV and profit from
  // one calculation) and replace the ones shown (collectibles-hq#76).
  const watchBoard = watchlistPath(false, showPassed);
  const mergeItems = useCallback((rows: unknown[]) => setItems((cur) => (cur ? mergeRows(cur, rows as WatchItem[], (i) => i.display_key) : cur)), []);
  useTabReturnRefresh(shownHits, watchBoard, mergeItems);

  const passedCount = useMemo(() => filtered.reduce((n, it) => n + shownTargets(it).reduce((s, t) => s + (t.passed_hits ?? 0), 0), 0), [filtered, shownTargets]);

  // The soonest-ending auction shown, for the clock's pace.
  const soonest = useMemo(() => {
    let min: number | null = null;
    for (const v of hitsByCard.values())
      for (const x of v.all)
        if (x.h.kind === "auction" && x.h.ends_at) {
          const t = new Date(x.h.ends_at).getTime();
          if (min == null || t < min) min = t;
        }
    return min;
  }, [hitsByCard]);
  const now = useNow(soonest);

  const sets = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of items ?? []) m.set(it.set_code, it.set_name);
    return [...m.entries()];
  }, [items]);
  const targetCount = (k: BuyTarget) => (items ?? []).filter((it) => it.targets?.includes(k)).length;

  // each tab starts with the columns that decide it; the Columns menu changes them (saved per tab)
  const colState = useColumns(`watchlist.cards.${target || "all"}`, COL_META, TAB_COLS[target]);
  const cols = colState.visible as ColId[];

  if (!session) return <p className="text-sm text-gray-400">Sign in with Google to see your watchlist.</p>;
  if (error) return <ErrorMsg msg={error} />;
  if (!items) return <Spinner />;

  const setFilters = (f: Partial<HitFilters>) => {
    const n = { ...filters, ...f };
    setFiltersState(n);
    saveHitFilters(n);
  };

  const setTarget = (t: Tab) => {
    setTargetState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      // not remembered; fine
    }
  };

  const setOrder = (o: "tier" | "set") => {
    setOrderState(o);
    try {
      localStorage.setItem(ORDER_KEY, o);
    } catch {
      // not remembered; fine
    }
  };

  const sortBy = (id: ColId) => {
    if (!SORT_VALUE[id]) return;
    setSortCol((cur) => (cur?.id !== id ? { id, dir: "desc" } : cur.dir === "desc" ? { id, dir: "asc" } : null));
  };

  // A card's tier shows at once; a failed save puts the old one back with the error.
  const changeTier = async (it: WatchItem, t: WatchTier | null) => {
    const before = it.tier ?? null;
    const put = (v: WatchTier | null) => setItems((list) => list?.map((x) => (x.display_key === it.display_key ? { ...x, tier: v } : x)) ?? list);
    put(t);
    setTierErr(null);
    try {
      const r = await setWatchTier([it.display_key], t);
      if (r.failed.length) throw new Error("not on the watchlist any more");
    } catch (e) {
      put(before);
      setTierErr({ key: it.display_key, msg: `Tier not saved: ${(e as Error).message}` });
    }
  };

  // Set (or clear) the tier on every selected card in one save; failures named.
  const applyBulkTier = async () => {
    const list = [...picked];
    const t = bulkTier || null;
    if (list.length === 0) return;
    setBulkRunning(true);
    setBulkResult(null);
    const name = (k: string) => items?.find((it) => it.display_key === k)?.name ?? k;
    try {
      const r = await setWatchTier(list, t);
      const failed = new Set(r.failed);
      setItems((cur) => cur?.map((x) => (picked.has(x.display_key) && !failed.has(x.display_key) ? { ...x, tier: t } : x)) ?? cur);
      setBulkResult(failed.size === 0
        ? { ok: true, text: `${t ? `Tier ${t} set on` : "Tier cleared on"} ${list.length}` }
        : { ok: false, text: `Tier set on ${list.length - failed.size}; ${failed.size} failed: ${[...failed].map(name).join(", ")}` });
    } catch (e) {
      setBulkResult({ ok: false, text: `Tier not saved on ${list.length}: ${list.map(name).join(", ")} (${(e as Error).message})` });
    } finally {
      setBulkRunning(false);
    }
  };

  const toggleExpanded = (k: string) => setExpanded((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });

  // Best hits: open the card and bring it into view.
  const showCard = (k: string) => {
    setExpanded((s) => new Set(s).add(k));
    requestAnimationFrame(() => document.getElementById(`watch-card-${k}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  // Set a listing aside: it leaves the list at once, with Undo for a few
  // seconds; a failed save puts it back with the error.
  const setAside = async (displayKey: string, ch: CardHit, reason: HitReason, note: string) => {
    const k = ch.key;
    setHidden((s) => new Set(s).add(k));
    setHitErr((m) => { const n = { ...m }; delete n[k]; return n; });
    const u = { key: k, displayKey, title: ch.h.title, source: ch.h.source, listing_id: ch.h.listing_id };
    setUndo(u);
    setTimeout(() => setUndo((cur) => (cur?.key === k ? null : cur)), UNDO_MS);
    try {
      await reviewHit({ source: ch.h.source, listing_id: ch.h.listing_id, display_key: displayKey, status: "pass", reason, note: note || undefined, price_cents: ch.h.all_in_cents });
      load();
    } catch (e) {
      setHidden((s) => { const n = new Set(s); n.delete(k); return n; });
      setUndo((cur) => (cur?.key === k ? null : cur));
      setHitErr((m) => ({ ...m, [k]: (e as Error).message }));
    }
  };

  const undoAside = async () => {
    if (!undo) return;
    const u = undo;
    setUndo(null);
    try {
      await clearHitReview(u.source, u.listing_id);
    } catch (e) {
      setHitErr((m) => ({ ...m, [u.key]: (e as Error).message }));
    }
    load();
  };

  const toggle = (k: string) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });

  // Not a hook: this runs after the early returns above, and hooks there
  // would change the hook count between renders (React throws).
  const removeCard = async (it: WatchItem) => {
    if (!window.confirm(`Remove ${it.name} from the watchlist? Its buy targets are removed too.`)) return;
    setRemoving(it.display_key);
    setRemoveErr(null);
    try {
      await unwatchCard(it.display_key);
      watchChanged();
      setPicked((s) => { const n = new Set(s); n.delete(it.display_key); return n; });
      load();
    } catch (e) {
      setRemoveErr({ key: it.display_key, msg: (e as Error).message });
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div className="space-y-5 print:space-y-3 print:text-black">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white print:text-black">Watchlist</h1>
          <p className="text-sm text-gray-500">
            {filtered.length} of {items.length} cards. Each card's buy targets say which grades to buy and at what price;
            hits are live listings at or under it (auction bids counted with the buyer's premium). Printed {new Date().toLocaleDateString()}.
          </p>
        </div>
        <button onClick={() => window.print()} className="px-3 py-1 rounded bg-indigo-600 text-white text-sm hover:bg-indigo-500 print:hidden">Print</button>
      </div>

      <WatchSuggestions onAccepted={load} />

      <div className="flex flex-wrap items-end gap-1 border-b border-gray-800 print:hidden">
        {([["", "All", items.length] as const, ...BUY_TARGETS.map((t) => [t.key, t.label, targetCount(t.key)] as const),
          ["none", "No targets", items.filter((it) => (it.targets_detail ?? []).length === 0).length] as const]).map(([k, label, n]) => (
          <button key={k || "all"} onClick={() => setTarget(k as Tab)} title={BUY_TARGETS.find((t) => t.key === k)?.hint}
            className={`px-3 py-1.5 text-sm rounded-t border-x border-t -mb-px ${target === k ? "border-gray-700 bg-gray-900 text-white" : "border-transparent text-gray-400 hover:text-gray-200"}`}>
            {label} <span className="text-xs text-gray-500">{n}</span>
          </button>
        ))}
        <span className="ml-auto pb-1"><ColumnPicker cols={colState} /></span>
      </div>
      <h2 className="hidden print:block text-sm font-semibold">{target ? (BUY_TARGETS.find((t) => t.key === target)?.label ?? "No targets") : "Every target"}</h2>

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <select value={preset} onChange={(e) => setPreset(e.target.value)} className={sel}>
          <option value="">Every strategy</option>
          {presets.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          <option value="custom">Custom (no preset)</option>
        </select>
        <select value={setCode} onChange={(e) => setSetCode(e.target.value)} className={sel}>
          <option value="">Every set</option>
          {sets.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
        </select>
        <select value={intent} onChange={(e) => setIntent(e.target.value as WatchIntent | "")} className={sel}>
          <option value="">Every intent</option>
          {(Object.keys(INTENT_LABEL) as WatchIntent[]).map((k) => <option key={k} value={k}>{INTENT_LABEL[k]}</option>)}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search cards" className={`${sel} w-44`} />
        <label className="flex items-center gap-1 text-sm text-gray-300">
          <input type="checkbox" className="accent-indigo-500" checked={onlyHits} onChange={(e) => setOnlyHits(e.target.checked)} /> Only cards with hits
        </label>
        <span className="flex items-center gap-1 text-sm text-gray-300" title="Automatic buy-raw-to-grade score band: A 70+, B 50-69, C under 50. Not your own tier">
          Grading score
          <select value={tier} onChange={(e) => setTier(e.target.value as TierFilter)} className={sel}>
            <option value="">Any</option>
            <option value="A">A (70+)</option>
            <option value="B">B (50-69)</option>
            <option value="C">C (under 50)</option>
          </select>
          <select value={tierBy} onChange={(e) => setTierBy(e.target.value as "best" | "psa" | "cgc")} className={sel} title="Which grader's score">
            <option value="best">better grader</option>
            <option value="psa">PSA</option>
            <option value="cgc">CGC</option>
          </select>
        </span>
        <label className="flex items-center gap-1 text-sm text-gray-300" title="Only strategies with no price rule (they never hit)">
          <input type="checkbox" className="accent-indigo-500" checked={unpricedOnly} onChange={(e) => setUnpricedOnly(e.target.checked)} /> Without a price
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm print:hidden">
        <span className="text-gray-400" title="Your own tier per card: S best … D">Tier</span>
        {TIER_KEYS.map((k) => {
          const on = tierPick.has(k);
          return (
            <button key={k} aria-pressed={on} title={k === "none" ? "Cards without a tier" : TIER_HINT[k]}
              onClick={() => setTierPick((cur) => { const n = new Set(cur); if (n.has(k)) n.delete(k); else n.add(k); return n; })}
              className={`px-2 py-0.5 rounded border text-xs ${on ? (k === "none" ? "border-indigo-500 bg-indigo-900/40 text-white" : TIER_CLS[k]) : "border-gray-700 text-gray-400 hover:text-gray-200"}`}>
              {k === "none" ? "No tier" : k} <span className="text-gray-500">{counts[k]}</span>
            </button>
          );
        })}
        {tierPick.size > 0 && <button onClick={() => setTierPick(new Set())} className="text-xs text-gray-500 hover:text-gray-300">clear</button>}
        <span className="ml-3 text-gray-400">Order</span>
        <Seg value={order} onChange={(o) => { setOrder(o); setSortCol(null); }} options={[["tier", "By tier"], ["set", "By set"]]} />
        {sortCol && (
          <span className="text-xs text-gray-400">sorted by {COLS[sortCol.id].label} {sortCol.dir === "desc" ? "↓" : "↑"}{" "}
            <button onClick={() => setSortCol(null)} className="text-indigo-300 hover:text-indigo-200">clear</button></span>
        )}
        <button onClick={() => colState.setVisible(TIERING_COLS)} title="Show the columns to choose a tier by: raw, cost to grade, profit on a 10, result on a 9, gem rates, EVs, expected low and PSA 10 at sale"
          className="ml-auto px-2 py-0.5 rounded border border-gray-700 text-xs text-gray-300 hover:text-white hover:border-indigo-500">Tiering columns</button>
      </div>

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <label className="flex items-center gap-1.5 text-sm text-gray-300 cursor-pointer select-none">
          <input
            type="checkbox"
            className="accent-indigo-500"
            checked={filtered.length > 0 && filtered.every((i) => picked.has(i.display_key))}
            onChange={(e) => {
              if (e.target.checked) setPicked(new Set(filtered.map((i) => i.display_key)));
              else setPicked(new Set());
            }}
          />
          {filtered.length > 0 && filtered.every((i) => picked.has(i.display_key)) ? "Clear selection" : `Select all ${filtered.length} shown`}
        </label>
      </div>

      <FilterActions hits={shownHits} onReload={load} board={watchBoard} onRows={mergeItems}
        label={target ? `the ${BUY_TARGETS.find((t) => t.key === target)?.label ?? "No targets"} tab` : "this view"} />

      <PresetBar keys={[...picked]} onClear={() => setPicked(new Set())} onApplied={load}
        extra={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <select value={bulkTier} onChange={(e) => setBulkTier(e.target.value as WatchTier | "")} className="bg-gray-950 border border-gray-700 rounded px-1 py-0.5 text-xs text-gray-200" title="Your own tier for the selected cards">
                <option value="">No tier</option>
                {WATCH_TIERS.map((x) => <option key={x} value={x}>Tier {x}</option>)}
              </select>
              <button disabled={picked.size === 0 || bulkRunning} onClick={applyBulkTier}
                className="text-xs px-2 py-1 rounded bg-indigo-700/70 text-indigo-100 hover:bg-indigo-700 border border-indigo-600/50 disabled:opacity-40 disabled:cursor-default">
                {bulkTier ? `Set tier ${bulkTier} on ${picked.size}` : `Clear tier on ${picked.size}`}
              </button>
            </span>
            <button
              disabled={picked.size === 0 || bulkRunning}
              onClick={() => runBulk("Removing", "Removed", "Their strategies are removed too.", unwatchCard)}
              className="text-xs px-2 py-1 rounded bg-red-800/60 text-red-200 hover:bg-red-800 border border-red-700/40 disabled:opacity-40 disabled:cursor-default"
            >
              Remove {picked.size} from watchlist
            </button>
            <button
              disabled={picked.size === 0 || bulkRunning}
              onClick={() => runBulk("Clearing", "Cleared strategies on", "Keeps the cards watched, with no strategies.", (k) => putTargets(k, []))}
              className="text-xs px-2 py-1 rounded bg-gray-800 text-gray-200 hover:bg-gray-700 border border-gray-700 disabled:opacity-40 disabled:cursor-default"
            >
              Clear strategies
            </button>
          </div>
        }
      />

      {bulkProgress && <div className="text-xs text-gray-400 print:hidden">{bulkProgress}</div>}
      {bulkResult && <div className={`text-xs print:hidden ${bulkResult.ok ? "text-green-300" : "text-amber-300"}`}>{bulkResult.text}</div>}

      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400 print:hidden">
        <span>Listings</span>
        <Seg value={filters.kind} onChange={(kind) => setFilters({ kind })} options={[["all", "All"], ["auction", "Auctions"], ["buy_now", "Buy Now"]]} />
        <Seg value={filters.source} onChange={(source) => setFilters({ source })} options={[["all", "All"], ["fanatics", "Fanatics"], ["ebay", "eBay"]]} />
        <label className="flex items-center gap-1 text-gray-300" title="Raw listings with a single photo: the back isn't shown">
          <input type="checkbox" className="accent-indigo-500" checked={filters.hideOnePhoto} onChange={(e) => setFilters({ hideOnePhoto: e.target.checked })} /> Hide 1-photo raw listings
        </label>
        <span className="ml-2">Sort</span>
        <select value={filters.sort} onChange={(e) => setFilters({ sort: e.target.value as HitFilters["sort"] })} className="bg-gray-950 border border-gray-700 rounded px-1.5 py-0.5 text-gray-200">
          <option value="under">Most under max</option>
          <option value="ending">Ending soonest</option>
          <option value="cheapest">Cheapest</option>
          <option value="ev">Adj. EV (pre-grade odds)</option>
        </select>
        <label className="flex items-center gap-1 text-gray-300 ml-2">
          <input type="checkbox" className="accent-indigo-500" checked={showPassed} onChange={(e) => setShowPassed(e.target.checked)} /> Show set-aside ({passedCount})
        </label>
        <button onClick={() => setHistory(true)} className="ml-2 px-2 py-0.5 rounded border border-gray-700 text-gray-300 hover:text-white"
          title="Everything you set aside, noted or marked interested: find a wrong call and change it">Review history</button>
      </div>

      <section className="rounded-lg border border-green-900/60 bg-gray-900 p-3 break-inside-avoid print:hidden">
        <h2 className="text-sm font-semibold text-green-300 mb-2">
          Best hits <span className="font-normal text-gray-500">{best.top.length} of {best.total} listings at or under a target price, most under first; click one to open its card</span>
        </h2>
        {best.top.length === 0 ? (
          <p className="text-xs text-gray-500">Nothing listed under your prices right now (with these filters). Targets without a price rule never hit; give them one.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {best.top.map(({ it, ch }) => (
              <button key={`${it.display_key}|${ch.key}`} onClick={() => showCard(it.display_key)}
                className="text-left rounded border border-gray-800 bg-gray-950 p-2 hover:border-indigo-500 flex gap-2 items-start">
                {ch.h.image_url || it.image_url
                  ? <img src={ch.h.image_url ?? cardThumb(it.image_url!)} alt="" loading="lazy" className="w-10 h-12 object-cover rounded-sm shrink-0 bg-gray-800" />
                  : <div className="w-10 h-12 rounded-sm shrink-0 bg-gray-800" />}
                <div className="min-w-0 text-[11px] leading-tight space-y-0.5">
                  <div className="text-xs font-medium text-gray-100 truncate">{it.name} <span className="text-gray-500 font-normal">#{it.number}</span></div>
                  <div className="text-gray-500">{ch.h.source === "fanatics" ? "Fanatics" : "eBay"} · {ch.h.kind === "auction" ? "auction" : "Buy Now"} · {ch.h.grade_key.toUpperCase()}</div>
                  <div className="text-gray-300 tabular-nums">{usd(ch.h.all_in_cents)} vs {usd(ch.h.max_cents)} · <span className="text-green-300">{Math.round(ch.under * 100)}% under</span></div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {items.length === 0 && <p className="text-sm text-gray-500">Star cards on a set page or a card page to add them, or tick several on a set page and apply a strategy.</p>}
      {bySet.map((g) => (
        <section key={g.code} className="rounded-lg border border-gray-800 bg-gray-900 p-3 break-inside-avoid print:border-gray-300 print:bg-white">
          <h2 className="text-sm font-semibold text-gray-100 print:text-black mb-2">
            {g.name} {g.code ? <span className="text-gray-500 font-mono text-xs">{g.code.replace(/^jp-/, "JP ").replace(/^cn-/, "CN ").toUpperCase()}</span>
              : <span className="text-gray-500 font-normal text-xs">{g.items.length} card{g.items.length === 1 ? "" : "s"}</span>}
          </h2>
          <div className="overflow-x-auto lg:overflow-visible">
          <table className="w-full text-xs tabular-nums">
            <thead className="text-gray-500">
              <tr>
                <th className="w-5 print:hidden sticky top-12 bg-gray-900 z-10 print:static">
                  <input type="checkbox" className="accent-indigo-500" title="Select this set's cards"
                    checked={g.items.every((it) => picked.has(it.display_key))}
                    onChange={(e) => setPicked((s) => {
                      const n = new Set(s);
                      g.items.forEach((it) => (e.target.checked ? n.add(it.display_key) : n.delete(it.display_key)));
                      return n;
                    })} />
                </th>
                <th className="text-left py-1 pr-2 font-medium sticky top-12 left-0 bg-gray-900 z-20 print:static" colSpan={2}>Card</th>
                <th className="text-left py-1 pr-2 font-medium sticky top-12 bg-gray-900 z-10 print:static">Buy targets</th>
                {cols.map((c) => (
                  <th key={c} title={`${COLS[c].title ?? COLS[c].label}${SORT_VALUE[c] ? " (click to sort; missing values last)" : ""}`}
                    onClick={() => sortBy(c)}
                    className={`${c === "play" ? "text-left" : "text-right"} py-1 pr-2 font-medium sticky top-12 bg-gray-900 z-10 print:static ${SORT_VALUE[c] ? "cursor-pointer hover:text-gray-200" : ""} ${sortCol?.id === c ? "text-indigo-300" : ""}`}>
                    {COLS[c].label}{sortCol?.id === c ? (sortCol.dir === "desc" ? " ↓" : " ↑") : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 print:divide-gray-200 text-gray-300 print:text-black">
              {g.items.map((it) => {
                const p = it.play;
                const ts = shownTargets(it);
                const ch = hitsByCard.get(it.display_key) ?? { all: [], live: [] };
                const open = expanded.has(it.display_key);
                return (
                  <Fragment key={it.display_key}>
                    <tr id={`watch-card-${it.display_key}`} className={`align-top cursor-pointer scroll-mt-14 ${open ? "bg-gray-800/40" : "hover:bg-gray-800/20"}`}
                      onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button,input,select,label,textarea")) toggleExpanded(it.display_key); }}
                      title={open ? "Click to hide its listings" : "Click to show its listings"}>
                      <td className="py-1.5 print:hidden">
                        <input type="checkbox" className="accent-indigo-500" checked={picked.has(it.display_key)} onChange={() => toggle(it.display_key)} />
                      </td>
                      <td className="py-1.5 pr-2 w-9 sticky left-0 bg-gray-900 z-10 print:static">
                        {it.image_url && <img src={cardThumb(it.image_url)} alt="" className="w-8 h-11 object-cover rounded-sm print:hidden" loading="lazy" />}
                      </td>
                      <td className="py-1.5 pr-2 sticky left-9 bg-gray-900 z-10 print:static">
                        <span className="text-gray-500 mr-1 print:hidden">{open ? "▾" : "▸"}</span>
                        <Link to={`/cards/${encodeURIComponent(it.display_key)}`} className="text-gray-100 hover:text-indigo-300 print:text-black">{it.name}</Link>
                        <div className="text-gray-500">#{it.number} · {INTENT_LABEL[it.intent]}{order === "tier" || sortCol ? <> · {it.set_name}</> : null}</div>
                        <div className="mt-0.5 flex items-center gap-2">
                          <TierSelect tier={it.tier} onChange={(t) => changeTier(it, t)} />
                          {it.tier && <span className={`hidden print:inline px-1 rounded border text-[10px] ${TIER_CLS[it.tier]}`}>Tier {it.tier}</span>}
                        </div>
                        {tierErr?.key === it.display_key && <div className="text-red-400 text-[11px]">{tierErr.msg}</div>}
                        {target === "raw_grade" && (
                          <a href={gradingIntakeUrl({ display_key: it.display_key, name: it.name, number: it.number, set_name: it.set_name, set_code: it.set_code, image_url: it.image_url })}
                            target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                            className="text-[11px] text-indigo-300 hover:text-indigo-200 print:hidden" title="Add a photographed graded copy of this card to the centering backtest (grading app)">
                            Add graded copy →
                          </a>
                        )}
                        <div className="mt-0.5"><CardPrepButtons displayKey={it.display_key} /></div>
                        {it.note && <div className="text-gray-400 italic">{it.note}</div>}
                      </td>
                      <td className="py-1.5 pr-2 min-w-[16rem]">
                        {ts.length === 0 && <span className="text-gray-600">Watching only</span>}
                        <div className="flex flex-wrap items-center gap-1">
                          {ts.map((t) => (
                            <span key={t.target}
                              title={t.gate ? `Paused: ${t.gate}` : `${t.rule_text}${t.buy_all ? " · every copy" : ""}${t.channels !== "any" ? ` · ${t.channels === "auction" ? "auctions only" : "Buy Now only"}` : ""}`}
                              className={`px-1.5 py-0.5 rounded border text-[11px] print:border-gray-400 print:text-black ${t.gate ? "border-amber-700/60 bg-amber-950/40 text-amber-200" : "border-gray-700 bg-gray-950 text-gray-200"}`}>
                              {TARGET_LABEL[t.target]}{" "}
                              {t.gate ? <span>paused</span> : t.max_cents != null ? <span className="text-yellow-300/90 print:text-black">≤ {usd(t.max_cents)}</span> : <span className="text-gray-500">no price</span>}
                            </span>
                          ))}
                          {ts.length > 0 && (
                            <span className={`px-1 rounded text-[10px] ${ch.live.length > 0 ? "bg-green-900/60 text-green-300" : "bg-gray-800 text-gray-500"} print:border print:border-gray-400 print:text-black`}>
                              {ch.live.length} listing{ch.live.length === 1 ? "" : "s"}
                            </span>
                          )}
                        </div>
                        <button onClick={() => setDrawer(it.display_key)}
                          className="text-[11px] text-indigo-300 hover:text-indigo-200 print:hidden">
                          Edit strategies
                        </button>
                        <button onClick={async () => {
                            setRemoveErr(null);
                            try { await setHunting([it.display_key], !it.hunting); load(); }
                            catch (e) { setRemoveErr({ key: it.display_key, msg: (e as Error).message }); }
                          }}
                          title={it.hunting ? "Actively hunting: on the Hunting board, searched and pre-graded first. Click to stop." : "Hunt it: every copy on the Hunting board, searched and pre-graded first"}
                          className={`ml-2 text-xs print:hidden ${it.hunting ? "text-amber-300 hover:text-amber-200" : "text-gray-500 hover:text-amber-300"}`}>
                          {it.hunting ? "Hunting" : "Hunt"}
                        </button>
                        <button onClick={() => removeCard(it)}
                          disabled={removing === it.display_key}
                          className="ml-2 text-xs text-gray-500 hover:text-red-400 print:hidden">
                          Remove
                        </button>
                        {removeErr?.key === it.display_key && (
                          <div className="text-red-400 text-[11px] mt-1">{removeErr.msg}</div>
                        )}
                      </td>
                      {cols.map((c) => cell(c, it, p))}
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={4 + cols.length} className="pb-2 pl-6">
                          <div className="rounded border border-gray-800 bg-gray-950/60 px-3 py-1 print:border-gray-300 print:bg-white">
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-gray-500">
                              <span>{ch.live.length} listing{ch.live.length === 1 ? "" : "s"} at or under a target price{ch.all.length > ch.live.length ? `, ${ch.all.length - ch.live.length} set aside` : ""}</span>
                              <button onClick={() => setDrawer(it.display_key)} className="text-indigo-300 hover:text-indigo-200 print:hidden">Edit strategies</button>
                            </div>
                            {undo?.displayKey === it.display_key && (
                              <div className="text-[11px] text-amber-200/90 py-1 print:hidden">
                                Set aside: <span className="text-gray-400">{undo.title}</span>{" "}
                                <button onClick={undoAside} className="underline hover:text-white">Undo</button>
                              </div>
                            )}
                            {ch.all.length > 0 && (
                              <div className={`grid gap-3 ${filters.kind === "all" ? "md:grid-cols-2" : ""}`}>
                                {([["buy_now", "Buy Now"], ["auction", "Auctions"]] as const)
                                  .filter(([k]) => filters.kind === "all" || filters.kind === k)
                                  .map(([k, label]) => {
                                    const part = sortHits(ch.all.filter((x) => x.h.kind === k), filters.sort);
                                    return (
                                      <div key={k} className="min-w-0">
                                        <div className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide pt-1">{label} ({part.length})</div>
                                        <div className="divide-y divide-gray-800 print:divide-gray-200">
                                          {part.map((x) => (
                                            <HitRow key={x.key} ch={x} displayKey={it.display_key} now={now} error={hitErr[x.key]}
                                              onOpen={() => {
                                                // The viewer walks the card's listings as shown: Buy Nows, then auctions.
                                                const order = (["buy_now", "auction"] as const).filter((kk) => filters.kind === "all" || filters.kind === kk)
                                                  .flatMap((kk) => sortHits(ch.all.filter((y) => y.h.kind === kk), filters.sort));
                                                setViewer({ displayKey: it.display_key, title: `${it.name} #${it.number}`, hits: order, start: Math.max(0, order.findIndex((y) => y.key === x.key)) });
                                              }}
                                              onSetAside={(c, reason, note) => setAside(it.display_key, c, reason, note)} onChanged={load} />
                                          ))}
                                        </div>
                                        {part.length === 0 && <p className="text-xs text-gray-600 py-2">None right now.</p>}
                                      </div>
                                    );
                                  })}
                              </div>
                            )}
                            {ch.all.length === 0 && (
                              <p className="text-xs text-gray-500 py-2">
                                {ts.length === 0 ? "No strategies yet: add one to see listings." : "Nothing listed under its prices right now (with these filters)."}
                              </p>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          </div>
        </section>
      ))}

      {drawer && (() => {
        const it = items.find((x) => x.display_key === drawer);
        if (!it) return null;
        return (
          <Drawer onClose={() => setDrawer(null)} title={
            <div className="flex gap-3 items-start">
              {it.image_url && <img src={cardThumb(it.image_url)} alt="" className="w-12 h-16 object-cover rounded-sm" />}
              <div>
                <Link to={`/cards/${encodeURIComponent(it.display_key)}`} className="text-sm font-semibold text-gray-100 hover:text-indigo-300">{it.name}</Link>
                <div className="text-xs text-gray-500">#{it.number} · {it.set_name}</div>
              </div>
            </div>
          }>
            <TargetEditor key={it.display_key} displayKey={it.display_key} initial={it.targets_detail ?? []}
              onSaved={() => { setExpanded((s) => new Set(s).add(it.display_key)); load(); }} onClose={() => setDrawer(null)} />
          </Drawer>
        );
      })()}
      {viewer && (
        <Reviewer key={viewer.displayKey} title={viewer.title} hits={viewer.hits} start={viewer.start} displayKey={viewer.displayKey} now={now}
          onClose={() => setViewer(null)} onChanged={load}
          onNotInterested={(c) => setAside(viewer.displayKey, c, "not_interested", "")} />
      )}
      {history && (
        <Drawer onClose={() => { setHistory(false); load(); }} title={<h2 className="text-sm font-semibold text-gray-100">Review history</h2>}>
          <ReviewLog />
        </Drawer>
      )}
    </div>
  );
}

// Two views: the cards (targets and hits) and, per tracked consigner, their
// listings of watchlist cards costed with combined shipping.
export default function WatchlistPage() {
  const [params, setParams] = useSearchParams();
  const outlineConfirms = useRef(0); // a run confirmed something: the boards rebuild once on Stop
  const v = params.get("view");
  const view = v === "consigners" || v === "bought" || v === "board" || v === "bids" || v === "finds" || v === "cc" || v === "hunting" || v === "outlines" || v === "profit" ? v : "cards";
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v); else n.delete(k);
    setParams(n, { replace: true });
  };
  // The board this view shows, for its data age; Reload remounts the view.
  const [reloadTick, setReloadTick] = useState(0);
  const sub = params.get("sub") ?? "";
  const agePath =
    view === "hunting" ? "/v1/admin/watchlist/hunting"
    : view === "consigners" ? (sub === "hunt" ? "/v1/admin/watchlist/hunt" : "/v1/admin/watchlist/consigners")
    : view === "board" ? (params.get("copies") === "graded" ? "/v1/admin/watchlist/regrade" : "/v1/admin/watchlist/board")
    : view === "cc" ? (sub === "regrade" ? "/v1/admin/watchlist/cc-regrade" : "/v1/admin/watchlist/cc-tens")
    : view === "bids" ? "/v1/admin/watch-hits/bids"
    : view === "bought" ? "/v1/admin/grade-odds/bought"
    : view === "outlines" ? ""
    : view === "profit" ? "/v1/admin/grade-profit?payout=cash&ship=single"
    : "/v1/admin/watchlist";
  return (
    <div className="space-y-4" key={reloadTick}>
      {agePath && <BoardAge path={agePath} onReload={() => setReloadTick((t) => t + 1)} className="float-right" />}
      <div className="inline-flex rounded border border-gray-700 overflow-hidden text-sm print:hidden" role="group" aria-label="Watchlist view">
        {([["cards", "Cards"], ["hunting", "Hunting"], ["consigners", "By consigner"], ["finds", "Raw finds"], ["board", "Consigner board"], ["cc", "Collector Crypt"], ["bids", "Bids & results"], ["bought", "Bought to grade"], ["profit", "Profit per copy"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => set("view", k === "cards" ? "" : k)} aria-pressed={view === k}
            className={`px-3 py-1 ${view === k ? "bg-indigo-700 text-white" : "bg-gray-900 text-gray-400 hover:text-gray-200"}`}>{l}</button>
        ))}
      </div>
      {view !== "outlines" && (
        <OutlineLaunch onStart={(mode, order) => {
          const n = new URLSearchParams(params);
          n.set("view", "outlines"); n.set("mode", mode); n.set("order", order); n.set("back", view === "cards" ? "" : view);
          setParams(n);
        }} />
      )}
      {view === "outlines" ? (() => {
        const order = (["newest", "ending", "price"].includes(params.get("order") ?? "") ? params.get("order") : "newest") as OutlineOrder;
        const stop = () => {
          if (outlineConfirms.current > 0) { outlineConfirms.current = 0; void outlineRunDone().catch(() => {}); }
          const n = new URLSearchParams(params);
          const back = n.get("back") ?? "";
          ["mode", "order", "back"].forEach((k) => n.delete(k));
          if (back) n.set("view", back); else n.delete("view");
          setParams(n);
        };
        const counted = () => { outlineConfirms.current++; };
        return params.get("mode") === "grid" ? <OutlineGrid order={order} onStop={stop} onConfirmed={counted} /> : <OutlineRun order={order} onStop={stop} onConfirmed={counted} />;
      })() : view === "profit" ? (
        <>
          <h1 className="text-xl font-semibold text-white">Profit per graded copy</h1>
          <GradeProfitPanel />
        </>
      ) : view === "hunting" ? (
        <>
          <h1 className="text-xl font-semibold text-white">Hunting</h1>
          <HuntingBoard />
        </>
      ) : view === "cc" ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-white">Collector Crypt</h1>
            <div className="inline-flex rounded border border-gray-700 overflow-hidden text-sm" role="group" aria-label="Language">
              {([["", "English"], ["ja", "Japanese"], ["all", "All"]] as const).map(([k, l]) => (
                <button key={k || "en"} onClick={() => set("lang", k)} aria-pressed={(params.get("lang") ?? "") === k}
                  className={`px-3 py-1 ${(params.get("lang") ?? "") === k ? "bg-indigo-700 text-white" : "bg-gray-900 text-gray-400 hover:text-gray-200"}`}>{l}</button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-1 border-b border-gray-800 text-sm">
            {([["", "Cheap PSA 10s"], ["regrade", "Crack & regrade"]] as const).map(([k, l]) => (
              <button key={k || "tens"} onClick={() => set("sub", k)}
                className={`px-3 py-1.5 -mb-px border-b-2 ${(params.get("sub") ?? "") === k ? "border-indigo-500 text-white" : "border-transparent text-gray-400 hover:text-gray-200"}`}>{l}</button>
            ))}
          </div>
          {params.get("sub") === "regrade"
            ? <RegradeBoard market="cc" lang={(params.get("lang") || "en") as CCLang} seller="" setSeller={() => {}} />
            : <CCTens lang={(params.get("lang") || "en") as CCLang} />}
        </>
      ) : view === "finds" ? (
        <>
          <h1 className="text-xl font-semibold text-white">Raw finds</h1>
          <RawFinds />
        </>
      ) : view === "bids" ? (
        <>
          <h1 className="text-xl font-semibold text-white">Bids &amp; results</h1>
          <BidsResults />
        </>
      ) : view === "board" ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-white">Consigner board</h1>
            <div className="inline-flex rounded border border-gray-700 overflow-hidden text-sm" role="group" aria-label="Raw or graded">
              {([["", "Raw"], ["graded", "Graded"], ["trusted", "Trusted sellers"]] as const).map(([k, l]) => (
                <button key={k || "raw"} onClick={() => set("copies", k)} aria-pressed={(params.get("copies") ?? "") === k}
                  className={`px-3 py-1 ${(params.get("copies") ?? "") === k ? "bg-indigo-700 text-white" : "bg-gray-900 text-gray-400 hover:text-gray-200"}`}>{l}</button>
              ))}
            </div>
          </div>
          {params.get("copies") === "graded"
            ? <RegradeBoard seller={params.get("seller") ?? ""} setSeller={(u) => set("seller", u)} />
            : params.get("copies") === "trusted"
              ? <ConsignerBoard key="trusted" kind="trusted" seller={params.get("seller") ?? ""} setSeller={(u) => set("seller", u)} />
              : <ConsignerBoard key="consigners" seller={params.get("seller") ?? ""} setSeller={(u) => set("seller", u)} />}
        </>
      ) : view === "bought" ? (
        <>
          <h1 className="text-xl font-semibold text-white">Bought to grade</h1>
          <BoughtToGrade />
        </>
      ) : view === "cards" ? <WatchCards /> : (
        <>
          <h1 className="text-xl font-semibold text-white">Watchlist by consigner</h1>
          <div className="flex flex-wrap items-end gap-1 border-b border-gray-800 text-sm print:hidden">
            {([["", "Watchlist cards"], ["hunt", "Hunt list"]] as const).map(([k, l]) => (
              <button key={k || "cards"} onClick={() => set("sub", k)}
                className={`px-3 py-1.5 -mb-px border-b-2 ${(params.get("sub") ?? "") === k ? "border-indigo-500 text-white" : "border-transparent text-gray-400 hover:text-gray-200"}`}>{l}</button>
            ))}
          </div>
          {params.get("sub") === "hunt"
            ? <HuntListings seller={params.get("seller") ?? ""} setSeller={(u) => set("seller", u)} />
            : <ConsignerWatch seller={params.get("seller") ?? ""} setSeller={(u) => set("seller", u)} />}
        </>
      )}
    </div>
  );
}
