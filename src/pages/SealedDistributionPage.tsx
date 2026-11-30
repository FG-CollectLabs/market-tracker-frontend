import { useEffect, useMemo, useState } from "react";
import { fetchSealedDistribution, type DistPriceRow } from "../lib/api";
import { Spinner, ErrorMsg } from "../components/Spinner";
import { usd } from "./SealedTimingPage";

// Distribution-price sheets: what stores post they can get product for.
// resale = near market, deep = far under market (distribution-like),
// reprint = a distributor taking reprint orders.

const TIERS: Record<string, [string, string, string]> = {
  deep: ["Deep under market", "text-emerald-300", "At or under 70% of market: stock from distribution passed on near cost, the closest public read of distribution price"],
  reprint: ["Reprint backorder", "text-amber-300", "Listed under likely reprints / backorder: a distributor taking reprint orders at this price"],
  resale: ["Resale near market", "text-gray-300", "Priced a little under TCGplayer market: open-market stock passed on, not a distribution price"],
};
const GAMES: Record<string, string> = { "": "every game", pokemon: "Pokémon", mtg: "Magic", riftbound: "Riftbound" };
const pct = (v?: number) => (v == null ? "–" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(0)}%`);
const tone = (v?: number) => (v == null ? "text-gray-500" : v <= -0.3 ? "text-emerald-300" : v < 0 ? "text-emerald-200/70" : "text-rose-300");

export default function SealedDistributionPage() {
  const [game, setGame] = useState("");
  const [rows, setRows] = useState<DistPriceRow[]>([]);
  const [meta, setMeta] = useState<{ last?: string; method: string }>({ method: "" });
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [tier, setTier] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true); setErr("");
    fetchSealedDistribution(game).then((r) => { if (live) { setRows(r.rows); setMeta({ last: r.last_refresh, method: r.method }); } })
      .catch((e) => live && setErr(String(e))).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [game]);

  const groups = useMemo(() => {
    const ql = q.toLowerCase();
    const f = rows.filter((x) => (!tier || x.tier === tier) && (!ql || `${x.name} ${x.section} ${x.tab} ${x.product_name ?? ""}`.toLowerCase().includes(ql)));
    return (["deep", "reprint", "resale"] as const).map((t) => [t, f.filter((x) => x.tier === t).sort((a, b) => (a.vs_market ?? 0) - (b.vs_market ?? 0))] as const)
      .filter(([, xs]) => xs.length > 0);
  }, [rows, tier, q]);
  const sel = "rounded border border-gray-700 bg-gray-900 px-2 py-1";

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 text-sm text-gray-200">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Distribution prices</h1>
        <span className="text-xs text-gray-500">store sheets · {meta.last ? `read ${new Date(meta.last).toLocaleString()}` : "not read yet"} · daily</span>
        {loading && <Spinner />}
      </header>
      <p className="max-w-3xl text-xs text-gray-400">{meta.method}</p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={game} onChange={(e) => setGame(e.target.value)} className={sel}>{Object.entries(GAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={tier} onChange={(e) => setTier(e.target.value)} className={sel}><option value="">every tier</option>{Object.entries(TIERS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search" className={`${sel} w-48`} />
      </div>
      {err && <ErrorMsg msg={err} />}
      {!loading && rows.length === 0 && !err && <p className="text-gray-500">No readings yet: the first daily read (11:00 UTC) fills this in.</p>}
      {groups.map(([t, xs]) => (
        <section key={t} className="space-y-1">
          <h2 className={`font-semibold ${TIERS[t][1]}`} title={TIERS[t][2]}>{TIERS[t][0]} <span className="text-xs font-normal text-gray-500">{xs.length} · {TIERS[t][2]}</span></h2>
          <div className="overflow-x-auto rounded border border-gray-800">
            <table className="w-full">
              <thead className="text-left text-xs text-gray-400"><tr>
                <th className="px-3 py-2">Product</th>
                <th className="px-2">Sheet · section</th>
                <th className="px-2 text-right" title="The sheet's price · its TCG market column">Price · market</th>
                <th className="px-2 text-right">vs market</th>
                <th className="px-2 text-right" title="Catalog MSRP for the product (when the row matched one)">vs MSRP</th>
                <th className="px-2 text-right" title="Our latest monthly market for the matched product">Our market</th>
                <th className="px-2 text-right" title="The first price we read for this row (upcharges show here)">First seen</th>
                <th className="px-3">Distributor · available</th>
              </tr></thead>
              <tbody>
                {xs.map((x) => (
                  <tr key={`${x.source}|${x.tab}|${x.section}|${x.name}`} className="border-t border-gray-800">
                    <td className="px-3 py-1.5">
                      <div>{x.name}</div>
                      {x.product_name ? <div className="text-xs text-gray-500">{x.set_name} · {x.product_name}{x.release_date ? ` · ${x.release_date.slice(0, 7)}` : ""}</div>
                        : <div className="text-xs text-gray-600">not matched to the catalog</div>}
                    </td>
                    <td className="px-2 text-xs text-gray-400">{x.source === "rogue_common" ? "Commonly ordered" : "Rogue Market"} · {x.tab}{x.section ? ` · ${x.section}` : ""}{x.sheet_updated ? <div className="text-gray-600">updated {x.sheet_updated}</div> : null}</td>
                    <td className="px-2 text-right">{x.price_cents != null ? usd(x.price_cents) : "–"} <span className="text-gray-500">· {x.market_cents != null ? usd(x.market_cents) : "–"}</span></td>
                    <td className={`px-2 text-right ${tone(x.vs_market)}`}>{pct(x.vs_market)}</td>
                    <td className="px-2 text-right" title={x.msrp_cents ? `MSRP ${usd(x.msrp_cents)}` : ""}>{pct(x.vs_msrp)}</td>
                    <td className="px-2 text-right">{x.our_market_cents != null ? usd(x.our_market_cents) : "–"}</td>
                    <td className="px-2 text-right text-xs text-gray-400">{x.first_seen}{x.first_price_cents != null && x.first_price_cents !== x.price_cents ? <div>was {usd(x.first_price_cents)}</div> : null}</td>
                    <td className="px-3 text-xs text-gray-400">{[x.distributor, x.available].filter(Boolean).join(" · ") || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
