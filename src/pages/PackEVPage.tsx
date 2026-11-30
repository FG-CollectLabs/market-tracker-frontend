import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { fetchPackEV, fetchSets, type PackEV, type SetRow } from "../lib/api";
import { Spinner, ErrorMsg } from "../components/Spinner";
import { usd } from "./SealedTimingPage";

// Graded pack EV: a set's hits graded when it pays (at each card's own gem
// rates), else sold raw; per pack and per sealed product, next to market.

const KIND: Record<string, string> = { etb: "ETB", pc_etb: "PC ETB", booster_box: "Booster box", booster_bundle: "Booster bundle", booster_pack: "Pack" };
const ACT: Record<string, [string, string]> = { grade_psa: ["PSA", "text-emerald-300"], grade_cgc: ["CGC", "text-sky-300"], raw: ["raw", "text-gray-400"] };
const c2 = (v: number) => `$${(v / 100).toFixed(2)}`;
const pct = (v?: number) => (v == null ? "–" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(0)}%`);

export default function PackEVPage() {
  const [sets, setSets] = useState<SetRow[]>([]);
  const [code, setCode] = useState(() => { try { return localStorage.getItem("packev.set") ?? ""; } catch { return ""; } });
  const [data, setData] = useState<PackEV | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    fetchSets("pokemon").then((r) => {
      const xs = r.sets.filter((s) => s.release_date).sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? ""));
      setSets(xs);
      setCode((c) => c || xs[0]?.code || "");
    }).catch((e) => setErr(String(e)));
  }, []);
  useEffect(() => {
    if (!code) return;
    try { localStorage.setItem("packev.set", code); } catch { /* storage blocked */ }
    let live = true;
    setLoading(true); setErr("");
    fetchPackEV(code).then((d) => live && setData(d)).catch((e) => live && setErr(String(e))).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [code]);
  const cards = useMemo(() => (showAll ? data?.cards : data?.cards.slice(0, 25)) ?? [], [data, showAll]);

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 text-sm text-gray-200">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Graded pack EV</h1>
        <select value={code} onChange={(e) => setCode(e.target.value)} className="rounded border border-gray-700 bg-gray-900 px-2 py-1">
          {sets.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
        </select>
        {loading && <Spinner />}
      </header>
      {err && <ErrorMsg msg={err} />}
      {data && (
        <>
          <section className="grid gap-3 sm:grid-cols-4">
            <Stat label="Raw EV / pack" v={c2(data.raw_per_pack_cents)} sub="hits at raw market, no fees" />
            <Stat label="Net raw / pack" v={c2(data.net_raw_per_pack_cents)} sub="sold raw, after fees" />
            <Stat label="Graded EV / pack" v={c2(data.graded_per_pack_cents)} sub="graded when it pays" strong />
            <Stat label="Grading adds" v={pct(data.grading_uplift)} sub="graded vs net raw" />
          </section>

          <section className="overflow-x-auto rounded border border-gray-800">
            <table className="w-full">
              <thead className="text-left text-xs text-gray-400"><tr>
                <th className="px-3 py-2">Product</th><th className="px-2 text-right">Packs</th><th className="px-2 text-right">Market</th><th className="px-2 text-right">MSRP</th>
                <th className="px-2 text-right" title="Hits at raw market, no fees: the usual box EV">Raw EV</th>
                <th className="px-2 text-right" title="Hits sold raw, after fees">Net raw</th>
                <th className="px-2 text-right" title="Hits graded when it pays, after every cost">Graded EV</th>
                <th className="px-3 text-right" title="Graded EV ÷ market price">vs market</th>
              </tr></thead>
              <tbody>
                {data.products.map((p) => (
                  <tr key={p.product_id} className="border-t border-gray-800">
                    <td className="px-3 py-1.5">{p.name}<span className="ml-1 text-xs text-gray-500">{KIND[p.kind] ?? p.kind}</span></td>
                    <td className="px-2 text-right tabular-nums">{p.packs}</td>
                    <td className="px-2 text-right tabular-nums">{usd(p.market_cents)}</td>
                    <td className="px-2 text-right tabular-nums text-gray-400">{p.msrp_cents ? usd(p.msrp_cents) : "–"}</td>
                    <td className="px-2 text-right tabular-nums">{usd(p.raw_ev_cents)}</td>
                    <td className="px-2 text-right tabular-nums">{usd(p.net_raw_ev_cents)}</td>
                    <td className="px-2 text-right tabular-nums font-medium">{usd(p.graded_ev_cents)}</td>
                    <td className={`px-3 text-right tabular-nums ${p.graded_vs_market == null ? "" : p.graded_vs_market >= 1 ? "text-emerald-300" : p.graded_vs_market >= 0.6 ? "text-amber-300" : "text-rose-300"}`}>
                      {p.graded_vs_market == null ? "–" : `${(p.graded_vs_market * 100).toFixed(0)}%`}
                    </td>
                  </tr>
                ))}
                {data.products.length === 0 && <tr><td colSpan={8} className="px-3 py-2 text-gray-500">No sealed products of this set in the catalog.</td></tr>}
              </tbody>
            </table>
          </section>

          <section className="flex flex-wrap gap-2">
            {data.tiers.map((t) => (
              <div key={t.tier} className="rounded border border-gray-800 px-3 py-2">
                <div className="text-xs uppercase text-gray-400">{t.tier}</div>
                <div className="tabular-nums">{c2(t.per_pack_cents)}<span className="text-xs text-gray-500"> / pack (raw {c2(t.raw_per_pack_cents)})</span></div>
                <div className="text-xs text-gray-500">{t.cards_worth_grading} of {t.cards} worth grading</div>
              </div>
            ))}
          </section>

          <section className="overflow-x-auto rounded border border-gray-800">
            <table className="w-full">
              <thead className="text-left text-xs text-gray-400"><tr>
                <th className="px-3 py-2">Card</th><th className="px-2">Tier</th><th className="px-2 text-right">Packs / copy</th><th className="px-2 text-right">Raw</th>
                <th className="px-2 text-right" title="PSA population gem rate, net after selling fee, grading fee and shipping">PSA net</th>
                <th className="px-2 text-right" title="CGC population mix, net">CGC net</th><th className="px-2">Do</th><th className="px-3 text-right">EV / pack</th>
              </tr></thead>
              <tbody>
                {cards.map((c) => {
                  const [a, cls] = ACT[c.action];
                  return (
                    <tr key={c.card_id} className="border-t border-gray-800">
                      <td className="px-3 py-1.5"><Link to={`/cards/${c.display_key}`} className="hover:text-indigo-300">{c.name}</Link><span className="text-xs text-gray-500"> #{c.number}</span></td>
                      <td className="px-2 text-xs uppercase text-gray-400">{c.tier}</td>
                      <td className="px-2 text-right tabular-nums" title={c.packs_estimated ? "Tier estimate × cards in the tier" : "Measured"}>{Math.round(c.packs_per_copy).toLocaleString()}{c.packs_estimated && <span className="text-gray-500">*</span>}</td>
                      <td className="px-2 text-right tabular-nums">{usd(c.raw_cents)}</td>
                      <td className="px-2 text-right tabular-nums" title={c.psa_gem_rate ? `PSA gem rate ${(c.psa_gem_rate * 100).toFixed(0)}%` : "No PSA population"}>{usd(c.psa_net_cents)}</td>
                      <td className="px-2 text-right tabular-nums" title={c.cgc_gem_rate ? `CGC 10 rate ${(c.cgc_gem_rate * 100).toFixed(0)}%` : "No CGC population"}>{usd(c.cgc_net_cents)}</td>
                      <td className={`px-2 ${cls}`}>{a}</td>
                      <td className="px-3 text-right tabular-nums">{c2(c.per_pack_cents)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data.cards.length > 25 && <button onClick={() => setShowAll((v) => !v)} className="w-full py-2 text-xs text-indigo-300 hover:text-indigo-200">{showAll ? "top 25" : `all ${data.cards.length} cards`}</button>}
          </section>
          <p className="text-xs text-gray-500">{data.method}{data.cards_no_price > 0 && ` ${data.cards_no_price} hits have no raw price and aren't counted.`}</p>
        </>
      )}
    </div>
  );
}

function Stat({ label, v, sub, strong }: { label: string; v: string; sub: string; strong?: boolean }) {
  return (
    <div className="rounded border border-gray-800 px-3 py-2">
      <div className="text-xs text-gray-400">{label}</div>
      <div className={`text-lg tabular-nums ${strong ? "font-semibold text-emerald-300" : ""}`}>{v}</div>
      <div className="text-[11px] text-gray-500">{sub}</div>
    </div>
  );
}
