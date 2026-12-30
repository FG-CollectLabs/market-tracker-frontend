import { AIReady, AutoMore, CheckAll, ChainCheck } from "./BoardTools";
import { OutlineFilter, OutlineScope, outlineMatches, type OutlineFilterValue } from "./OutlineCheck";
import { useOddsRefreshing } from "../lib/useOddsReload";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { BoardRowsContext, type BoardRowsValue } from "./BoardRows";
import RefreshAllOdds from "./RefreshAllOdds";
import Psa10GapReport from "./Psa10GapReport";
import { mergeRows, setRowState, type RowState, type RowStates } from "../lib/rowRefresh";
import { useTabReturnRefresh } from "../lib/useTabReturnRefresh";
import { consignerBoardPath, fetchConsignerBoard, fetchSellerPage, putTrustedSeller, startSellerSweep, type HuntListing, type HuntListingsReport, type TrustedSeller, type ValueSource } from "../lib/api";
import { MiniSpinner, Spinner, ErrorMsg } from "./Spinner";
import { ShowFilter, countShows, showOf, type Show } from "./ActionCell";
import type { HitReview } from "../lib/api";
import { useColumns } from "../lib/useColumns";
import ColumnPicker, { FROZEN_BOX, FROZEN_HEAD } from "./ColumnPicker";
import { LISTING_COLS, ListingHead, ListingRow, reviewFlags } from "./ListingColumns";
import { InspectPhotosButton, usePIStatus } from "./PhotoInspection";
import { keyOf, matchesVerdict, sortByVerdict, VERDICT_FILTERS, type VerdictFilter } from "../lib/photoInspection";

// Consigner board: every raw copy the tracked consigners have listed of a
// tracked card, hunt list or not. For gradable gems of cards you aren't
// buying yet (near their expected low?) and gradable copies of cards well
// past their buy window, bought from consigners you're already ordering from.
// Auctions soonest first, grouped by the day they end, for a daily review.

const PAGE = 150;
import { defaultSort, isRocSort, loadLimit, rocFilter, saveLimit, sortRows, type Limit, type RocSort } from "../lib/returnOnCash";
import { loadProfitPrefs, saveProfitPrefs } from "../lib/gradeProfit";
import type { Route } from "../lib/api";
import { HiddenLine, LimitSelect, RouteSelect } from "./RocBits";

const BOARD_COLS = ["card", "action", "seller", "ends", "now", "cost", "max_bid", "raw", "exp_low", "timing", "p10_odds", "pregrade", "review", "photo_check", "centering", "psa_ev", "cgc", "pcg", "at_sale", "grade_later", "profit", "return", "roc", "roc30", "raw_links", "graded_links"];

type Ending = "" | "today" | "tomorrow" | "48h" | "week";
type Watch = "" | "not_watched" | "watched";
type Win = "" | "near_low" | "before" | "in" | "past" | "well_past" | "past_any";
type Gradable = "" | "measured" | "above_gem" | "ev_pos" | "review";
type Sort = "ending" | "best_ev" | "adj_p10" | "vs_low" | "score" | "photo_check" | RocSort;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const DAY = 864e5;

function endsBefore(e: Ending): number {
  const today = startOfDay(new Date()).getTime();
  if (e === "today") return today + DAY;
  if (e === "tomorrow") return today + 2 * DAY;
  if (e === "48h") return Date.now() + 2 * DAY;
  if (e === "week") return Date.now() + 7 * DAY;
  return Infinity;
}

function dayLabel(iso?: string) {
  if (!iso) return "Buy Now";
  const d = startOfDay(new Date(iso)).getTime(), today = startOfDay(new Date()).getTime();
  if (d === today) return "Ends today";
  if (d === today + DAY) return "Ends tomorrow";
  return `Ends ${new Date(iso).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}`;
}

const best = (l: HuntListing) => {
  const a = l.adj_ev?.ev_cents, c = l.adj_ev?.cgc?.ev_cents;
  return a == null ? c : c == null ? a : Math.max(a, c);
};

// kind "trusted": the same board for the trusted sellers (copies that arrive
// gem-ready), with each seller's gradable / gem ratios on top.
export default function ConsignerBoard({ seller, setSeller, kind: boardKind }: { seller: string; setSeller: (s: string) => void; kind?: "trusted" }) {
  const trustedBoard = boardKind === "trusted";
  const [source, setSource] = useState<ValueSource | "">("ebay");
  const [ending, setEnding] = useState<Ending>("tomorrow");
  const [kind, setKind] = useState<"" | "auction" | "buy_now">("");
  const [watch, setWatch] = useState<Watch>("");
  const [win, setWin] = useState<Win>("");
  const [nearLow, setNearLow] = useState(0.1);
  const [gradable, setGradable] = useState<Gradable>("");
  const [sort, setSort] = useState<Sort>(() => defaultSort(loadLimit()));
  const [limit, setLimitState] = useState<Limit>(loadLimit);
  const setLimit = (l: Limit) => { saveLimit(l); setLimitState(l); setSort(defaultSort(l)); };
  const [route, setRouteState] = useState<Route>(() => loadProfitPrefs().route);
  const setRoute = (r: Route) => { saveProfitPrefs({ ...loadProfitPrefs(), route: r }); setRouteState(r); };
  const [includeThin, setIncludeThin] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [outlineF, setOutlineF] = useState<OutlineFilterValue>("");
  const [verdictF, setVerdictF] = useState<VerdictFilter>("");
  const [shown, setShown] = useState(PAGE);
  const [show, setShow] = useState<Show>("open");
  const [rv, setRv] = useState<Record<string, HitReview | undefined>>({});
  const reviewOf = (l: HuntListing) => (l.listing_id in rv ? rv[l.listing_id] : l.review);
  const [rep, setRep] = useState<HuntListingsReport | null>(null);
  const refreshing = useOddsRefreshing(); // ↻ on an odds badge: refetch so odds and EV recompute (rows show updating)
  const oddsReload = refreshing.tick;
  const settle = refreshing.settle;
  const [scanned, setScanned] = useState(0); // an ending-soon scan finished: refetch
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const cols = useColumns("watchlist.board", LISTING_COLS, BOARD_COLS);
  const [showGaps, setShowGaps] = useState(false);
  // building with no saved copy yet: how long it has taken
  const [buildStart, setBuildStart] = useState(() => Date.now());
  const [, setTick] = useState(0); // re-render each second for the timer
  useEffect(() => {
    if (rep || err) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [rep, err]);

  // Refreshed rows replace the ones shown (collectibles-hq#76): the board key
  // is the URL fetched, so the server builds them at the same settings.
  const boardParams = { years: 5, gradeAt: 4.5, feeGrowth: 0.03, valueSource: source || undefined, kind: boardKind, route };
  const board = consignerBoardPath(boardParams);
  const [rowStates, setRowStates] = useState<RowStates>({});
  const merge = useCallback((rows: unknown[]) => {
    setRep((r) => (r ? { ...r, listings: mergeRows(r.listings, rows as HuntListing[], (l) => l.listing_id) } : r));
    setRowStates((m) => setRowState(m, (rows as HuntListing[]).map((l) => l.listing_id), null));
  }, []);
  const setState = useCallback((keys: string[], st: RowState | null) => setRowStates((m) => setRowState(m, keys, st)), []);
  const rowsCtx = useMemo<BoardRowsValue>(() => ({ board, merge, states: rowStates, setState }), [board, merge, rowStates, setState]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setErr(null);
    setBuildStart(Date.now());
    // no endless spinner: a board that takes over 3 minutes is an error with Retry
    const slow = window.setTimeout(() => { if (live) setErr("The board took over 3 minutes to build."); }, 180_000);
    fetchConsignerBoard(boardParams)
      .then((r) => live && setRep(r))
      .catch((e) => live && setErr(String(e)))
      .finally(() => { window.clearTimeout(slow); if (live) { setLoading(false); settle(oddsReload); } });
    return () => { live = false; window.clearTimeout(slow); };
  }, [source, oddsReload, scanned, settle, boardKind, route]); // eslint-disable-line react-hooks/exhaustive-deps

  const base = useMemo(() => {
    const until = endsBefore(ending);
    return (rep?.listings ?? []).filter((l) => {
      if (seller && l.seller !== seller) return false;
      if (kind && l.kind !== kind) return false;
      if (ending && (!l.ends_at || new Date(l.ends_at).getTime() >= until)) return false;
      if (watch === "watched" && !l.watched) return false;
      if (watch === "not_watched" && l.watched) return false;
      const t = l.timing;
      if (win === "near_low" && !(t?.copy_vs_low != null && t.copy_vs_low <= nearLow)) return false;
      if (win === "past_any" && !(t?.window === "past" || t?.window === "well_past")) return false;
      if (win && win !== "near_low" && win !== "past_any" && t?.window !== win) return false;
      const ev = l.adj_ev;
      if (gradable === "review") return reviewFlags(l).length > 0;
      // held for manual centering: unknown, so it stays in view ("look at it"), never filtered out as a no
      if (gradable && ev?.needs_manual_centering) return true;
      if (gradable === "measured" && ev?.ev_source !== "measured") return false;
      if (gradable === "above_gem" && !(ev?.ev_source === "measured" && ev.population_p10 != null && ev.p10 > ev.population_p10)) return false;
      if (gradable === "ev_pos" && !((best(l) ?? -1) > 0)) return false;
      return true;
    });
  }, [rep, seller, kind, ending, watch, win, nearLow, gradable]);
  const counts = useMemo(() => countShows(base, reviewOf), [base, rv]); // eslint-disable-line react-hooks/exhaustive-deps
  // photo inspection: each pre-graded copy's latest result (the Photo check column; never part of the odds)
  const piKeys = useMemo(() => base.filter((l) => l.grade_odds?.copy_id).map((l) => ({ source: "ebay", listing_id: l.listing_id })), [base]);
  const pi = usePIStatus(piKeys);
  const piOf = (l: HuntListing) => pi.status[keyOf({ listing_id: l.listing_id })];
  const { rows, hiddenCount } = useMemo(() => {
    const out = base.filter((l) => (show === "all" || showOf(reviewOf(l)) === show) && outlineMatches(l.grade_odds, outlineF)
      && matchesVerdict(piOf(l), verdictF));
    if (sort === "photo_check") return { rows: sortByVerdict(out, piOf), hiddenCount: 0 };
    if (sort === "roc" || sort === "roc30" || sort === "profit" || sort === "return") {
      const sorted = sortRows(out, (l) => l.profit, sort);
      if (!isRocSort(sort) || showAll) return { rows: sorted, hiddenCount: 0 };
      const f = rocFilter(sorted, (l) => l.profit, includeThin);
      return { rows: f.shown, hiddenCount: f.hiddenCount };
    }
    const val = (l: HuntListing) => sort === "best_ev" ? best(l) : sort === "adj_p10" ? (l.adj_ev?.needs_manual_centering ? undefined : l.adj_ev?.p10)
      : sort === "vs_low" ? (l.timing?.copy_vs_low == null ? undefined : -l.timing.copy_vs_low) : l.score;
    return { rows: sort === "ending" ? out : [...out].sort((a, b) => (val(b) ?? -Infinity) - (val(a) ?? -Infinity)), hiddenCount: 0 };
  }, [base, show, rv, sort, outlineF, verdictF, pi.status, showAll, includeThin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setShown(PAGE), [seller, kind, ending, watch, win, nearLow, gradable, sort, show, outlineF, verdictF, showAll, includeThin]);

  const sel = "rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-gray-200";
  const cur = rep?.sellers.find((s) => s.username === seller);
  // auctions ending today or tomorrow, per consigner: how many are still
  // waiting on their pre-grade or AI check, to expedite before they close
  const expedite = useMemo(() => {
    const until = endsBefore("tomorrow");
    const by = new Map<string, { seller: string; label: string; total: number; behind: HuntListing[] }>();
    for (const l of rep?.listings ?? []) {
      if (l.kind !== "auction" || !l.ends_at || new Date(l.ends_at).getTime() >= until || new Date(l.ends_at).getTime() < Date.now()) continue;
      if (l.image_count != null && l.image_count < 2) continue;
      const g = by.get(l.seller) ?? { seller: l.seller, label: l.seller_label, total: 0, behind: [] };
      g.total++;
      const ai = l.grade_odds?.ai?.state;
      const oddsDone = l.grade_odds && !["pending", "measuring"].includes(l.grade_odds.status);
      const aiDone = ai && !["not_checked", "failed", "ready", "limited"].includes(ai);
      if (!oddsDone || !aiDone) g.behind.push(l);
      by.set(l.seller, g);
    }
    return [...by.values()].sort((a, b) => b.behind.length - a.behind.length);
  }, [rep]);
  const page = rows.slice(0, shown);
  // Refresh all: every row matching the filters (including ones below "show more")
  const refreshIds = useMemo(() => [...new Set(rows.filter((l) => l.grade_odds?.copy_id != null).map((l) => l.grade_odds!.id))], [rows]);
  const listingOf = useMemo(() => new Map((rep?.listings ?? []).filter((l) => l.grade_odds).map((l) => [l.grade_odds!.id, l.listing_id])), [rep]);
  const keysOf = (ids: number[]) => ids.map((id) => listingOf.get(id)).filter((x): x is string => !!x);
  const onUpdating = (ids: number[], on: boolean) => setState(keysOf(ids), on ? { state: "updating" } : null);
  const onFailed = (errors: Record<number, string>) => {
    for (const [id, e] of Object.entries(errors)) setState(keysOf([Number(id)]), { state: "error", error: e });
  };
  useTabReturnRefresh(page, board, merge, onUpdating);
  const elapsed = Math.max(0, Math.round((Date.now() - buildStart) / 1000));
  return (
    <BoardRowsContext.Provider value={rowsCtx}>
    <div className="space-y-4">
      {trustedBoard ? <p className="text-sm text-gray-400 max-w-4xl">
        Every raw copy your trusted sellers have listed of a tracked card: sellers whose copies arrive gem-ready. Their stores are scanned like the
        consigners'. Ratios: what you enter from the admin app's arrivals (every copy bought from them), next to what the tracker counts from its own won bids.
      </p> : <p className="text-sm text-gray-400 max-w-4xl">
        Every raw copy your consigners have listed of a tracked card, on a hunt list or not: gradable gems of cards you aren't buying yet
        (is it near its expected low?) and gradable copies of cards well past their buy window, from the consigners you're already ordering
        from. Same costing and pre-grade odds as the Hunt list. Auctions soonest first.
      </p>}
      {trustedBoard && rep && <TrustedPanel sellers={rep.trust ?? []} onChange={() => setScanned((n) => n + 1)} />}

      {err && <div className="space-y-1"><ErrorMsg msg={err} />
        <button onClick={() => setScanned((n) => n + 1)} className="text-xs text-indigo-300 hover:text-indigo-200">Retry</button></div>}
      {!rep && !err && <div className="text-sm text-gray-500 flex items-center gap-2"><Spinner /> Building the board: {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")} (usually 1–1½ min; a saved copy shows at once once there is one)</div>}
      {rep && (
        <>
          <div className="flex flex-wrap items-end gap-1 border-b border-gray-800">
            {[{ username: "", label: trustedBoard ? "All trusted sellers" : "All consigners", priced: rep.sellers.reduce((a, s) => a + s.priced, 0) }, ...rep.sellers].map((s) => (
              <button key={s.username || "all"} onClick={() => setSeller(s.username)}
                className={`px-3 py-1.5 text-sm rounded-t border-x border-t -mb-px ${seller === s.username ? "border-gray-700 bg-gray-900 text-white" : "border-transparent text-gray-400 hover:text-gray-200"}`}>
                {s.label} <span className="text-xs text-gray-500 tabular-nums" title="raw copies priced">{s.priced}</span>
              </button>
            ))}
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-xs text-indigo-300 px-2 pb-2">
                <MiniSpinner />{refreshing.all ? "Updating the board with the refreshed pre-grades…" : refreshing.count ? `Updating ${refreshing.count} refreshed ${refreshing.count === 1 ? "copy" : "copies"}…` : "Loading…"}
              </span>
            )}
          </div>

          {cur && (
            <div className="rounded-lg border border-gray-800 bg-gray-900 p-3 text-xs text-gray-400 flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span>{cur.ship_rule.text}{cur.ship_rule.note ? ` · ${cur.ship_rule.note}` : ""}</span>
              <ScanEnding seller={cur.username} onDone={() => setScanned((n) => n + 1)} />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
            <label className="flex items-center gap-1.5">Ending
              <select value={ending} onChange={(e) => setEnding(e.target.value as Ending)} className={sel}>
                <option value="today">Today</option><option value="tomorrow">Today + tomorrow</option><option value="48h">Next 48 hours</option>
                <option value="week">Next 7 days</option><option value="">Any time (incl. Buy Now)</option>
              </select>
            </label>
            <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={sel}>
              <option value="">Auctions + Buy Now</option><option value="auction">Auctions</option><option value="buy_now">Buy Now</option>
            </select>
            <label className="flex items-center gap-1.5">Cards
              <select value={watch} onChange={(e) => setWatch(e.target.value as Watch)} className={sel}>
                <option value="">All tracked</option><option value="not_watched">Not on my watchlist</option><option value="watched">On my watchlist</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">Timing
              <select value={win} onChange={(e) => setWin(e.target.value as Win)} className={sel}>
                <option value="">Any</option>
                <option value="near_low">Copy near its expected low</option>
                <option value="before">Before the low (still falling)</option>
                <option value="in">In the low window</option>
                <option value="past_any">Past the window</option>
                <option value="well_past">Well past (12+ months)</option>
              </select>
            </label>
            {win === "near_low" && (
              <select value={nearLow} onChange={(e) => setNearLow(Number(e.target.value))} className={sel} title="This copy's cost vs the card's expected raw low">
                <option value={0}>at or under the low</option><option value={0.1}>within 10% over</option><option value={0.25}>within 25% over</option><option value={0.5}>within 50% over</option>
              </select>
            )}
            <label className="flex items-center gap-1.5">Gradable
              <select value={gradable} onChange={(e) => setGradable(e.target.value as Gradable)} className={sel}>
                <option value="">Any</option>
                <option value="above_gem">Measured, PSA 10 odds above the gem rate</option>
                <option value="measured">Measured from photos</option>
                <option value="ev_pos">Grading EV positive (PSA or CGC)</option>
                <option value="review">Needs manual review</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">Sort
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={sel}>
                <option value="ending">Ending soonest</option><option value="best_ev">Best EV (PSA or CGC)</option><option value="adj_p10">PSA 10 odds (adjusted)</option>
                <option value="vs_low">Cheapest vs expected low</option><option value="score">Hunt score</option>
                <option value="photo_check">Photo check (Skip first)</option>
                <option value="profit">Profit per card</option><option value="return">Return</option><option value="roc">Return on cash</option><option value="roc30">Return on cash / 30 days</option>
              </select>
            </label>
            <LimitSelect value={limit} onChange={setLimit} />
            <RouteSelect value={route} onChange={setRoute} />
            <label className="flex items-center gap-1.5">Prices
              <select value={source} onChange={(e) => setSource(e.target.value as ValueSource | "")} className={sel}>
                <option value="ebay">eBay sold</option><option value="comps">Sold comps</option><option value="pricecharting">PriceCharting</option><option value="">Settings default</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5" title="Photo inspection verdict">Photo check
              <select value={verdictF} onChange={(e) => setVerdictF(e.target.value as VerdictFilter)} className={sel}>
                {VERDICT_FILTERS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
            </label>
            <ShowFilter show={show} setShow={setShow} counts={counts} />
            <span className="text-gray-500 tabular-nums">{rows.length} copies</span>
            <ColumnPicker cols={cols} />
            <CheckAll listingIds={rows.filter((l) => !l.grade_odds && (l.image_count == null || l.image_count >= 2)).map((l) => l.listing_id)} />
            <ChainCheck listingIds={rows.filter((l) => (l.image_count == null || l.image_count >= 2)
              && (!l.grade_odds?.ai || ["not_checked", "failed", "skipped", "limited"].includes(l.grade_odds.ai.state))).map((l) => l.listing_id)} />
            <AIReady listingIds={rows.filter((l) => l.grade_odds?.ai?.state === "ready").map((l) => l.listing_id)} />
            <RefreshAllOdds ids={refreshIds} board={board} scope="matching" onScreen={page.length} onRows={merge}
              onUpdating={onUpdating} onFailed={onFailed} onReload={() => setScanned((n) => n + 1)} />
            <button onClick={() => setShowGaps((v) => !v)} aria-pressed={showGaps}
              title="Live auctions where the pre-grader's own PSA 10 odds and the tracker's adjusted odds (used for EV and max bid) differ by more than 5 points"
              className={`px-2 py-1 rounded border text-xs ${showGaps ? "border-indigo-600 text-indigo-200" : "border-gray-700 text-gray-300 hover:bg-gray-800"}`}>PSA 10 gaps</button>
            <OutlineFilter value={outlineF} onChange={setOutlineF} />
            <OutlineScope ai label="Consigner board" listings={rows.filter((l) => l.grade_odds).map((l) => ({ source: "ebay", listing_id: l.listing_id }))} />
            {(show === "interested" || show === "bidding") && !pi.absent && (
              <InspectPhotosButton label={`Consigner board · ${show === "interested" ? "Interested" : "Bidding"}`} status={pi.status} onDone={pi.reload}
                rows={rows.map((l) => ({ source: "ebay", listing_id: l.listing_id, hasCopy: !!l.grade_odds?.copy_id,
                  manual: !!(l.adj_ev?.needs_manual_centering || l.grade_odds?.status === "needs_manual_centering") }))} />
            )}
          </div>

          {showGaps && <Psa10GapReport />}

          {expedite.length > 0 && (
            <div className="rounded-lg border border-fuchsia-900/50 bg-gray-900 p-3 space-y-1.5">
              <div className="text-xs text-gray-300"><span className="font-medium text-fuchsia-200">Ending today or tomorrow</span>
                <span className="text-gray-500"> · auctions still waiting on their pre-grade or AI check, by consigner: expedite runs the pre-grade now (the ones that pass are marked ready); AI sends the ready ones, counted first</span></div>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
                {expedite.map((g) => (
                  <div key={g.seller} className="flex items-center gap-2">
                    <button onClick={() => setSeller(g.seller)} className="text-gray-200 hover:text-indigo-300">{g.label}</button>
                    <span className="text-gray-500 tabular-nums">{g.total - g.behind.length}/{g.total} done</span>
                    <ScanEnding compact seller={g.seller} onDone={() => setScanned((n) => n + 1)} />
                    {g.behind.length > 0
                      ? <>
                          <ChainCheck compact label="Expedite" listingIds={g.behind.filter((l) => l.grade_odds?.ai?.state !== "ready").map((l) => l.listing_id)} />
                          <AIReady label="AI" listingIds={g.behind.filter((l) => l.grade_odds?.ai?.state === "ready").map((l) => l.listing_id)} />
                        </>
                      : <span className="text-emerald-400">✓</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {isRocSort(sort) && <HiddenLine hidden={hiddenCount} showAll={showAll} setShowAll={setShowAll} includeThin={includeThin} setIncludeThin={setIncludeThin} />}
          {rows.length === 0 ? <p className="text-sm text-gray-500">Nothing matches right now.</p> : (
            <div className={FROZEN_BOX}>
              <table className="w-full text-xs">
                <thead className={`text-gray-500 text-left ${FROZEN_HEAD}`}>
                  <ListingHead ids={cols.visible} />
                </thead>
                <tbody>
                  {page.map((l, i) => {
                    const day = sort === "ending" ? dayLabel(l.ends_at) : "";
                    const head = sort === "ending" && (i === 0 || dayLabel(page[i - 1].ends_at) !== day);
                    return (
                      <Fragment key={l.listing_id}>
                        {head && <tr className="border-t border-gray-800 bg-gray-950/60"><td colSpan={cols.visible.length} className="py-1.5 px-3 text-[11px] font-semibold text-gray-300 uppercase tracking-wide">{day}</td></tr>}
                        <ListingRow l={l} ids={cols.visible} ctx={{ bench: rep.params.benchmark, updating: refreshing.isPending(l.listing_id) || rowStates[l.listing_id]?.state === "updating",
                          stale: (() => { const st = rowStates[l.listing_id]; return st?.state === "error" ? st.error : undefined; })(), review: reviewOf(l), onReview: (r) => setRv((m) => ({ ...m, [l.listing_id]: r })),
                          pi: { status: piOf(l), onChanged: pi.reload } }} />
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              <AutoMore remaining={rows.length - shown} page={PAGE} onMore={() => setShown((v) => v + PAGE)} />
            </div>
          )}
          <p className="text-[11px] text-gray-500 max-w-4xl">{rep.method}</p>
        </>
      )}
    </div>
    </BoardRowsContext.Provider>
  );
}

// ScanEnding: look for the consigner's auctions ending in the next 48 hours
// on eBay now (soonest first). The regular store scans page the whole store
// in eBay's best-match order and stop at its 10,000-result cap, so a big
// consign store's next-day auctions can be past it; this window always fits.
// Runs on the worker (a few eBay calls); the board reloads when it's done.
function ScanEnding({ seller, onDone, compact }: { seller: string; onDone: () => void; compact?: boolean }) {
  const [state, setState] = useState<"idle" | "running" | "done" | "failed">("idle");
  const [msg, setMsg] = useState<string>("");
  const run = async () => {
    setState("running"); setMsg("");
    try {
      const r = await startSellerSweep(seller, undefined, 48);
      const id = r.id ?? r.sweep?.id;
      const until = Date.now() + 5 * 60e3;
      while (Date.now() < until) {
        await new Promise((ok) => setTimeout(ok, 4000));
        const s = (await fetchSellerPage(seller)).sweep;
        if (!s || (id && s.id !== id) || s.status === "queued" || s.status === "running") continue;
        if (s.status !== "done") { setState("failed"); setMsg(s.error ?? s.status); return; }
        const x = s.result;
        setState("done");
        setMsg(x ? `eBay: ${x.total ?? x.items} auctions ending ≤48h · ${x.matched} matched a card · ${x.new ?? 0} new` : "done");
        onDone();
        return;
      }
      setState("failed"); setMsg("still queued after 5 minutes (the eBay lane is busy); it will finish on its own");
    } catch (e) {
      setState("failed"); setMsg(String(e));
    }
  };
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={run} disabled={state === "running"}
        title="Search eBay now for this consigner's auctions ending in the next 48 hours (soonest first) and add any the store scans missed. Big stores are cut off at eBay's 10,000-result cap; this window isn't."
        className="px-2 py-0.5 rounded border border-gray-700 text-gray-300 hover:text-white disabled:opacity-50">
        {state === "running" ? "Scanning…" : compact ? "Scan 48h" : "Scan next 2 days"}
      </button>
      {msg && <span className={state === "failed" ? "text-red-400" : "text-gray-500"}>{msg}</span>}
    </span>
  );
}

const pctS = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);

// The trusted sellers and their ratios: manual (from the admin app), editable
// in place, next to the tracker's own count; add or remove a seller.
function TrustedPanel({ sellers, onChange }: { sellers: TrustedSeller[]; onChange: () => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [draft, setDraft] = useState({ gradable: "", gem: "", n: "", note: "" });
  const [add, setAdd] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const num = (s: string) => (s.trim() === "" ? null : Number(s));
  const run = async (body: Parameters<typeof putTrustedSeller>[0]) => {
    setBusy(true); setErr("");
    try { await putTrustedSeller(body); setEdit(null); setAdd(""); onChange(); }
    catch (e) { setErr(String(e).replace(/^Error: /, "")); }
    finally { setBusy(false); }
  };
  const start = (s: TrustedSeller) => {
    setEdit(s.username);
    setDraft({ gradable: s.gradable_pct == null ? "" : String(Math.round(s.gradable_pct * 100)), gem: s.gem_pct == null ? "" : String(Math.round(s.gem_pct * 100)),
      n: s.sample_n == null ? "" : String(s.sample_n), note: s.note ?? "" });
  };
  const save = (u: string) => {
    const g = num(draft.gradable), m = num(draft.gem), n = num(draft.n);
    if ([g, m].some((v) => v != null && (isNaN(v) || v < 0 || v > 100)) || (n != null && (isNaN(n) || n < 0))) { setErr("Percentages 0–100, n a count"); return; }
    void run({ username: u, gradable_pct: g == null ? null : g / 100, gem_pct: m == null ? null : m / 100, sample_n: n, note: draft.note });
  };
  const inp = "w-14 rounded border border-gray-700 bg-gray-950 px-1 py-0.5 text-gray-200 tabular-nums";
  return (
    <div className="rounded-lg border border-gray-800 bg-gray-900 p-3 text-xs space-y-2">
      <table className="w-full">
        <thead className="text-gray-400 text-left">
          <tr>
            <th className="px-2 py-1">Seller</th>
            <th className="px-2 py-1" title="From the admin app's arrivals: every copy bought from them">Gradable (admin)</th>
            <th className="px-2 py-1" title="Copies that graded (or would grade) a 10, from the admin app">Gem (admin)</th>
            <th className="px-2 py-1">n</th>
            <th className="px-2 py-1" title="The tracker's own won bids from this seller: arrived gradable / checked in hand, and 10s of graded">Tracker bids</th>
            <th className="px-2 py-1">Live raw</th><th className="px-2 py-1">Note</th><th />
          </tr>
        </thead>
        <tbody>
          {sellers.map((s) => edit === s.username ? (
            <tr key={s.username} className="border-t border-gray-800">
              <td className="px-2 py-1 text-gray-200">{s.label}</td>
              <td className="px-2 py-1"><input value={draft.gradable} onChange={(e) => setDraft({ ...draft, gradable: e.target.value })} className={inp} placeholder="%" /></td>
              <td className="px-2 py-1"><input value={draft.gem} onChange={(e) => setDraft({ ...draft, gem: e.target.value })} className={inp} placeholder="%" /></td>
              <td className="px-2 py-1"><input value={draft.n} onChange={(e) => setDraft({ ...draft, n: e.target.value })} className={inp} placeholder="copies" /></td>
              <td className="px-2 py-1 text-gray-500">{s.gradable}/{s.arrived}</td>
              <td className="px-2 py-1 text-gray-500 tabular-nums">{s.live_raw}</td>
              <td className="px-2 py-1"><input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className="w-full rounded border border-gray-700 bg-gray-950 px-1 py-0.5 text-gray-200" /></td>
              <td className="px-2 py-1 whitespace-nowrap">
                <button disabled={busy} onClick={() => save(s.username)} className="text-emerald-300 hover:text-emerald-200">save</button>
                <button onClick={() => setEdit(null)} className="ml-2 text-gray-500 hover:text-gray-300">cancel</button>
              </td>
            </tr>
          ) : (
            <tr key={s.username} className="border-t border-gray-800 tabular-nums">
              <td className="px-2 py-1 text-gray-200">{s.label}</td>
              <td className="px-2 py-1 text-gray-100">{pctS(s.gradable_pct)}</td>
              <td className="px-2 py-1 text-gray-100">{pctS(s.gem_pct)}</td>
              <td className="px-2 py-1 text-gray-400" title={s.updated_at ? `updated ${new Date(s.updated_at).toLocaleDateString()}` : ""}>{s.sample_n ?? "—"}</td>
              <td className="px-2 py-1 text-gray-300" title={`${s.won} won · ${s.not_gradable} not gradable · ${s.graded} graded`}>
                {s.arrived ? `${s.gradable}/${s.arrived} gradable` : `${s.won} won, none checked`}{s.graded ? ` · ${s.tens}/${s.graded} 10s` : ""}
              </td>
              <td className="px-2 py-1 text-gray-400">{s.live_raw}</td>
              <td className="px-2 py-1 text-gray-400">{s.note}</td>
              <td className="px-2 py-1 whitespace-nowrap">
                <button onClick={() => start(s)} className="text-indigo-300 hover:text-indigo-200">edit</button>
                <button disabled={busy} onClick={() => { if (window.confirm(`Remove ${s.label} from trusted sellers? Its ratios are kept.`)) void run({ username: s.username, trusted: false }); }}
                  className="ml-2 text-gray-500 hover:text-rose-300">remove</button>
              </td>
            </tr>
          ))}
          {sellers.length === 0 && <tr><td colSpan={8} className="px-2 py-2 text-gray-500">No trusted sellers yet.</td></tr>}
        </tbody>
      </table>
      <div className="flex items-center gap-2">
        <input value={add} onChange={(e) => setAdd(e.target.value)} placeholder="eBay seller ID" className="w-44 rounded border border-gray-700 bg-gray-950 px-2 py-0.5 text-gray-200"
          onKeyDown={(e) => { if (e.key === "Enter" && add.trim()) void run({ username: add.trim(), trusted: true }); }} />
        <button disabled={busy || !add.trim()} onClick={() => void run({ username: add.trim(), trusted: true })}
          className="px-2 py-0.5 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/50 disabled:opacity-40">Add trusted seller</button>
        <span className="text-gray-500">their store is scanned with the consigners' (new listings show after the next store scan)</span>
        {err && <span className="text-rose-400">{err}</span>}
      </div>
    </div>
  );
}
