import { AutoMore, CheckAll } from "./BoardTools";
import { OutlineFilter, OutlineScope, outlineMatches, type OutlineFilterValue } from "./OutlineCheck";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  fetchLinesWeek, fetchPhotoChecks, fetchWatchlist, watchlistPath,
  type HitReview, type LinesWeek, type PhotoCheckStatus, type TargetHit, type WatchItem,
} from "../lib/api";
import { Spinner, ErrorMsg } from "./Spinner";
import GradeOddsBadge from "./GradeOddsBadge";
import AdjEVCell, { AtSaleCell, CGCCell, OddsFlag, PSAOddsCell } from "./AdjEVCell";
import { CheckCentering } from "./HuntListings";
import ActionCell, { ExplainChip, ShowFilter, countShows, showOf, type Show } from "./ActionCell";
import { ItemNumber } from "./BidCells";
import { useOddsReload } from "../lib/useOddsReload";
import { useTabReturnRefresh } from "../lib/useTabReturnRefresh";
import { mergeRows } from "../lib/rowRefresh";
import SellerLink from "./SellerLink";
import HelpTip from "./HelpTip";
import {
  COPIES_CHOICES, DOUBT_FLAGS, LINES_TAG_LABEL, TIER_CHOICES, aiRunOrder, bestEv, cleanPhotos, copiesMatch, countClick, countLine,
  couldBeBetter, doubtFlags, flagCounts, huntMatch, lift, linesTag, oddsBucket, personConfirmed, readFindsParams, tierMatch, underMax,
  wasNow, writeFindsParams, type Bucket, type Copies, type FindsParams, type LinesTagKind, type Row, type TierChoice,
} from "../lib/rawFinds";

// Raw finds: every Raw to grade hit on the watchlist, from any eBay seller,
// in one list ranked by how much better the copy measures than the card's
// gem rate (the pre-grader's adjusted PSA 10 odds minus the public rate).
// The undervalued gradables are the measured copies well above their card.
// collectibles-hq#301: card filters (tier, hunting) and the Copies choice in
// the address, how many copies are scored / held back / not measured, lines
// tags, "could be better", the photo check, AI centering, the weekly fixes.

const usd = (c?: number | null) => (c == null ? "–" : `$${(c / 100).toFixed(2)}`);
const PAGE = 150;
const DAY = 864e5;

type Sort = "lift" | "best_ev" | "ending" | "under";
type Ending = "" | "24h" | "48h" | "week";

const TAG_CLASS: Record<LinesTagKind, string> = {
  confirmed: "border-green-800 text-green-200",
  ai: "border-violet-800 text-violet-200",
  script: "border-gray-700 text-gray-300",
  doubtful: "border-amber-700 bg-amber-950/40 text-amber-200",
};

function endsIn(iso?: string) {
  if (!iso) return "";
  const h = (new Date(iso).getTime() - Date.now()) / 3.6e6;
  if (h <= 0) return "ending";
  if (h < 1) return `${Math.round(h * 60)}m`;
  return h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`;
}

// A small tag whose reasons open on hover, keyboard focus and tap (phones have no hover).
function Tag({ label, reasons, cls }: { label: string; reasons: string[]; cls: string }) {
  return (
    <HelpTip width="w-72" help={reasons.length ? <ul className="list-disc pl-4 space-y-0.5">{reasons.map((r) => <li key={r}>{r}</li>)}</ul> : label}>
      <span tabIndex={0} className={`inline-block cursor-help whitespace-nowrap rounded border px-1 py-px text-[10px] ${cls}`}>{label}</span>
    </HelpTip>
  );
}

const keyOf = (h: TargetHit) => `${h.source}:${h.listing_id}`;

export default function RawFinds() {
  const [items, setItems] = useState<WatchItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const fp = useMemo(() => readFindsParams(params), [params]);
  const setFp = useCallback((ch: Partial<FindsParams>) => {
    setParams((cur) => writeFindsParams(new URLSearchParams(cur), { ...readFindsParams(cur), ...ch }), { replace: true });
  }, [setParams]);
  const [sort, setSort] = useState<Sort>("lift");
  const [ending, setEnding] = useState<Ending>("");
  const [evPos, setEvPos] = useState(true);
  const [aiOnly, setAiOnly] = useState(false);
  const [clean, setClean] = useState(false);
  const [show, setShow] = useState<Show>("open");
  const [shown, setShown] = useState(PAGE);
  const [rv, setRv] = useState<Record<string, HitReview | undefined>>({});
  const [photos, setPhotos] = useState<Record<string, PhotoCheckStatus> | null>(null);
  const [week, setWeek] = useState<LinesWeek | null>(null);
  const oddsReload = useOddsReload();

  useEffect(() => {
    let live = true;
    fetchWatchlist(false, true).then((r) => live && setItems(r.items)).catch((e) => live && setErr(String(e)));
    fetchLinesWeek().then((w) => live && setWeek(w), () => live && setWeek(null));
    return () => { live = false; };
  }, [oddsReload]);

  const reviewOf = (h: TargetHit) => (h.listing_id in rv ? rv[h.listing_id] : h.review);

  const all = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const seen = new Set<string>();
    for (const item of items ?? []) {
      for (const t of item.targets_detail ?? []) {
        if (t.target !== "raw_grade") continue;
        for (const h of t.hits ?? []) {
          if (h.source !== "ebay" || seen.has(h.listing_id)) continue;
          seen.add(h.listing_id);
          out.push({ item, h });
        }
      }
    }
    return out;
  }, [items]);

  // the photo check, for copies on the pre-grader (scored and held back), in the background
  const photoKeys = useMemo(() => all.filter(({ h }) => h.grade_odds?.copy_id != null).map(({ h }) => ({ source: h.source, listing_id: h.listing_id })), [all]);
  useEffect(() => {
    let live = true;
    if (photoKeys.length === 0) { setPhotos({}); return; }
    fetchPhotoChecks(photoKeys).then((p) => live && setPhotos(p), () => live && setPhotos({}));
    return () => { live = false; };
  }, [photoKeys]);

  // Refreshed pre-grades on return to the tab (an edit in the pre-grader's editor)
  const hits = useMemo(() => all.map((r) => r.h), [all]);
  const mergeItems = useCallback((rows: unknown[]) => setItems((cur) => (cur ? mergeRows(cur, rows as WatchItem[], (i) => i.display_key) : cur)), []);
  useTabReturnRefresh(hits, watchlistPath(false, true), mergeItems);

  const line = useMemo(() => countLine(all, fp.tiers, fp.hunting), [all, fp.tiers, fp.hunting]);

  const base = useMemo(() => {
    const until = ending === "24h" ? Date.now() + DAY : ending === "48h" ? Date.now() + 2 * DAY : ending === "week" ? Date.now() + 7 * DAY : Infinity;
    return all.filter(({ item, h }) => {
      if (!tierMatch(item, fp.tiers) || !huntMatch(item, fp.hunting)) return false;
      if (fp.max && !underMax(h)) return false;
      if (ending && !(h.kind === "auction" && h.ends_at && new Date(h.ends_at).getTime() < until)) return false;
      if (!copiesMatch(h, fp.copies)) return false;
      if (evPos && !((bestEv(h) ?? -1) > 0)) return false;
      if (aiOnly && !h.grade_odds?.ai?.validated) return false;
      if (clean && !cleanPhotos(photos?.[keyOf(h)])) return false;
      return true;
    });
  }, [all, fp, ending, evPos, aiOnly, clean, photos]);
  const counts = useMemo(() => countShows(base, (r) => reviewOf(r.h)), [base, rv]); // eslint-disable-line react-hooks/exhaustive-deps

  const [outlineF, setOutlineF] = useState<OutlineFilterValue>("");
  const rows = useMemo(() => {
    const out = base.filter((r) => (show === "all" || showOf(reviewOf(r.h)) === show) && outlineMatches(r.h.grade_odds, outlineF));
    const end = (h: TargetHit) => (h.kind === "auction" && h.ends_at ? new Date(h.ends_at).getTime() : Infinity);
    const val = (r: Row) => sort === "lift" ? lift(r.h) : sort === "best_ev" ? bestEv(r.h) : sort === "under" ? (r.h.max_cents - r.h.all_in_cents) / Math.max(1, r.h.max_cents) : null;
    return [...out].sort((a, b) => sort === "ending" ? end(a.h) - end(b.h) : (val(b) ?? -Infinity) - (val(a) ?? -Infinity));
  }, [base, show, rv, sort, outlineF]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setShown(PAGE), [sort, ending, fp, evPos, aiOnly, clean, show, outlineF]);

  // Check outlines, Quick confirm and AI centering: the view's copies with lines
  // (scored and held back), in the AI run order (R12, R13, R16)
  const scope = useMemo(() => aiRunOrder(
    rows.filter(({ h }) => h.grade_odds && (h.grade_odds.status === "ready" || h.grade_odds.status === "needs_manual_centering")),
    ({ item, h }) => ({ auction: h.kind === "auction", endsAt: h.ends_at, hunting: item.hunting, tier: item.tier, copyId: h.grade_odds?.copy_id, listingId: h.listing_id }),
  ).map(({ h }) => ({ source: "ebay", listing_id: h.listing_id })), [rows]);
  const flags = useMemo(() => (fp.copies === "better" ? flagCounts(rows) : null), [fp.copies, rows]);

  if (err) return <ErrorMsg msg={err} />;
  if (!items) return <div className="text-sm text-gray-500 flex items-center gap-2"><Spinner /> Loading the watchlist…</div>;

  const openBucket = (b: Bucket) => {
    const c = countClick(b);
    setFp({ copies: c.copies, max: c.max });
    setEnding(c.ending); setEvPos(c.evPos); setAiOnly(c.aiOnly); setOutlineF(c.outline); setClean(c.clean); setShow(c.show);
  };
  const toggleTier = (t: TierChoice) => {
    const n = new Set(fp.tiers);
    if (n.has(t)) n.delete(t); else n.add(t);
    setFp({ tiers: n });
  };
  const nMeasured = all.filter((r) => oddsBucket(r.h) === "scored").length;
  const sel = "rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-gray-200";
  const linkBtn = "underline decoration-dotted underline-offset-2 hover:text-white tabular-nums";
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-400 max-w-4xl">
        Every Raw to grade hit on your watchlist, from any eBay seller, ranked by how much better the copy measures than its card:
        the pre-grader's adjusted PSA 10 odds minus the public gem rate. A big positive gap on a cheap copy is the undervalued gradable.
        {" "}<span className="text-gray-500">{nMeasured} of {all.length} hits have odds from their photos; the rest show the card's gem rate until they do (use "check centering").</span>
      </p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
        <span className="flex flex-wrap items-center gap-1" role="group" aria-label="Card tier">Tier
          {TIER_CHOICES.map((t) => (
            <button key={t} onClick={() => toggleTier(t)} aria-pressed={fp.tiers.has(t)}
              className={`px-1.5 py-0.5 rounded border ${fp.tiers.has(t) ? "border-indigo-500 bg-indigo-700 text-white" : "border-gray-700 text-gray-400 hover:text-gray-200"}`}>
              {t === "none" ? "No tier" : t}
            </button>
          ))}
        </span>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={fp.hunting} onChange={(e) => setFp({ hunting: e.target.checked })} /> Hunting only</label>
        <label className="flex items-center gap-1.5">Copies
          <select value={fp.copies} onChange={(e) => setFp({ copies: e.target.value as Copies })} className={sel}>
            {COPIES_CHOICES.map(([v, l]) => <option key={v || "all"} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5">Ending
          <select value={ending} onChange={(e) => setEnding(e.target.value as Ending)} className={sel}>
            <option value="">Any (incl. Buy Now)</option><option value="24h">Auctions, next 24 hours</option>
            <option value="48h">Auctions, next 48 hours</option><option value="week">Auctions, next 7 days</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={fp.max} onChange={(e) => setFp({ max: e.target.checked })} /> At or under my max</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={evPos} onChange={(e) => setEvPos(e.target.checked)} /> Grading EV positive (PSA or CGC)</label>
        <label className="flex items-center gap-1.5" title="The pre-grader's full AI check (outline, corners and edges) has run on the copy"><input type="checkbox" checked={aiOnly} onChange={(e) => setAiOnly(e.target.checked)} /> AI validated only</label>
        <label className="flex items-center gap-1.5" title="The pre-grader's photo check (a script, no AI) passed, with a front and a back photo. A copy not checked yet isn't clean.">
          <input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} /> Clean photos, both sides{clean && photos === null ? " (checking photos…)" : ""}
        </label>
        <label className="flex items-center gap-1.5">Sort
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={sel}>
            <option value="lift">Odds above the gem rate</option><option value="best_ev">Best grading EV</option>
            <option value="under">Furthest under your max</option><option value="ending">Ending soonest</option>
          </select>
        </label>
        <ShowFilter show={show} setShow={setShow} counts={counts} />
        <span className="text-gray-500 tabular-nums">{rows.length} copies</span>
        <CheckAll listingIds={rows.filter(({ h }) => !h.grade_odds && (h.image_count == null || h.image_count >= 2)).map(({ h }) => h.listing_id)} />
        <OutlineFilter value={outlineF} onChange={setOutlineF} />
        <OutlineScope ai label="Raw finds" listings={scope} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-300">
        <span className="flex flex-wrap items-center gap-x-1.5" title="Copies at or under your max for the card, of the cards the Tier and Hunting choices keep. The other filters don't change these numbers; a click opens exactly those copies.">
          <button className={linkBtn} onClick={() => openBucket("scored")}>{line.scored} scored</button>
          <span className="text-gray-600">·</span>
          <button className={`${linkBtn} text-amber-200`} onClick={() => openBucket("held")}>{line.held} held back (lines doubtful)</button>
          <span className="text-gray-600">·</span>
          <button className={linkBtn} onClick={() => openBucket("unmeasured")}>{line.unmeasured} not measured</button>
        </span>
        {week?.available && (
          <span className="text-gray-400" title="Lines newly approved by you (by hand, Quick confirm or an approved AI proposal) in the last 7 days; each copy once">
            Last 7 days: <span className="tabular-nums text-gray-200">{week.fixed ?? 0}</span> lines fixed · <span className="tabular-nums text-green-300">{week.to_above15 ?? 0}</span> went to 15+ pts above
          </span>
        )}
      </div>
      {flags && (
        <p className="text-[11px] text-gray-500">
          Flags in this view: {Object.keys(flags).length === 0 ? "none" : Object.entries(flags).sort((a, b) => b[1] - a[1]).map(([f, n]) => <span key={f} className="mr-2 whitespace-nowrap" title={DOUBT_FLAGS[f]}>{f} {n}</span>)}
        </p>
      )}

      {rows.length === 0 ? <p className="text-sm text-gray-500">Nothing matches right now.</p> : (
        <div className="overflow-x-auto rounded-lg border border-gray-800 bg-gray-900">
          <table className="w-full text-xs">
            <thead className="text-gray-500 text-left">
              <tr>
                <th className="py-2 px-3 font-medium">Card</th>
                <th className="py-2 px-2 font-medium" title="Bid (with your max) or pass; then report won / lost">Action</th>
                <th className="py-2 px-2 font-medium">Seller</th>
                <th className="py-2 px-2 font-medium">Type</th>
                <th className="py-2 px-2 font-medium text-right" title="What it costs all-in, and your Raw to grade max for the card">Price · max</th>
                <th className="py-2 px-2 font-medium text-right" title="Adjusted PSA 10 odds minus the card's gem rate (measured copies)">Above gem</th>
                <th className="py-2 px-2 font-medium text-right">PSA 10 odds</th>
                <th className="py-2 px-2 font-medium">Pre-grade</th>
                <th className="py-2 px-2 font-medium text-right">PSA EV</th>
                <th className="py-2 px-2 font-medium text-right">CGC</th>
                <th className="py-2 px-3 font-medium text-right" title="Projected: the EVs when the slab is back from the grader and sold, on the card's release curve (expected declines, plus the rises the forecast backtest backs: IR PSA grades from month 6). Today's are in PSA EV / CGC; suggested bids never count a rise.">At sale</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map(({ item, h }) => {
                const l = lift(h);
                const under = underMax(h);
                const tag = linesTag(h.grade_odds);
                const better = couldBeBetter(h);
                const pc = photos?.[keyOf(h)];
                const fix = wasNow(h.grade_odds?.lines_fix);
                return (
                  <tr key={h.listing_id} className="border-t border-gray-800 align-top">
                    <td className="py-1.5 px-3">
                      <div className="flex gap-2 items-start min-w-[15rem]">
                        {(h.image_url || item.image_url) && <img src={h.image_url || item.image_url} alt="" loading="lazy" className="w-9 h-12 object-cover rounded border border-gray-800" />}
                        <div className="min-w-0">
                          <Link to={`/cards/${item.display_key}`} className="text-gray-100 hover:text-indigo-300">{item.name}</Link>
                          <span className="text-gray-500"> #{item.number} · {item.set_code}</span>
                          {item.tier && <span className="ml-1 text-gray-500">· {item.tier}</span>}
                          {item.hunting && <span className="ml-1 text-amber-300/80">· hunting</span>}
                          {h.image_count === 1 && <span className="ml-1.5 px-1 rounded bg-amber-900/50 text-amber-200" title="Only one photo: the back isn't shown">1 photo</span>}
                          {pc && (
                            <span className="ml-1.5">
                              <Tag label={cleanPhotos(pc) ? "photos ok" : pc.result === "not_checked" ? "photos not checked" : "photos"} reasons={pc.reasons?.length ? pc.reasons : ["Photo check passed with a front and a back photo"]}
                                cls={cleanPhotos(pc) ? "border-gray-700 text-gray-400" : "border-amber-800 text-amber-200/90"} />
                            </span>
                          )}
                          {h.url
                            ? <a href={h.url} target="_blank" rel="noreferrer" className="block truncate max-w-[22rem] text-indigo-300/80 hover:text-indigo-200">{h.title}</a>
                            : <div className="truncate max-w-[22rem] text-gray-500">{h.title}</div>}
                          <ItemNumber n={h.listing_id.split("|")[1]} />
                        </div>
                      </div>
                    </td>
                    <td className="py-1.5 px-2">
                      <ActionCell listingId={h.listing_id} displayKey={item.display_key} priceCents={h.price_cents} review={reviewOf(h)}
                        shown={{ adj_ev: h.adj_ev, odds: h.grade_odds, all_in_cents: h.all_in_cents, max_cents: h.max_cents }}
                        onChange={(r) => setRv((m) => ({ ...m, [h.listing_id]: r }))} />
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap text-gray-400"><SellerLink seller={h.seller} from={h.listing_id} /></td>
                    <td className="py-1.5 px-2 whitespace-nowrap text-gray-400">
                      {h.kind === "auction" ? <>Auction · {endsIn(h.ends_at)}{h.bids != null && <span className="text-gray-600"> · {h.bids} bids</span>}</> : "Buy Now"}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                      <span className="text-gray-100">{usd(h.all_in_cents)}</span>
                      <div className={`text-[10px] ${under ? "text-green-300/80" : "text-gray-500"}`}>max {usd(h.max_cents)}</div>
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                      {l == null ? <span className="text-gray-600">–</span>
                        : <span className={`font-semibold ${l >= 0.15 ? "text-green-300" : l > 0 ? "text-green-300/70" : "text-red-300"}`}>{l > 0 ? "+" : ""}{Math.round(l * 100)} pts</span>}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                      <PSAOddsCell ev={h.adj_ev} />
                      {oddsBucket(h) === "scored" && !personConfirmed(h.grade_odds) && <div className="text-[10px] text-gray-500">from unconfirmed lines</div>}
                      {fix && <div className="text-[10px] text-green-300/80" title="Since you fixed the lines this week">{fix}</div>}
                    </td>
                    <td className="py-1.5 px-2">
                      {tag.tag && (
                        <div className="mb-0.5 flex flex-wrap gap-1">
                          <Tag label={LINES_TAG_LABEL[tag.tag]} reasons={tag.reasons} cls={TAG_CLASS[tag.tag]} />
                          {better && <Tag label="Could be better" cls="border-sky-800 text-sky-200"
                            reasons={["Below the gem rate on lines nobody confirmed, and the pre-grader doubts them:", ...doubtFlags(h.grade_odds).map((f) => `${f}: ${DOUBT_FLAGS[f]}`)]} />}
                        </div>
                      )}
                      {h.grade_odds
                        ? <><span className="inline-flex flex-wrap items-center gap-1"><GradeOddsBadge o={h.grade_odds} compact /><OddsFlag odds={h.grade_odds} shown={h.adj_ev} /></span>
                            <ExplainChip e={h.grade_odds.explain?.PSA} /></>
                        : <CheckCentering listingId={h.listing_id} photos={h.image_count} />}
                    </td>
                    <td className="py-1.5 px-2 text-right"><AdjEVCell ev={h.adj_ev} /></td>
                    <td className="py-1.5 px-2 text-right"><CGCCell ev={h.adj_ev} /></td>
                    <td className="py-1.5 px-3 text-right"><AtSaleCell ev={h.adj_ev} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <AutoMore remaining={rows.length - shown} page={PAGE} onMore={() => setShown((v) => v + PAGE)} />
        </div>
      )}
    </div>
  );
}
