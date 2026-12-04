import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { comcPayout, fetchComcReport, putComcFees, type ComcCell, type ComcFees, type ComcReport } from "../lib/api";

// COMC payouts: what copies sold in COMC's eBay auctions (tcgbycomc) went
// for vs market, raw and graded by price band, and what a consignor keeps
// after COMC's fees: as store credit (free to spend on COMC, e.g. gradable
// copies), as cash, or as Blowout Cards credit (sealed).

const pc = (v?: number | null) => (v == null ? "–" : `${Math.round(v * 100)}%`);
const usd = (c?: number | null) => (c == null ? "–" : `$${(c / 100).toLocaleString(undefined, { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
const tone = (v: number) => (v >= 0.9 ? "text-emerald-300" : v >= 0.75 ? "text-gray-200" : v >= 0.5 ? "text-amber-300" : "text-rose-300");

function Calculator({ f }: { f: ComcFees }) {
  const [price, setPrice] = useState("100");
  const [graded, setGraded] = useState(false);
  const [ship, setShip] = useState("0");
  const cents = Math.round(parseFloat(price || "0") * 100);
  const shipC = Math.round(parseFloat(ship || "0") * 100);
  const rows = (["fixed", "auction"] as const).map((route) => ({ route, p: comcPayout(f, cents, graded, route) }));
  const tier = f.blowout_tiers?.[f.blowout_tier];
  return (
    <div className="rounded border border-gray-800 p-3 space-y-2 text-sm">
      <div className="font-semibold text-white">Send one card</div>
      <div className="flex flex-wrap gap-3 items-center text-xs text-gray-300">
        <label>sells for $<input value={price} onChange={(e) => setPrice(e.target.value)} className="w-20 ml-1 bg-gray-900 border border-gray-700 rounded px-1" /></label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={graded} onChange={(e) => setGraded(e.target.checked)} /> graded</label>
        <label>your shipping to COMC, per card $<input value={ship} onChange={(e) => setShip(e.target.value)} className="w-14 ml-1 bg-gray-900 border border-gray-700 rounded px-1" /></label>
      </div>
      <table className="text-xs w-full max-w-3xl">
        <thead className="text-gray-500"><tr>
          <th className="text-left font-normal">sold as</th><th className="text-right font-normal">COMC fee</th><th className="text-right font-normal">processing</th>
          <th className="text-right font-normal">store credit</th><th className="text-right font-normal">cash (PayPal)</th>
          <th className="text-right font-normal">Blowout credit</th>
        </tr></thead>
        <tbody>
          {rows.map(({ route, p }) => {
            const keep = (v: number | null) => (v == null || !cents ? "" : ` · ${pc((v - shipC) / cents)}`);
            return (
              <tr key={route} className="border-t border-gray-800">
                <td className="py-1">{route === "fixed" ? `comc.com fixed price (${pc(f.fixed_price_pct)})` : `COMC eBay auction (${pc(f.auction_credit_pct)}, min ${usd(f.auction_credit_min_cents)})`}</td>
                <td className="text-right">{usd(p.fee)}</td>
                <td className="text-right">{usd(p.intake)}</td>
                <td className="text-right text-white">{usd(p.credit - shipC)}<span className="text-gray-500">{keep(p.credit)}</span></td>
                <td className="text-right">{usd(p.cashViaCredit - shipC)}<span className="text-gray-500">{keep(p.cashViaCredit)}</span></td>
                <td className="text-right">{p.blowout == null ? "–" : <>{usd(p.blowout - shipC)}<span className="text-gray-500">{keep(p.blowout)}</span></>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-xs text-gray-500 max-w-4xl">
        Store credit spent on COMC (gradable copies, COMC auctions) costs nothing more. Cash = credit less the {pc(f.cash_out_pct)} cash-out
        {f.cash_out_small_fee_cents ? ` (plus ${usd(f.cash_out_small_fee_cents)} under ${usd(f.cash_out_small_under_cents)})` : ""}. Blowout = credit
        pooled to {tier ? `${usd(tier.credit_cents)} for a ${usd(tier.cert_cents)} Blowout certificate (${pc(1 - tier.cert_cents / tier.credit_cents)} fee)` : "a redemption tier"}.
        Unsold after {f.storage_free_months} months: {f.storage_cents_per_month}¢ per card per month. Percentages are of the sale price, after your shipping.
      </p>
    </div>
  );
}

function BandTable({ title, cells, overall }: { title: string; cells: ComcCell[]; overall: ComcCell }) {
  const rows = [...cells.filter((c) => c.n > 0), overall];
  return (
    <div className="space-y-1">
      <div className="text-sm font-semibold text-white">{title} <span className="text-gray-500 font-normal">{overall.n} results, {overall.cards} cards</span></div>
      {overall.n === 0 ? <div className="text-xs text-gray-500">No results yet.</div> : (
        <table className="text-xs w-full max-w-5xl">
          <thead className="text-gray-500"><tr>
            <th className="text-left font-normal">market</th><th className="text-right font-normal">results</th>
            <th className="text-right font-normal" title="hammer ÷ market: 25th percentile · median · 75th">hammer vs market</th>
            <th className="text-right font-normal">median hammer</th>
            <th className="text-right font-normal" title="what you keep as COMC store credit ÷ market">credit</th>
            <th className="text-right font-normal" title="best cash route ÷ market">cash</th>
            <th className="text-right font-normal" title="Blowout Cards credit ÷ market">Blowout</th>
            <th className="text-right font-normal" title="share of sales where fees took everything">fees ate it</th>
          </tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.key} className={`border-t border-gray-800 ${c.key === "all" ? "font-semibold" : ""}`}>
                <td className="py-1">{c.key === "all" ? "All" : c.key}</td>
                <td className="text-right">{c.n}{c.approx ? <span className="text-gray-500" title="pre-close bids, not final prices"> ({c.approx}≈)</span> : null}</td>
                <td className="text-right"><span className="text-gray-500">{pc(c.hammer_p25)} · </span><span className={tone(c.hammer_median)}>{pc(c.hammer_median)}</span><span className="text-gray-500"> · {pc(c.hammer_p75)}</span></td>
                <td className="text-right">{usd(c.median_hammer_cents)} <span className="text-gray-500">of {usd(c.median_market_cents)}</span></td>
                <td className={`text-right ${tone(c.credit_median)}`}>{pc(c.credit_median)}</td>
                <td className="text-right">{pc(c.cash_median)}</td>
                <td className="text-right">{pc(c.blowout_median)}</td>
                <td className={`text-right ${c.negative_share > 0.1 ? "text-rose-300" : "text-gray-500"}`}>{c.negative_share ? pc(c.negative_share) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const FEE_FIELDS: [keyof ComcFees, string, "pct" | "cents" | "int"][] = [
  ["intake_raw_cents", "Processing per raw card", "cents"], ["intake_graded_cents", "Processing per graded card", "cents"],
  ["fixed_price_pct", "comc.com fixed-price fee", "pct"], ["auction_credit_pct", "eBay auction fee (credit)", "pct"],
  ["auction_credit_min_cents", "…its minimum", "cents"], ["cash_auction_pct", "Cash auction: keep", "pct"],
  ["cash_auction_flat_cents", "…minus", "cents"], ["cash_auction_high_cents", "Cash auction high mark", "cents"],
  ["cash_auction_high_pct", "…keep above it", "pct"], ["cash_out_pct", "Cash-out fee", "pct"],
  ["cash_out_small_fee_cents", "Small cash-out fee", "cents"], ["cash_out_small_under_cents", "…under", "cents"],
  ["storage_free_months", "Free storage, months", "int"], ["storage_cents_per_month", "Storage after, ¢/card/month", "int"],
];

function FeeEditor({ f, onSaved }: { f: ComcFees; onSaved: () => void }) {
  const [d, setD] = useState<ComcFees>(f);
  const [msg, setMsg] = useState("");
  useEffect(() => setD(f), [f]);
  const show = (k: keyof ComcFees, kind: string) => {
    const v = d[k] as number;
    return kind === "pct" ? String(Math.round(v * 10000) / 100) : kind === "cents" ? String(v / 100) : String(v);
  };
  const set = (k: keyof ComcFees, kind: string, s: string) => {
    const n = parseFloat(s);
    if (Number.isNaN(n)) return;
    setD({ ...d, [k]: kind === "pct" ? n / 100 : kind === "cents" ? Math.round(n * 100) : Math.round(n) });
  };
  return (
    <details className="rounded border border-gray-800 p-3 text-xs">
      <summary className="cursor-pointer text-sm text-white">COMC fees used</summary>
      <div className="grid gap-x-4 gap-y-1 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 mt-2">
        {FEE_FIELDS.map(([k, label, kind]) => (
          <label key={k} className="flex items-center justify-between gap-2 text-gray-300">
            {label}
            <span>{kind === "cents" ? "$" : ""}<input defaultValue={show(k, kind)} key={`${k}${show(k, kind)}`} onBlur={(e) => set(k, kind, e.target.value)}
              className="w-20 bg-gray-900 border border-gray-700 rounded px-1 text-right" />{kind === "pct" ? "%" : ""}</span>
          </label>
        ))}
        <label className="flex items-center justify-between gap-2 text-gray-300">Blowout redemption tier
          <select value={d.blowout_tier} onChange={(e) => setD({ ...d, blowout_tier: Number(e.target.value) })} className="bg-gray-900 border border-gray-700 rounded px-1">
            {d.blowout_tiers.map((t, i) => <option key={i} value={i}>{usd(t.credit_cents)} → {usd(t.cert_cents)} ({pc(1 - t.cert_cents / t.credit_cents)})</option>)}
          </select>
        </label>
      </div>
      <div className="flex items-center gap-2 mt-2">
        <button onClick={() => putComcFees(d).then(() => { setMsg("saved"); onSaved(); }).catch((e) => setMsg(String(e)))}
          className="rounded bg-indigo-600 px-2 py-0.5 text-white">Save fees</button>
        {msg && <span className="text-gray-400">{msg}</span>}
        {f.source && <span className="text-gray-500">From: {f.source}</span>}
      </div>
    </details>
  );
}

export default function ComcPage() {
  const [days, setDays] = useState(180);
  const [rep, setRep] = useState<ComcReport | null>(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => { setErr(""); fetchComcReport(days).then(setRep).catch((e) => setErr(String(e))); }, [days, tick]);
  const cards = useMemo(() => [...(rep?.kinds.raw.cards ?? []), ...(rep?.kinds.graded.cards ?? [])].slice(0, 80), [rep]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">COMC payouts</h1>
          <p className="text-sm text-gray-400 max-w-4xl">
            What copies sold through COMC&apos;s eBay auctions ({rep?.fees.seller ?? "tcgbycomc"}) went for vs market, raw and graded by price band,
            and what you&apos;d keep after COMC&apos;s fees: as store credit (spend it on gradable copies on COMC at no extra cost), as cash, or as
            Blowout Cards credit for sealed. All eBay channels are on <Link to="/channels" className="text-indigo-300 hover:text-indigo-200">Sell channels</Link>.
          </p>
        </div>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="ml-auto bg-gray-900 border border-gray-700 rounded px-1 text-xs">
          {[90, 180, 365, 730].map((d) => <option key={d} value={d}>last {d} days</option>)}
        </select>
      </div>
      {err && <div className="text-xs text-rose-400 break-all">{err}</div>}
      {!rep && !err && <div className="text-xs text-gray-500">loading…</div>}
      {rep && (
        <>
          <Calculator f={rep.fees} />
          <BandTable title="Raw" cells={rep.kinds.raw.bands} overall={rep.kinds.raw.overall} />
          <BandTable title="Graded" cells={rep.kinds.graded.bands} overall={rep.kinds.graded.overall} />
          {cards.length > 0 && (
            <div className="space-y-1">
              <div className="text-sm font-semibold text-white">Cards with 2+ results</div>
              <table className="text-xs w-full max-w-4xl">
                <thead className="text-gray-500"><tr><th className="text-left font-normal">card</th><th className="text-left font-normal">grade</th>
                  <th className="text-right font-normal">results</th><th className="text-right font-normal">market</th>
                  <th className="text-right font-normal">hammer vs market</th><th className="text-right font-normal">credit vs market</th></tr></thead>
                <tbody>
                  {cards.map((c) => (
                    <tr key={c.display_key + c.grade} className="border-t border-gray-800">
                      <td className="py-0.5"><Link to={`/cards/${encodeURIComponent(c.display_key)}`} className="hover:text-indigo-300">{c.name}</Link></td>
                      <td>{c.grade}</td><td className="text-right">{c.n}</td><td className="text-right">{usd(c.median_market_cents)}</td>
                      <td className={`text-right ${tone(c.hammer_median)}`}>{pc(c.hammer_median)}</td><td className="text-right">{pc(c.credit_median)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <FeeEditor f={rep.fees} onSaved={() => setTick((t) => t + 1)} />
          <ul className="text-xs text-gray-500 list-disc pl-4 max-w-4xl">
            {rep.no_market > 0 && <li>{rep.no_market} results had no market to compare (too few sales of that card and grade) and are left out.</li>}
            {rep.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </>
      )}
    </div>
  );
}
