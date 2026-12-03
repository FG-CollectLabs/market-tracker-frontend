import { useEffect, useMemo, useState } from "react";
import { fetchBidMarket, type BidClass, type BidMarket, type BidMarketCell, type BidMarketRow } from "../lib/api";
import { Spinner } from "./Spinner";

// Price vs market on raw bids: what wins cost and what losses went for, as a
// share of raw market, by whether grading was worth it and by price band.

const pm = (v?: number | null) => (v == null ? "–" : `${Math.round(v * 100)}%`);
const usd = (c?: number | null) => (c == null ? "–" : `$${(c / 100).toLocaleString(undefined, { minimumFractionDigits: c < 1000 ? 2 : 0, maximumFractionDigits: c < 1000 ? 2 : 0 })}`);
const tone = (v?: number | null) => (v == null ? "text-gray-500" : v < 0.95 ? "text-emerald-300" : v > 1.2 ? "text-amber-300" : "text-gray-200");
const th = "py-1.5 px-2 font-medium", thr = `${th} text-right`, td = "py-1 px-2", tdr = `${td} text-right tabular-nums`;

const CLASSES: [BidClass | "all", string, string][] = [
  ["grade", "Worth grading", "the grading value shown at bid beat the raw market"],
  ["no_grade", "Not worth grading", "grading value at or under raw market: a raw buy"],
  ["unknown", "No grading EV shown", "bid without a grading EV on the board (or an eBay purchase with no bid)"],
  ["all", "All raw bids", ""],
];

function ClassTable({ cells, bands }: { cells: BidMarketCell[]; bands: string[] }) {
  const by = new Map(cells.map((c) => [c.band, c]));
  const rows = [...bands, "all"].map((b) => by.get(b)).filter((c): c is BidMarketCell => !!c);
  return (
    <table className="w-full text-xs">
      <thead className="text-gray-500 text-left"><tr>
        <th className={th}>Raw market</th>
        <th className={thr}>Won / lost</th>
        <th className={thr}>Win rate</th>
        <th className={thr} title="Item price paid ÷ raw market on wins: median (25th–75th percentile)">Paid on wins</th>
        <th className={thr} title="Final price ÷ raw market on the ones you lost (median)">Lost at</th>
        <th className={thr} title="What copies went for, won or lost: the 75th percentile is roughly what wins 3 in 4">To win ~3 in 4</th>
        <th className={thr} title="Your max bid ÷ raw market (median)">Your max</th>
        <th className={thr} title="The most grading justified paying all-in, ÷ raw market (median)">Grading break-even</th>
      </tr></thead>
      <tbody>{rows.map((c) => (
        <tr key={c.band} className={`border-t border-gray-800 ${c.band === "all" ? "font-medium" : ""}`}>
          <td className={`${td} text-gray-300`}>{c.band === "all" ? "All" : c.band}</td>
          <td className={tdr}>{c.won} / {c.lost}</td>
          <td className={tdr}>{pm(c.win_rate)}</td>
          <td className={`${tdr} ${tone(c.won_median)}`}>{pm(c.won_median)}{c.won > 1 && <span className="text-gray-500 font-normal"> ({pm(c.won_p25)}–{pm(c.won_p75)})</span>}</td>
          <td className={`${tdr} ${tone(c.lost_median)}`}>{pm(c.lost_median)}</td>
          <td className={`${tdr} ${tone(c.clear_p75)}`}>{pm(c.clear_p75)}</td>
          <td className={tdr}>{pm(c.max_median)}</td>
          <td className={tdr}>{pm(c.grade_median)}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

export default function BidPriceVsMarket() {
  const [d, setD] = useState<BidMarket | null>(null);
  const [err, setErr] = useState("");
  const [days, setDays] = useState(365);
  const [cls, setCls] = useState<BidClass | "all">("all");
  const [showRows, setShowRows] = useState(false);
  useEffect(() => { setD(null); setErr(""); fetchBidMarket(days).then(setD).catch((e) => setErr(String(e))); }, [days]);
  const rows = useMemo(() => (d?.rows ?? []).filter((r) => cls === "all" || r.class === cls), [d, cls]);
  if (err) return <div className="text-xs text-rose-400 break-all">{err}</div>;
  if (!d) return <div className="text-xs text-gray-500 flex items-center gap-2"><Spinner /> Loading price vs market…</div>;
  const cells = d.cells.filter((c) => c.class === cls);
  const counts = (k: BidClass | "all") => d.cells.find((c) => c.class === k && c.band === "all");
  return (
    <section className="rounded-lg border border-gray-800 bg-gray-900 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-gray-200">Price vs market</span>
        <span className="text-xs text-gray-500">raw bids with a result · paid on wins, final price on losses, ÷ raw market</span>
        <span className="ml-auto flex gap-1 text-xs">{[90, 180, 365].map((n) => (
          <button key={n} onClick={() => setDays(n)} className={`rounded px-2 py-0.5 ${days === n ? "bg-gray-700 text-white" : "text-gray-400 hover:text-gray-200"}`}>{n} d</button>
        ))}</span>
      </div>
      <div className="flex flex-wrap gap-1 text-xs">{CLASSES.map(([k, l, t]) => {
        const c = counts(k);
        return (
          <button key={k} title={t} onClick={() => setCls(k)}
            className={`rounded border px-2 py-1 ${cls === k ? "border-indigo-500 bg-indigo-950/50 text-indigo-100" : "border-gray-700 text-gray-400 hover:text-gray-200"}`}>
            {l} <span className="text-gray-500">{c ? c.won + c.lost : 0}</span>
          </button>
        );
      })}</div>
      {cells.length === 0 ? <div className="text-xs text-gray-500">No priced bids with a result here yet.</div> : (
        <div className="overflow-x-auto"><ClassTable cells={cells} bands={d.bands} /></div>
      )}
      <div className="text-[11px] text-gray-500 max-w-4xl">
        {d.method}{d.unpriced > 0 && <> {d.unpriced} bid{d.unpriced === 1 ? "" : "s"} left out: no price or no raw market.</>}
      </div>
      <button onClick={() => setShowRows((v) => !v)} className="text-xs text-indigo-300 hover:text-indigo-200">
        {showRows ? "Hide" : "Show"} the {rows.length} bid{rows.length === 1 ? "" : "s"}
      </button>
      {showRows && <BidRows rows={rows} />}
    </section>
  );
}

function BidRows({ rows }: { rows: BidMarketRow[] }) {
  return (
    <div className="overflow-x-auto max-h-[28rem] overflow-y-auto">
      <table className="w-full text-xs">
        <thead className="text-gray-500 text-left sticky top-0 bg-gray-900"><tr>
          <th className={th}>Date</th><th className={th}>Card</th><th className={th}>Result</th>
          <th className={thr}>Price</th><th className={thr}>Raw market</th><th className={thr}>÷ market</th>
          <th className={thr}>Your max</th><th className={thr}>Grading break-even</th><th className={thr}>PSA 10 odds</th><th className={th}>In hand</th>
        </tr></thead>
        <tbody>{rows.slice(0, 500).map((r) => (
          <tr key={r.listing_id} className="border-t border-gray-800">
            <td className={`${td} text-gray-500 whitespace-nowrap`}>{r.at.slice(0, 10)}</td>
            <td className={`${td} max-w-[22rem]`}>
              {r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="block truncate text-indigo-300/80 hover:text-indigo-200">{r.card_name ? `${r.card_name} · ${r.set_code ?? ""}` : r.title}</a>
                : <span className="block truncate text-gray-300">{r.card_name ?? r.title}</span>}
              {r.seller && <span className="text-[10px] text-gray-500">{r.seller}{r.no_bid ? " · bought without a bid here" : ""}</span>}
            </td>
            <td className={`${td} ${r.result === "won" ? "text-emerald-300" : "text-gray-400"}`}>{r.result}</td>
            <td className={tdr} title={r.all_in_cents != null ? `all-in with shipping ${usd(r.all_in_cents)}` : undefined}>{usd(r.price_cents)}</td>
            <td className={tdr} title={r.market_from === "board" ? "what the board showed when you bid" : "PriceCharting raw that week"}>{usd(r.market_cents)}</td>
            <td className={`${tdr} ${tone(r.ratio)}`}>{pm(r.ratio)}</td>
            <td className={tdr}>{pm(r.max_ratio)}</td>
            <td className={tdr}>{pm(r.grade_ratio)}</td>
            <td className={tdr}>{pm(r.p10)}</td>
            <td className={`${td} text-gray-400`}>{r.in_hand?.replace("_", " ") ?? "–"}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
