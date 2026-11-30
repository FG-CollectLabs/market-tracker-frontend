import { useEffect, useState } from "react";
import { fetchRejection, type RejectionAnalysis, type SealedRet } from "../lib/api";
import { Spinner, ErrorMsg } from "../components/Spinner";
import { usd } from "./SealedTimingPage";

// Rejected vs homerun: products the market rejected early (price at or under
// what distribution charges stores) vs homeruns, and how each did since:
// reprint rates, returns vs the market, and buying homerun reprint dips.

const KINDS: Record<string, string> = { etb: "ETB", pc_etb: "PC ETB", booster_box: "Booster box", booster_bundle: "Booster bundle" };
const CLASS: Record<string, [string, string, string]> = {
  rejected: ["Rejected", "text-emerald-300", "fell to the distribution price or below"],
  soft: ["Soft", "text-sky-300", "dipped under MSRP"],
  normal: ["Normal", "text-gray-300", "held around MSRP"],
  homerun: ["Homerun", "text-amber-300", "never under MSRP, peaked high"],
};
const pct = (v?: number | null, signed = true) => (v == null ? "–" : `${signed && v > 0 ? "+" : ""}${(v * 100).toFixed(0)}%`);
const tone = (v?: number | null) => (v == null ? "text-gray-500" : v > 0.05 ? "text-emerald-300" : v < -0.05 ? "text-rose-300" : "text-gray-300");
const Stat = ({ s }: { s: SealedRet }) => (
  <span className={tone(s.median)} title={s.n ? `n ${s.n} · middle half ${pct(s.p25)} to ${pct(s.p75)} · ${pct(s.up_share, false)} went up` : "no data"}>
    {pct(s.median)}{s.n ? <span className="ml-1 text-[10px] text-gray-500">n{s.n}</span> : null}
  </span>
);

export default function SealedRejectionPage() {
  const [kind, setKind] = useState("etb");
  const [dist, setDist] = useState(0.6);
  const [hot, setHot] = useState(2);
  const [win, setWin] = useState(12);
  const [d, setD] = useState<RejectionAnalysis>();
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [cls, setCls] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true); setErr("");
    fetchRejection(kind, dist, hot, win).then((r) => live && setD(r)).catch((e) => live && setErr(String(e))).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [kind, dist, hot, win]);

  const sel = "rounded border border-gray-700 bg-gray-900 px-2 py-1";
  const prods = (d?.products ?? []).filter((p) => !cls || p.class === cls);
  const hr = d?.homerun_reprints;

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 text-sm text-gray-200">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Rejected vs homerun</h1>
        {loading && <Spinner />}
      </header>
      <p className="max-w-3xl text-xs text-gray-400">{d?.method}</p>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select value={kind} onChange={(e) => setKind(e.target.value)} className={sel}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <label className="text-gray-400">distribution
          <select value={dist} onChange={(e) => setDist(+e.target.value)} className={`${sel} ml-1`}>{[0.5, 0.55, 0.6, 0.65, 0.7, 0.8].map((v) => <option key={v} value={v}>{(v * 100).toFixed(0)}% of MSRP</option>)}</select>
        </label>
        <label className="text-gray-400">homerun at
          <select value={hot} onChange={(e) => setHot(+e.target.value)} className={`${sel} ml-1`}>{[1.5, 2, 2.5, 3].map((v) => <option key={v} value={v}>{v}× MSRP</option>)}</select>
        </label>
        <label className="text-gray-400">read over the first
          <select value={win} onChange={(e) => setWin(+e.target.value)} className={`${sel} ml-1`}>{[6, 9, 12, 18].map((v) => <option key={v} value={v}>{v} months</option>)}</select>
        </label>
      </div>
      {err && <ErrorMsg msg={err} />}
      {d && (
        <>
          <section className="overflow-x-auto rounded border border-gray-800">
            <table className="w-full">
              <thead className="text-left text-xs text-gray-400"><tr>
                <th className="px-3 py-2">Class</th>
                <th className="px-2 text-right">Products</th>
                <th className="px-2 text-right" title="Share with a detected or confirmed reprint · median month after release of the first">Reprinted</th>
                <th className="px-2 text-right" title={`Growth from month ${d.window} to now over the type's market across the same months: the era's boom or slump taken out`}>vs market to now</th>
                <th className="px-2 text-right" title={`Yearly rate buying at month ${d.window}, to now`}>Yearly to now</th>
                <th className="px-2 text-right" title={`Buy at month ${d.window}, hold 24 / 36 / 48 months (gross)`}>24 mo</th>
                <th className="px-2 text-right">36 mo</th>
                <th className="px-2 text-right">48 mo</th>
                <th className="px-3 text-right" title="Latest price ÷ MSRP − 1">Now vs MSRP</th>
              </tr></thead>
              <tbody>
                {d.classes.map((c) => (
                  <tr key={c.class} className={`cursor-pointer border-t border-gray-800 hover:bg-gray-900 ${cls === c.class ? "bg-gray-900" : ""}`} onClick={() => setCls(cls === c.class ? "" : c.class)}>
                    <td className="px-3 py-2"><span className={CLASS[c.class]?.[1]}>{CLASS[c.class]?.[0] ?? c.class}</span> <span className="text-[11px] text-gray-500">{CLASS[c.class]?.[2]}</span></td>
                    <td className="px-2 text-right">{c.products}</td>
                    <td className="px-2 text-right">{c.products ? `${pct(c.reprint_share, false)}` : "–"}{c.reprint_month_median != null && <span className="ml-1 text-[10px] text-gray-500">mo {c.reprint_month_median}</span>}</td>
                    <td className="px-2 text-right"><Stat s={c.vs_market_to_now} /></td>
                    <td className="px-2 text-right"><Stat s={c.yearly_to_now} /></td>
                    <td className="px-2 text-right"><Stat s={c.ret_24} /></td>
                    <td className="px-2 text-right"><Stat s={c.ret_36} /></td>
                    <td className="px-2 text-right"><Stat s={c.ret_48} /></td>
                    <td className="px-3 text-right"><Stat s={c.now_mult} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {hr && hr.events.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-semibold">Homeruns that got reprinted: buy the high, or the reprint dip?</h2>
              <div className="flex flex-wrap gap-6 text-xs text-gray-300">
                <span>24 months after the reprint: from the high <Stat s={hr.from_peak_24} /> · from the trough <Stat s={hr.from_trough_24} /></span>
                <span>36 months: from the high <Stat s={hr.from_peak_36} /> · from the trough <Stat s={hr.from_trough_36} /></span>
              </div>
              <div className="overflow-x-auto rounded border border-gray-800">
                <table className="w-full text-xs">
                  <thead className="text-left text-gray-400"><tr>
                    <th className="px-3 py-1.5">Product</th><th className="px-2">Reprint</th><th className="px-2 text-right">High → trough</th>
                    <th className="px-2 text-right">24 mo: high · trough</th><th className="px-3 text-right">36 mo: high · trough</th>
                  </tr></thead>
                  <tbody>{hr.events.map((e) => (
                    <tr key={`${e.product_id}-${e.signal_month}`} className="border-t border-gray-800">
                      <td className="px-3 py-1">{e.set_name} <span className="text-gray-500">{e.name}</span></td>
                      <td className="px-2">{e.signal_month} <span className="text-gray-500">{e.status}</span></td>
                      <td className="px-2 text-right">{usd(e.peak_cents)} → {usd(e.trough_cents)} <span className="text-rose-300">{pct(e.drawdown)}</span></td>
                      <td className="px-2 text-right"><span className={tone(e.from_peak_24)}>{pct(e.from_peak_24)}</span> · <span className={tone(e.from_trough_24)}>{pct(e.from_trough_24)}</span></td>
                      <td className="px-3 text-right"><span className={tone(e.from_peak_36)}>{pct(e.from_peak_36)}</span> · <span className={tone(e.from_trough_36)}>{pct(e.from_trough_36)}</span></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </section>
          )}

          <section className="space-y-2">
            <h2 className="font-semibold">Products {cls && <span className="text-xs font-normal text-gray-500">· {CLASS[cls]?.[0]} only (click the class again to clear)</span>}</h2>
            <div className="overflow-x-auto rounded border border-gray-800">
              <table className="w-full text-xs">
                <thead className="text-left text-gray-400"><tr>
                  <th className="px-3 py-1.5">Product</th><th className="px-2">Released</th><th className="px-2">Class</th>
                  <th className="px-2 text-right" title="Second-lowest month in the window ÷ MSRP (and the month)">Low ÷ MSRP</th>
                  <th className="px-2 text-right">Peak ÷ MSRP</th><th className="px-2 text-right">Now ÷ MSRP</th>
                  <th className="px-2 text-right">vs market</th><th className="px-2 text-right">Yearly</th><th className="px-3">Reprint</th>
                </tr></thead>
                <tbody>{prods.map((p) => (
                  <tr key={p.product_id} className="border-t border-gray-800">
                    <td className="px-3 py-1">{p.set_name} <span className="text-gray-500">{p.name}</span></td>
                    <td className="px-2 text-gray-400">{p.release}</td>
                    <td className={`px-2 ${CLASS[p.class]?.[1]}`}>{CLASS[p.class]?.[0]}</td>
                    <td className="px-2 text-right">{p.low_mult.toFixed(2)}× <span className="text-gray-500">mo {p.low_month}</span></td>
                    <td className="px-2 text-right">{p.peak_mult.toFixed(2)}×</td>
                    <td className="px-2 text-right">{p.now_mult != null ? `${p.now_mult.toFixed(2)}×` : "–"}</td>
                    <td className={`px-2 text-right ${tone(p.vs_market_to_now)}`}>{pct(p.vs_market_to_now)}</td>
                    <td className={`px-2 text-right ${tone(p.yearly_to_now)}`}>{pct(p.yearly_to_now)}</td>
                    <td className="px-3 text-gray-400">{p.reprinted ? `month ${p.reprint_month}${p.reprint_confirmed ? " (confirmed)" : ""}` : "–"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            {d.skipped > 0 && <p className="text-[11px] text-gray-500">{d.skipped} products left out: too new, no MSRP, or not enough months charted in the window (PriceCharting's sealed charts start in 2021).</p>}
          </section>
        </>
      )}
    </div>
  );
}
