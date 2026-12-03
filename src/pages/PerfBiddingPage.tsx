import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchBids, type BidStats } from "../lib/api";
import BidPriceVsMarket from "../components/BidPriceVsMarket";
import { Tile } from "../components/BidsResults";

// Bidding performance: how the bids went against raw market. Results are
// entered on Watchlist › Bids & results (wins come in from eBay purchases).

const pc = (v?: number | null) => (v == null ? "–" : `${Math.round(v * 100)}%`);

export default function PerfBiddingPage() {
  const [s, setS] = useState<BidStats | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { fetchBids(365).then((d) => setS(d.stats)).catch((e) => setErr(String(e))); }, []);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-white">Bidding</h1>
        <p className="text-sm text-gray-400 max-w-4xl">
          What it took to win raw copies, as a share of raw market: wins at what you paid, losses at what they went for. Split by whether
          grading was worth it when you bid (the board&apos;s grading value beat raw market) and by the card&apos;s price band, so max bids can
          come from our own results. Wins arrive from the eBay purchase pull; enter anything else on{" "}
          <Link to="/watchlist?view=bids" className="text-indigo-300 hover:text-indigo-200">Watchlist › Bids &amp; results</Link>.
        </p>
      </div>
      {err && <div className="text-xs text-rose-400 break-all">{err}</div>}
      {s && (
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-4">
          <Tile label="Win rate" value={pc(s.win_rate)} sub={`${s.won} won · ${s.lost} lost`} />
          <Tile label="Paid vs your max" value={pc(s.paid_vs_max)} sub="won copies: paid ÷ your max" />
          <Tile label="Gradable in hand" value={pc(s.gradable_rate)} sub={`${s.gradable} of ${s.checked_in_hand} checked`} />
          <Tile label="Bids (last year)" value={String(s.bids)} sub={`${s.no_bid} skipped`} />
        </div>
      )}
      <BidPriceVsMarket />
    </div>
  );
}
