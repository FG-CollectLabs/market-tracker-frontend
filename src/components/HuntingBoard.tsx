import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { fetchHunting, setHunting, type HitReview, type HuntingBoard as Board, type HuntingCopy } from "../lib/api";
import { Spinner, ErrorMsg } from "./Spinner";
import ActionCell, { ShowFilter, countShows, showOf, type Show } from "./ActionCell";
import GradeOddsBadge from "./GradeOddsBadge";
import { CheckCentering } from "./CheckCentering";
import { CheckAll } from "./BoardTools";
import { cardThumb } from "../lib/thumb";

// Hunting: watchlist cards being actively hunted (any game) and every live
// copy of them from any seller. Their eBay searches run first and their raw
// copies with a front and back photo are sent to the pre-grader first.

const usd = (c: number | null | undefined) => (c == null ? "—" : c >= 100000 ? `$${Math.round(c / 100).toLocaleString()}` : `$${(c / 100).toFixed(2)}`);
const SRC: Record<string, string> = { tcgplayer: "TCGplayer", ebay: "eBay sold median", pricecharting: "PriceCharting" };

function endsIn(iso: string | null, now: number) {
  if (!iso) return "";
  const m = Math.round((new Date(iso).getTime() - now) / 60000);
  if (m < 60) return `${m}m`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${Math.round(m / 1440)}d`;
}

export default function HuntingBoard() {
  const [b, setB] = useState<Board | null>(null);
  const [err, setErr] = useState("");
  const [graded, setGraded] = useState(false);
  const [card, setCard] = useState("");
  const [show, setShow] = useState<Show>("open");
  const [rv, setRv] = useState<Record<string, HitReview | undefined>>({});
  const [busy, setBusy] = useState("");
  const now = Date.now();

  const load = () => { setErr(""); fetchHunting(graded).then((x) => { setB(x); setRv({}); }).catch((e) => setErr(String(e))); };
  useEffect(load, [graded]);

  const reviewOf = (x: HuntingCopy) => (x.listing_id in rv ? rv[x.listing_id] : x.review);
  const byKey = useMemo(() => Object.fromEntries((b?.cards ?? []).map((c) => [c.display_key, c])), [b]);
  const copies = useMemo(() => (b?.copies ?? []).filter((x) => !card || x.display_key === card), [b, card]);
  const counts = useMemo(() => countShows(copies, reviewOf), [copies, rv]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = copies.filter((x) => show === "all" || showOf(reviewOf(x)) === show);
  const toCheck = shown.filter((x) => x.source === "ebay" && x.grade_key === "raw" && !x.grade_odds && x.image_count >= 2).map((x) => x.listing_id);

  const unhunt = async (key: string) => {
    setBusy(key);
    try { await setHunting([key], false); load(); } catch (e) { setErr(String(e)); } finally { setBusy(""); }
  };

  if (err) return <ErrorMsg msg={err} />;
  if (!b) return <Spinner />;
  return (
    <div className="space-y-4 text-xs">
      <p className="text-gray-400 max-w-4xl">
        Cards you&apos;re actively hunting, more than watching: every live copy from any seller, auctions by end time, then Buy Now cheapest
        against the raw market. Their eBay searches run first every time, and their raw copies with a front and back photo go to the
        pre-grader before anything else. Mark a card with <span className="text-amber-300">Hunt</span> on the Cards view.
      </p>
      {b.cards.length === 0 ? <p className="text-gray-500">Nothing hunted yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="text-gray-500 text-left">
              <tr>
                <th className="py-1 pr-3 font-medium">Card</th>
                <th className="py-1 px-2 font-medium text-right">Raw</th>
                <th className="py-1 px-2 font-medium text-right">PSA 10</th>
                <th className="py-1 px-2 font-medium text-right">Live</th>
                <th className="py-1 px-2 font-medium text-right" title="Raw eBay copies with a front and back photo">Gradable</th>
                <th className="py-1 px-2 font-medium text-right" title="Sent to the pre-grader">Checked</th>
                <th className="py-1 px-2 font-medium text-right">Auctions</th>
                <th className="py-1 px-2 font-medium text-right">Ending 24h</th>
                <th className="py-1 pl-2" />
              </tr>
            </thead>
            <tbody>
              {b.cards.map((c) => (
                <tr key={c.display_key} className={`border-t border-gray-800 ${card === c.display_key ? "bg-indigo-950/40" : ""}`}>
                  <td className="py-1 pr-3">
                    <button onClick={() => setCard(card === c.display_key ? "" : c.display_key)} className="flex items-center gap-2 text-left text-gray-200 hover:text-indigo-300">
                      {c.image_url && <img src={cardThumb(c.image_url)} alt="" className="h-8 w-6 object-cover rounded" loading="lazy" />}
                      <span>{c.name} <span className="text-gray-500">{c.set_code.toUpperCase()} {c.printed_number}</span></span>
                    </button>
                  </td>
                  <td className="py-1 px-2 text-right tabular-nums text-gray-300" title={c.raw_source ? SRC[c.raw_source] : "no price yet"}>
                    {usd(c.raw_cents)}{c.raw_source === "ebay" && <span className="text-gray-500"> eBay</span>}
                  </td>
                  <td className="py-1 px-2 text-right tabular-nums text-gray-300">{usd(c.psa10_cents)}</td>
                  <td className="py-1 px-2 text-right tabular-nums">{c.live}</td>
                  <td className="py-1 px-2 text-right tabular-nums">{c.gradable}</td>
                  <td className="py-1 px-2 text-right tabular-nums">{c.checked}</td>
                  <td className="py-1 px-2 text-right tabular-nums">{c.auctions}</td>
                  <td className={`py-1 px-2 text-right tabular-nums ${c.ending_24h ? "text-amber-300" : ""}`}>{c.ending_24h}</td>
                  <td className="py-1 pl-2 text-right whitespace-nowrap">
                    <Link to={`/cards/${encodeURIComponent(c.display_key)}`} className="text-indigo-300 hover:text-indigo-200">card</Link>
                    <button onClick={() => unhunt(c.display_key)} disabled={busy === c.display_key} className="ml-2 text-gray-500 hover:text-red-400 disabled:opacity-50">stop hunting</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <ShowFilter show={show} setShow={setShow} counts={counts} />
        <label className="flex items-center gap-1 text-gray-400">
          <input type="checkbox" checked={graded} onChange={(e) => setGraded(e.target.checked)} /> include graded copies
        </label>
        {card && <button onClick={() => setCard("")} className="text-indigo-300 hover:text-indigo-200">all cards</button>}
        {toCheck.length > 0 && <CheckAll listingIds={toCheck} />}
        <span className="text-gray-500">{shown.length} copies{b.truncated ? " (capped)" : ""}</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="text-gray-500 text-left">
            <tr>
              <th className="py-1 pr-2 font-medium" />
              <th className="py-1 pr-3 font-medium">Copy</th>
              <th className="py-1 px-2 font-medium">Seller</th>
              <th className="py-1 px-2 font-medium text-right">Price + ship</th>
              <th className="py-1 px-2 font-medium text-right" title="All-in ÷ the card's raw market">Vs raw</th>
              <th className="py-1 px-2 font-medium">Ends</th>
              <th className="py-1 px-2 font-medium">Centering</th>
              <th className="py-1 pl-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => {
              const c = byKey[x.display_key];
              return (
                <tr key={x.source + x.listing_id} className="border-t border-gray-800 align-top">
                  <td className="py-1 pr-2">{x.image_url && <img src={x.image_url} alt="" className="h-12 w-9 object-cover rounded" loading="lazy" />}</td>
                  <td className="py-1 pr-3 max-w-md">
                    <div className="text-gray-300">{c ? `${c.name} ${c.printed_number}` : x.display_key}
                      {x.grade_key !== "raw" && <span className="ml-1 px-1 rounded border border-gray-700 text-[10px] text-gray-300">{x.grade_key}</span>}</div>
                    {x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="text-gray-500 hover:text-indigo-300 line-clamp-1">{x.title ?? x.listing_id}</a>
                      : <span className="text-gray-500">{x.title}</span>}
                  </td>
                  <td className="py-1 px-2 text-gray-400">{x.seller ?? x.source}</td>
                  <td className="py-1 px-2 text-right tabular-nums text-gray-200 whitespace-nowrap">
                    {usd(x.price_cents)}{x.shipping_cents > 0 && <span className="text-gray-500"> + {usd(x.shipping_cents)}</span>}
                  </td>
                  <td className={`py-1 px-2 text-right tabular-nums ${x.vs_raw != null && x.vs_raw <= 0.9 ? "text-emerald-300" : x.vs_raw != null && x.vs_raw > 1.2 ? "text-rose-300" : "text-gray-300"}`}>
                    {x.vs_raw != null ? `${x.vs_raw.toFixed(2)}×` : "—"}
                  </td>
                  <td className="py-1 px-2 whitespace-nowrap text-gray-300">
                    {x.marketplace === "auction" ? <>{endsIn(x.ends_at, now)}{x.bid_count != null && <span className="text-gray-500"> · {x.bid_count} bids</span>}</> : <span className="text-gray-500">Buy Now</span>}
                  </td>
                  <td className="py-1 px-2">
                    {x.source === "ebay" && x.grade_key === "raw"
                      ? x.grade_odds ? <GradeOddsBadge o={x.grade_odds} compact /> : <CheckCentering listingId={x.listing_id} photos={x.image_count} />
                      : <span className="text-gray-700">—</span>}
                  </td>
                  <td className="py-1 pl-2">
                    {x.source === "ebay"
                      ? <ActionCell listingId={x.listing_id} displayKey={x.display_key} priceCents={x.price_cents} review={reviewOf(x)}
                          shown={{ all_in_cents: x.price_cents + x.shipping_cents, vs_raw: x.vs_raw ?? null }}
                          onChange={(v) => setRv((m) => ({ ...m, [x.listing_id]: v }))} />
                      : <span className="text-gray-700">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
