import { useEffect, useState } from "react";
import { fetchPsa10Gaps, type Psa10Gap } from "../lib/api";
import { boardAgeText } from "../lib/boardMeta";
import { MiniSpinner } from "./Spinner";

// The PSA 10 gap report (collectibles-hq#76, R19): live auctions on the
// Consigner boards where the pre-grader's own PSA 10 odds and the tracker's
// adjusted odds (the pre-grader's change moved onto the card's PSA gem rate,
// which EV and max bid use) differ by more than 5 points. Read-only, from
// the saved boards: nothing about EV or bids changes.
const pct = (v?: number) => (v == null ? "–" : `${Math.round(v * 100)}%`);
const usd = (c?: number) => (c == null ? "–" : `$${(c / 100).toFixed(2)}`);

export default function Psa10GapReport() {
  const [data, setData] = useState<{ built_at: string; rows: Psa10Gap[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setErr(null);
    fetchPsa10Gaps(0.05)
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setErr(/^404/.test(e.message) ? "Needs the tracker update (not deployed yet)." : /board_building|^503/.test(e.message) ? "The board is still being built: try again in a minute." : e.message));
    return () => { live = false; };
  }, [tick]);
  return (
    <div className="rounded-lg border border-gray-800 bg-gray-900 p-3 space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2 text-gray-300">
        <span className="font-medium text-white">PSA 10 gaps</span>
        <span className="text-gray-500">live auctions where the pre-grader's PSA 10 odds and the tracker's adjusted odds (used for EV and max bid) differ by more than 5 points</span>
        {data && <span className="text-gray-500">· data {boardAgeText(Date.parse(data.built_at), Date.now())}</span>}
        <button onClick={() => setTick((n) => n + 1)} className="text-indigo-300 hover:text-indigo-200">Reload</button>
      </div>
      {err && <div className="text-amber-300">{err}</div>}
      {!data && !err && <div className="text-gray-500 flex items-center gap-2"><MiniSpinner /> Loading…</div>}
      {data && data.rows.length === 0 && <div className="text-gray-500">No live auction differs by more than 5 points.</div>}
      {data && data.rows.length > 0 && (
        <table className="w-full">
          <thead className="text-gray-500 text-left">
            <tr>
              <th className="py-1 pr-2 font-medium">Card</th>
              <th className="py-1 px-2 font-medium">Ends</th>
              <th className="py-1 px-2 font-medium text-right" title="The pre-grader's own PSA 10 odds for the copy, against its prior for the card">Pre-grader</th>
              <th className="py-1 px-2 font-medium text-right" title="The card's PSA gem rate moved by the pre-grader's change: what EV and max bid use">Tracker (gem rate →)</th>
              <th className="py-1 px-2 font-medium text-right">Gap</th>
              <th className="py-1 px-2 font-medium text-right">Max bid</th>
              <th className="py-1 pl-2 font-medium text-right">PSA EV</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.listing_id} className="border-t border-gray-800">
                <td className="py-1 pr-2 text-gray-200">
                  {r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="hover:text-indigo-300">{r.name}</a> : r.name}
                  <span className="text-gray-500"> {r.set_code} #{r.number}</span>
                </td>
                <td className="py-1 px-2 text-gray-400 whitespace-nowrap">{r.ends_at ? new Date(r.ends_at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : ""}</td>
                <td className="py-1 px-2 text-right tabular-nums text-gray-300">{r.pregrader_prior != null ? `${pct(r.pregrader_prior)} → ` : ""}{pct(r.pregrader_p10)}</td>
                <td className="py-1 px-2 text-right tabular-nums text-gray-100">{r.gem_rate ? `${pct(r.gem_rate)} → ` : ""}{pct(r.adjusted_p10)}</td>
                <td className="py-1 px-2 text-right tabular-nums text-amber-300">{Math.round(r.gap_pts)} pts</td>
                <td className="py-1 px-2 text-right tabular-nums text-gray-200">{usd(r.max_bid_cents)}</td>
                <td className="py-1 pl-2 text-right tabular-nums text-gray-300">{usd(r.ev_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
