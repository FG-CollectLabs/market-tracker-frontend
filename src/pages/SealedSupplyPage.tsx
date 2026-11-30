import { useEffect, useMemo, useState } from "react";
import { fetchSealedSupply, type SealedSupplyRow } from "../lib/api";
import { Spinner, ErrorMsg } from "../components/Spinner";
import { usd } from "./SealedTimingPage";

// TCGplayer supply and demand per sealed product: units listed, units sold,
// days of supply, sell-through, relisting, and the trend of each.

const KIND: Record<string, string> = { etb: "ETB", pc_etb: "PC ETB", booster_box: "Box", booster_bundle: "Bundle", booster_pack: "Pack" };
type SortKey = "days" | "sell" | "sold" | "trend" | "units7" | "relist";
const SORTS: Record<SortKey, [string, (x: SealedSupplyRow) => number | undefined, 1 | -1]> = {
  days: ["fewest days of supply", (x) => x.days_of_supply, 1],
  sell: ["highest sell-through", (x) => x.sell_through_30d, -1],
  sold: ["most sold (30d)", (x) => x.sold_30d, -1],
  trend: ["sales rising fastest", (x) => x.sold_trend_4w, -1],
  units7: ["supply shrinking fastest", (x) => x.units_change_7d, 1],
  relist: ["most relisting", (x) => x.relist_rate_7d, -1],
};
const pct = (v?: number, signed = false) => (v == null ? "–" : `${signed && v > 0 ? "+" : ""}${(v * 100).toFixed(0)}%`);

export default function SealedSupplyPage() {
  const [game, setGame] = useState("pokemon");
  const [rows, setRows] = useState<SealedSupplyRow[]>([]);
  const [meta, setMeta] = useState<{ last?: string; method: string }>({ method: "" });
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState("");
  const [sort, setSort] = useState<SortKey>("days");
  const [q, setQ] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true); setErr("");
    fetchSealedSupply(game).then((r) => { if (live) { setRows(r.products); setMeta({ last: r.last_refresh, method: r.method }); } })
      .catch((e) => live && setErr(String(e))).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [game]);

  const shown = useMemo(() => {
    const [, f, dir] = SORTS[sort];
    const ql = q.toLowerCase();
    return rows.filter((x) => (!kind || x.kind === kind) && (!ql || `${x.name} ${x.set_name} ${x.set_code}`.toLowerCase().includes(ql)))
      .sort((a, b) => { const va = f(a), vb = f(b); if (va == null) return 1; if (vb == null) return -1; return dir * (va - vb); });
  }, [rows, kind, sort, q]);
  const sel = "rounded border border-gray-700 bg-gray-900 px-2 py-1";

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 text-sm text-gray-200">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Sealed supply &amp; demand</h1>
        <span className="text-xs text-gray-500">TCGplayer · {meta.last ? `read ${new Date(meta.last).toLocaleString()}` : "not read yet"} · daily</span>
        {loading && <Spinner />}
      </header>
      <div className="flex flex-wrap items-center gap-2">
        <select value={game} onChange={(e) => setGame(e.target.value)} className={sel}><option value="pokemon">Pokémon</option><option value="mtg">Magic</option><option value="riftbound">Riftbound</option></select>
        <select value={kind} onChange={(e) => setKind(e.target.value)} className={sel}><option value="">every kind</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={sel}>{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search" className={`${sel} w-48`} />
        <span className="text-xs text-gray-500">{shown.length} products</span>
      </div>
      {err && <ErrorMsg msg={err} />}
      {!loading && rows.length === 0 && !err && <p className="text-gray-500">No readings yet: the first daily read (08:00 UTC) fills this in.</p>}
      {shown.length > 0 && (
        <div className="overflow-x-auto rounded border border-gray-800">
          <table className="w-full">
            <thead className="text-left text-xs text-gray-400"><tr>
              <th className="px-3 py-2">Product</th>
              <th className="px-2 text-right" title="TCGplayer market price (latest day) · cheapest unit landed">Market · low</th>
              <th className="px-2 text-right" title="Units in standard listings (custom listings, often opened or partial, aside) · listings · sellers">Listed</th>
              <th className="px-2 text-right" title="Units listed now vs a week ago">7d supply</th>
              <th className="px-2 text-right" title="Units sold in 7 / 30 days">Sold 7d · 30d</th>
              <th className="px-2 text-right" title="Last 4 weeks' units sold vs the 4 before">Sales trend</th>
              <th className="px-2 text-right" title="Units listed ÷ 30-day daily sales">Days of supply</th>
              <th className="px-2 text-right" title="30-day units sold ÷ (units listed now + those sold)">Sell-through</th>
              <th className="px-3 text-right" title="New listings in 7 days · share from sellers whose listing had just gone (relisted)">New 7d · relisted</th>
            </tr></thead>
            <tbody>
              {shown.map((x) => (
                <tr key={x.product_id} className="border-t border-gray-800">
                  <td className="px-3 py-1.5">
                    <a href={`https://www.tcgplayer.com/product/${x.tcgplayer_product_id}`} target="_blank" rel="noreferrer" className="hover:text-indigo-300">{x.name}</a>
                    <div className="text-xs text-gray-500">{x.set_name} · {KIND[x.kind] ?? x.kind}</div>
                  </td>
                  <td className="px-2 text-right tabular-nums">{usd(x.market_cents)}<div className="text-xs text-gray-500">{usd(x.low_cents)}</div></td>
                  <td className="px-2 text-right tabular-nums">{x.units.toLocaleString()}<div className="text-xs text-gray-500">{x.listings} · {x.sellers} sellers</div></td>
                  <td className={`px-2 text-right tabular-nums ${x.units_change_7d == null ? "" : x.units_change_7d <= -0.1 ? "text-emerald-300" : x.units_change_7d >= 0.1 ? "text-rose-300" : ""}`}>{pct(x.units_change_7d, true)}</td>
                  <td className="px-2 text-right tabular-nums">{x.sold_7d.toLocaleString()} · {x.sold_30d.toLocaleString()}</td>
                  <td className={`px-2 text-right tabular-nums ${x.sold_trend_4w == null ? "" : x.sold_trend_4w >= 0.15 ? "text-emerald-300" : x.sold_trend_4w <= -0.15 ? "text-rose-300" : ""}`}>{pct(x.sold_trend_4w, true)}</td>
                  <td className={`px-2 text-right tabular-nums ${x.days_of_supply == null ? "" : x.days_of_supply <= 14 ? "text-emerald-300" : x.days_of_supply >= 60 ? "text-rose-300" : "text-amber-300"}`}>{x.days_of_supply == null ? "–" : Math.round(x.days_of_supply)}</td>
                  <td className="px-2 text-right tabular-nums">{pct(x.sell_through_30d)}</td>
                  <td className="px-3 text-right tabular-nums">{x.new_listings_7d} · {pct(x.relist_rate_7d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {meta.method && <p className="text-xs text-gray-500">{meta.method}</p>}
    </div>
  );
}
