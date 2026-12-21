import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { fetchPcgAnalysis, fetchRiftboundListings, fetchRiftboundListingsAdmin, fetchSettings, type HitReview, type HuntSeller, type PcgAnalysis, type RbListing, type ROICard } from "../lib/api";
import ActionCell, { ShowFilter, countShows, showOf, type Show } from "../components/ActionCell";
import type { GraderCfg } from "../lib/gradeEv";
import { RB_GRADERS, loadRates, maxBuy, pcgRatiosFrom, rbEv, saveRates, type RbEv, type RbGrader, type RbRates } from "../lib/rbEv";
import { Spinner } from "../components/Spinner";
import WatchButton from "../components/WatchButton";
import { KindBadge } from "./RiftboundPage";
import RbTierChip from "../components/RbTierChip";
import { EvCell, RatesPanel } from "./RiftboundSetPage";
import GradeOddsBadge from "../components/GradeOddsBadge";
import { CheckCentering } from "../components/CheckCentering";
import { CheckAll } from "../components/BoardTools";
import BoardAge from "../components/BoardAge";

// Riftbound deals: live eBay and Fanatics listings of tracked or watched
// Riftbound cards (eBay Buy Nows of tracked cards every few days; auctions
// of watched cards and of tracked cards worth $100+ every 3 hours). Laid out
// like the Pokémon watchlist boards:
//
//   Raw finds: every raw copy from any seller, with its grading EV at its
//   price (+ shipping) per grader and the most to pay for the minimum ROI,
//   to review (interested / bid / pass).
//   Consigner board: the tracked consigners' raw copies, auctions grouped by
//   the day they end, with each consigner's combined-shipping rule.
//   Graded under market: slabs listed under their grade's PriceCharting price.
//
// EV uses the assumed gem rates (Rates panel). Signed in, raw eBay copies
// can be sent to the pre-grader (check centering); its odds show in the
// Centering column. Riftbound centering is still being built there (gold-frame
// templates per card, a Riftbound back reference): until a card's template
// is active its copies come back "unmeasurable".

const usd = (c: number | null | undefined) =>
  c == null ? "—" : Math.abs(c) >= 100000 ? `$${Math.round(c / 100).toLocaleString()}` : `$${(c / 100).toFixed(2)}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

const GRADED_KEY: Record<string, string> = {
  "psa-10": "psa 10", "psa-9": "psa 9", "cgc-10": "cgc 10", "cgc-10-pristine": "cgc Pristine 10",
  "bgs-10": "bgs 10", "bgs-10-black": "bgs 10 Black", "bgs-9.5": "bgs 9.5", "sgc-10": "sgc 10",
};
const GRADE_LABEL = (g: string) => g.replace(/-/g, " ").toUpperCase().replace("PRISTINE", "Pristine").replace("BLACK", "Black Label");

function asCard(l: RbListing): ROICard {
  const g = l.graded;
  return {
    card_id: "", display_key: l.display_key, name: l.name, number: l.printed_number ?? "",
    raw_price_cents: l.pc_raw_cents ?? l.tcgplayer_cents,
    psa_9_cents: g["psa 9"] ?? null, psa_10_cents: g["psa 10"] ?? null, cgc_10_cents: g["cgc 10"] ?? null,
    cgc_pristine_cents: g["cgc Pristine 10"] ?? null,
    bgs_9_5_cents: g["bgs 9.5"] ?? null, bgs_10_cents: g["bgs 10"] ?? null, bgs_10_black_cents: g["bgs 10 Black"] ?? null,
    psa_gem_pop: null, psa_total_pop: null, cgc_gem_pop: null, cgc_total_pop: null,
  } as unknown as ROICard;
}

const DAY = 864e5;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
function dayLabel(iso: string | null) {
  if (!iso) return "Buy Now";
  const d = startOfDay(new Date(iso)), today = startOfDay(new Date());
  if (d === today) return "Ends today";
  if (d === today + DAY) return "Ends tomorrow";
  return `Ends ${new Date(iso).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}`;
}
type Ending = "" | "today" | "tomorrow" | "48h" | "week";
function endsBefore(e: Ending): number {
  const today = startOfDay(new Date());
  if (e === "today") return today + DAY;
  if (e === "tomorrow") return today + 2 * DAY;
  if (e === "48h") return Date.now() + 2 * DAY;
  if (e === "week") return Date.now() + 7 * DAY;
  return Infinity;
}

function timeLeft(at: string | null): string {
  if (!at) return "Buy Now";
  const ms = new Date(at).getTime() - Date.now();
  if (ms <= 0) return "ended";
  const h = ms / 3.6e6;
  return h < 1 ? `${Math.round(h * 60)}m` : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`;
}

type Tab = "finds" | "board" | "graded";
type Sort = "best_ev" | "ending" | "under";
type Row = { l: RbListing; allIn: number; ev: Record<RbGrader, RbEv | null>; best: RbGrader | null; max: number | null; vsMarket: number | null };

export default function RiftboundDealsPage() {
  const [params, setParams] = useSearchParams();
  const t = params.get("view") ?? params.get("tab");
  const tab: Tab = t === "graded" ? "graded" : t === "board" ? "board" : "finds";
  const seller = params.get("seller") ?? "";
  const [listings, setListings] = useState<RbListing[] | null>(null);
  const [sellers, setSellers] = useState<HuntSeller[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [signedIn, setSignedIn] = useState(true);
  const [rv, setRv] = useState<Record<string, HitReview | undefined>>({});
  const reviewOf = (l: RbListing) => (l.listing_id in rv ? rv[l.listing_id] : l.review);
  const [show, setShow] = useState<Show>("open");
  const [ending, setEnding] = useState<Ending>("");
  const [sort, setSort] = useState<Sort>("best_ev");
  const [err, setErr] = useState("");
  const [graders, setGraders] = useState<Record<string, GraderCfg>>({});
  const [sellFee, setSellFee] = useState(0.1325);
  const [minRoi, setMinRoi] = useState(0.3);
  const [businessDays, setBusinessDays] = useState(true);
  const [rates, setRates] = useState<RbRates>(loadRates);
  const [kind, setKind] = useState<"all" | "auction" | "fixed">("all");
  const [onlyPositive, setOnlyPositive] = useState(true);
  const [pcgA, setPcgA] = useState<PcgAnalysis | null>(null);
  useEffect(() => { fetchPcgAnalysis("riftbound").then(setPcgA).catch(() => {}); }, []);
  const pcgRatios = useMemo(() => pcgRatiosFrom(pcgA).ratios, [pcgA]);

  useEffect(() => {
    fetchSettings().then(({ settings }) => {
      setGraders(settings.graders as unknown as Record<string, GraderCfg>);
      const s = settings as unknown as { exit_fee_pct?: number; min_roi?: number };
      if (s.exit_fee_pct != null) setSellFee(s.exit_fee_pct);
      if (s.min_roi != null) setMinRoi(s.min_roi);
    }).catch(() => {});
    fetchRiftboundListingsAdmin()
      .then((r) => { setListings(r.listings); setSellers(r.sellers ?? []); setTruncated(!!r.truncated); })
      .catch(() => {
        setSignedIn(false); // not signed in: listings without reviews or seller rules
        fetchRiftboundListings().then((r) => { setListings(r.listings); setTruncated(!!r.truncated); }).catch((e) => setErr(String(e)));
      });
  }, []);
  useEffect(() => saveRates(rates), [rates]);

  const consigners = useMemo(() => new Set(sellers.filter((x) => x.kind === "consigner").map((x) => x.username)), [sellers]);

  const rows: Row[] = useMemo(() => {
    if (!listings) return [];
    const opts = { graders, sellFee, businessDays, buffer: 0.1, rates, pcgRatios };
    const isAuction = (l: RbListing) => l.marketplace !== "fixed";
    const raw = tab !== "graded";
    const before = endsBefore(ending);
    return listings
      .filter((l) => (raw ? l.grade_key === "raw" : l.grade_key !== "raw"))
      .filter((l) => tab !== "board" || (l.seller != null && consigners.has(l.seller) && (!seller || l.seller === seller)))
      .filter((l) => kind === "all" || (kind === "auction") === isAuction(l))
      .filter((l) => before === Infinity || (l.ends_at != null && new Date(l.ends_at).getTime() < before))
      .map((l) => {
        const allIn = l.price_cents + l.shipping_cents;
        if (tab === "graded") {
          const mkt = l.graded[GRADED_KEY[l.grade_key] ?? ""] ?? null;
          return { l, allIn, ev: { psa: null, cgc: null, bgs: null, pcg: null }, best: null, max: null, vsMarket: mkt ? 1 - allIn / mkt : null };
        }
        const card = asCard(l);
        if (card.raw_price_cents == null) card.raw_price_cents = allIn;
        const ev = rbEv(card, opts, allIn);
        let best: RbGrader | null = null;
        for (const g of RB_GRADERS) if (ev[g] && (!best || ev[g]!.evCents > ev[best]!.evCents)) best = g;
        const market = l.pc_raw_cents ?? l.tcgplayer_cents;
        return { l, allIn, ev, best, max: best ? maxBuy(ev[best]!, minRoi) : null, vsMarket: market ? 1 - allIn / market : null };
      })
      .filter((r) => !onlyPositive || (raw ? (r.best != null && r.ev[r.best]!.roi >= minRoi) : (r.vsMarket ?? -1) > 0))
      .sort((a, b) => {
        // the board reads like a calendar: auctions soonest first, Buy Nows after
        if (tab === "board" || sort === "ending") {
          const ea = a.l.ends_at ? new Date(a.l.ends_at).getTime() : Infinity, eb = b.l.ends_at ? new Date(b.l.ends_at).getTime() : Infinity;
          if (ea !== eb) return ea - eb;
        }
        if (raw && sort !== "under") return (b.best ? b.ev[b.best]!.evCents : -Infinity) - (a.best ? a.ev[a.best]!.evCents : -Infinity);
        return (b.vsMarket ?? -1) - (a.vsMarket ?? -1);
      });
  }, [listings, tab, kind, onlyPositive, graders, sellFee, businessDays, rates, minRoi, pcgRatios, ending, sort, seller, consigners]);
  const shows = useMemo(() => countShows(rows, (r) => reviewOf(r.l)), [rows, rv]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownRows = useMemo(() => (signedIn ? rows.filter((r) => show === "all" || showOf(reviewOf(r.l)) === show) : rows), [rows, show, rv, signedIn]); // eslint-disable-line react-hooks/exhaustive-deps
  // consigner board: each consigner's live raw copies (before the other filters)
  const sellerCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of listings ?? []) if (l.grade_key === "raw" && l.seller && consigners.has(l.seller)) m[l.seller] = (m[l.seller] ?? 0) + 1;
    return m;
  }, [listings, consigners]);
  const sel = sellers.find((x) => x.username === seller);

  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    p.delete("tab");
    if (v) p.set(k, v); else p.delete(k);
    setParams(p, { replace: true });
  };
  const setTab = (t: Tab) => setParam("view", t === "finds" ? "" : t);

  const raw = tab !== "graded";
  const btn = (on: boolean) => `px-2 py-1 rounded text-xs ${on ? "bg-gray-700 text-white" : "bg-gray-900 text-gray-400"}`;
  const odds = signedIn && raw;
  const cols = 4 + (signedIn ? 1 : 0) + (odds ? 1 : 0) + (raw ? RB_GRADERS.length + 2 : 3);
  const toCheck = odds ? shownRows.filter((r) => r.l.source === "ebay" && !r.l.grade_odds && r.l.image_count >= 2).map((r) => r.l.listing_id) : [];
  let lastDay = "";

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold text-white">Riftbound deals</h1>
        <BoardAge path={signedIn ? "/v1/admin/riftbound/listings" : "/v1/riftbound/listings"} />
        <p className="text-sm text-gray-400">
          Live eBay and Fanatics listings of tracked and watched Riftbound cards. Auctions show the current bid: the max is what to
          bid up to. EV uses the assumed gem rates below. Check centering sends a copy&apos;s photos to the pre-grader; Riftbound
          centering is still being set up there (card templates and the back), so many copies come back unmeasurable for now.
        </p>
      </header>
      <div className="inline-flex rounded border border-gray-700 overflow-hidden text-sm" role="group" aria-label="View">
        {([["finds", "Raw finds"], ["board", "Consigner board"], ["graded", "Graded under market"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k}
            className={`px-3 py-1 ${tab === k ? "bg-indigo-700 text-white" : "bg-gray-900 text-gray-400 hover:text-gray-200"}`}>{l}</button>
        ))}
      </div>
      {tab === "board" && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button onClick={() => setParam("seller", "")} className={btn(!seller)}>All consigners</button>
            {sellers.filter((x) => x.kind === "consigner").sort((a, b) => (sellerCounts[b.username] ?? 0) - (sellerCounts[a.username] ?? 0)).map((x) => (
              <button key={x.username} onClick={() => setParam("seller", seller === x.username ? "" : x.username)} className={btn(seller === x.username)}>
                {x.label} <span className="text-gray-500">{sellerCounts[x.username] ?? 0}</span>
              </button>
            ))}
          </div>
          {!signedIn && <div className="text-xs text-amber-300">Sign in to see the consigners and their copies.</div>}
          {sel && <div className="text-xs text-gray-500">{sel.label}: {sel.ship_rule.text}</div>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "auction", "fixed"] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={btn(kind === k)}>
            {k === "all" ? "All" : k === "auction" ? "Auctions" : "Buy Now"}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-gray-800" />
        {([["", "Any end"], ["today", "Today"], ["tomorrow", "By tomorrow"], ["48h", "48h"], ["week", "Week"]] as const).map(([k, l]) => (
          <button key={k || "any"} onClick={() => setEnding(k)} className={btn(ending === k)}>{l}</button>
        ))}
        <label className="flex items-center gap-1 text-xs text-gray-400 ml-2">
          <input type="checkbox" checked={onlyPositive} onChange={(e) => setOnlyPositive(e.target.checked)} />
          {raw ? "Only ≥ min ROI" : "Only under market"}
        </label>
        {raw && (
          <label className="flex items-center gap-1 text-xs text-gray-400">Min ROI
            <input type="number" min={0} max={500} step={5} value={Math.round(minRoi * 100)} onChange={(e) => setMinRoi(Number(e.target.value) / 100)}
              className="w-14 bg-gray-900 border border-gray-800 rounded px-1 py-0.5 text-gray-200 text-right" />%
          </label>
        )}
        {tab !== "board" && (
          <label className="flex items-center gap-1 text-xs text-gray-400">Sort
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="bg-gray-900 border border-gray-800 rounded px-1 py-0.5 text-gray-200">
              {raw && <option value="best_ev">Best EV</option>}
              <option value="under">Most under market</option>
              <option value="ending">Ending soonest</option>
            </select>
          </label>
        )}
        {signedIn && <span className="ml-auto"><ShowFilter show={show} setShow={setShow} counts={shows} /></span>}
      </div>
      {raw && (
        <RatesPanel rates={rates} setRates={setRates} anyPop={false} graders={graders}
          sellFee={sellFee} setSellFee={setSellFee} businessDays={businessDays} setBusinessDays={setBusinessDays} />
      )}
      {err && <div className="text-sm text-rose-400">{err}</div>}
      {!listings ? <Spinner /> : (
        <>
          <div className="flex items-center gap-3 text-xs text-gray-500">
            <span>{shownRows.length} listings{listings.length === 0 && " · none yet: eBay scans pick up Riftbound cards over the next runs"}</span>
            <span title="Raw copies priced at or over the card's best graded price can't pay to grade and aren't listed">
              · raw copies at or over the best graded price left out
            </span>
            {truncated && <span className="text-amber-300" title="The answer is capped: the raw copies with the least graded value per dollar were dropped">· capped: weakest raw deals not shown</span>}
            {odds && <CheckAll listingIds={toCheck} />}
          </div>
          <div className="overflow-x-auto rounded-lg border border-gray-800">
            <table className="text-sm min-w-full">
              <thead className="bg-gray-900 text-xs text-gray-400">
                <tr>
                  <th className="text-left font-normal px-3 py-2">Listing</th>
                  {signedIn && <th className="text-left font-normal px-2">Action</th>}
                  <th className="text-left font-normal px-2">Seller</th>
                  <th className="text-right font-normal px-2">Price + ship</th>
                  <th className="text-right font-normal px-2">Ends</th>
                  {odds && <th className="text-left font-normal px-2" title="The pre-grader's centering read and grade odds (raw eBay copies)">Centering</th>}
                  {raw ? (
                    <>
                      <th className="text-right font-normal px-2">Raw market</th>
                      {RB_GRADERS.map((g) => <th key={g} className="text-right font-normal px-2">{g.toUpperCase()} EV</th>)}
                      <th className="text-right font-normal px-2" title={`Most to pay (all in) for the best grader to still return ${pct(minRoi)}`}>Max all-in</th>
                    </>
                  ) : (
                    <>
                      <th className="text-right font-normal px-2">Grade</th>
                      <th className="text-right font-normal px-2">PriceCharting</th>
                      <th className="text-right font-normal px-2">Under market</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {shownRows.map((r) => {
                  const day = tab === "board" ? dayLabel(r.l.ends_at) : "";
                  const header = day !== lastDay ? day : "";
                  lastDay = day;
                  return [
                    header && (
                      <tr key={`day-${header}`} className="bg-gray-950">
                        <td colSpan={cols} className="px-3 py-1.5 text-xs font-medium text-gray-300 border-t border-gray-800">{header}</td>
                      </tr>
                    ),
                    <tr key={r.l.source + r.l.listing_id} className="border-t border-gray-900 align-top">
                      <td className="px-3 py-2">
                        <div className="flex gap-2 items-start min-w-[16rem]">
                          {(r.l.image_url || r.l.card_image_url) && (
                            <img src={r.l.image_url || r.l.card_image_url || ""} alt="" loading="lazy" className="w-10 rounded" />
                          )}
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-1">
                              <Link to={`/cards/${r.l.display_key}`} className="text-gray-100 hover:text-white">{r.l.name}</Link>
                              <RbTierChip tier={r.l.champion_tier} champion={r.l.champion} />
                              <WatchButton displayKey={r.l.display_key} compact />
                            </div>
                            <div className="flex flex-wrap items-center gap-1 text-xs text-gray-500">
                              <KindBadge kind={r.l.kind} />
                              <span className="uppercase">{r.l.set_code}</span>
                              <span>{r.l.printed_number}</span>
                              <span>· {r.l.source === "ebay" ? "eBay" : "Fanatics"}</span>
                            </div>
                            {r.l.url
                              ? <a href={r.l.url} target="_blank" rel="noreferrer" className="block text-[11px] text-gray-500 hover:text-gray-300 truncate max-w-md">{r.l.title} ↗</a>
                              : <div className="text-[11px] text-gray-600 truncate max-w-md">{r.l.title}</div>}
                          </div>
                        </div>
                      </td>
                      {signedIn && (
                        <td className="px-2 py-2">
                          {r.l.source === "ebay" ? (
                            <ActionCell listingId={r.l.listing_id} displayKey={r.l.display_key} priceCents={r.l.price_cents} review={reviewOf(r.l)}
                              suggestCents={r.max != null && r.max > 0 ? Math.round(r.max) : undefined}
                              shown={{ all_in_cents: r.allIn, max_cents: r.max, best: r.best, ev_cents: r.best ? r.ev[r.best]!.evCents : null }}
                              onChange={(v) => setRv((m) => ({ ...m, [r.l.listing_id]: v }))} />
                          ) : <span className="text-gray-700">—</span>}
                        </td>
                      )}
                      <td className="px-2 py-2 text-xs whitespace-nowrap">
                        {r.l.seller ? (
                          consigners.has(r.l.seller)
                            ? <button onClick={() => { const p = new URLSearchParams(params); p.delete("tab"); p.set("view", "board"); p.set("seller", r.l.seller!); setParams(p, { replace: true }); }} className="text-indigo-300 hover:underline" title="Consigner board for this seller">{r.l.seller}</button>
                            : <span className="text-gray-400">{r.l.seller}</span>
                        ) : <span className="text-gray-700">–</span>}
                      </td>
                      <td className="text-right px-2 py-2 tabular-nums text-gray-200 whitespace-nowrap">
                        {usd(r.allIn)}
                        {r.l.bid_count != null && r.l.marketplace !== "fixed" && <div className="text-[11px] text-gray-500">{r.l.bid_count} bids</div>}
                      </td>
                      <td className="text-right px-2 py-2 text-gray-400 whitespace-nowrap">{timeLeft(r.l.ends_at)}</td>
                      {odds && (
                        <td className="px-2 py-2">
                          {r.l.source !== "ebay" ? <span className="text-gray-700">—</span>
                            : r.l.grade_odds ? <GradeOddsBadge o={r.l.grade_odds} compact />
                            : <CheckCentering listingId={r.l.listing_id} photos={r.l.image_count} />}
                        </td>
                      )}
                      {raw ? (
                        <>
                          <td className="text-right px-2 py-2 tabular-nums text-gray-400 whitespace-nowrap">
                            {usd(r.l.pc_raw_cents ?? r.l.tcgplayer_cents)}
                            {r.vsMarket != null && <div className={`text-[11px] ${r.vsMarket > 0 ? "text-emerald-500" : "text-gray-600"}`}>{r.vsMarket > 0 ? `${pct(r.vsMarket)} under` : `${pct(-r.vsMarket)} over`}</div>}
                          </td>
                          {RB_GRADERS.map((g) => <EvCell key={g} ev={r.ev[g]} best={r.best === g} priced={false} />)}
                          <td className="text-right px-2 py-2 tabular-nums whitespace-nowrap">
                            {r.max == null ? <span className="text-gray-700">—</span>
                              : <span className={r.max >= r.allIn ? "text-emerald-400" : "text-gray-400"}>{usd(Math.max(0, r.max))}</span>}
                            {r.best && <div className="text-[11px] text-gray-500">{r.best.toUpperCase()}</div>}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="text-right px-2 py-2 text-gray-300 whitespace-nowrap">{GRADE_LABEL(r.l.grade_key)}</td>
                          <td className="text-right px-2 py-2 tabular-nums text-gray-400">{usd(r.l.graded[GRADED_KEY[r.l.grade_key] ?? ""])}</td>
                          <td className="text-right px-2 py-2 tabular-nums">
                            {r.vsMarket == null ? <span className="text-gray-700">—</span>
                              : <span className={r.vsMarket > 0 ? "text-emerald-400" : "text-rose-400"}>{r.vsMarket > 0 ? `${pct(r.vsMarket)} under` : `${pct(-r.vsMarket)} over`}</span>}
                          </td>
                        </>
                      )}
                    </tr>,
                  ];
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
