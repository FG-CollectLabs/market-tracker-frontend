import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { settingsDiff } from "../lib/settingsDiff";
import { fetchSettings, saveSettings, SEALED_KIND_LABEL, type SealedKind, type AnalysisSettings, type Grader, type ServiceTier, type SnipeRules, type CCRules, type GradeProfitRules, type SalesDropRules, type NoDataRules, type TierRule, type SellFees } from "../lib/api";
import { DEFAULT_GRADE_PROFIT, gradeProfitError } from "../lib/gradeProfit";
import { fetchGradeProfit, type Billed, type BilledWhen, type ProfitCard, type SCashRule } from "../lib/api";
import { sellFees, sellFeesError } from "../lib/sellFees";
import { DEFAULT_SALES_DROP, salesDropError } from "../lib/salesDrop";
import { noDataError, noDataRules } from "../lib/noData";
import { useSession } from "../lib/auth";
import { Spinner, ErrorMsg } from "../components/Spinner";
import EbayAccountCard from "../components/EbayAccountCard";
import PhotoInspectionSettings from "../components/PhotoInspectionSettings";
import { clampPSAPop, type PSAPopRules } from "../lib/psaPop";
import { returnShipError, withReturnShip } from "../lib/returnShip";

const inputCls = "bg-gray-950 border border-gray-700 rounded px-1.5 py-0.5 text-gray-200 font-mono text-right";

// Dollar, percent and day inputs over the API's cents / fractions.
function Money({ cents, onChange, w = "w-20" }: { cents: number; onChange: (c: number) => void; w?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5 text-gray-500">
      $<input type="number" min={0} step={0.01} value={+(cents / 100).toFixed(2)} className={`${inputCls} ${w}`}
        onChange={(e) => onChange(Math.round((Number(e.target.value) || 0) * 100))} />
    </span>
  );
}

// The cards "S: works my cash" would move, from the watchlist's profit board
// (the rule is off: preview only).
function SCashPreview() {
  const [cards, setCards] = useState<ProfitCard[] | null>(null);
  const [err, setErr] = useState("");
  const load = () => {
    setErr("");
    fetchGradeProfit("cash", "single")
      .then((b) => setCards(b.cards.filter((c) => c.profit.s_cash_preview)))
      .catch((e: unknown) => setErr(String(e instanceof Error ? e.message : e)));
  };
  return (
    <div className="py-2 text-sm">
      <button className="text-xs underline text-gray-400" onClick={load}>Show the watchlist cards it would move</button>
      {err && <span className="text-xs text-red-400 ml-2">{err}</span>}
      {cards && (cards.length === 0 ? <p className="text-xs text-gray-500">None would move.</p> : (
        <ul className="text-xs text-gray-300 mt-1">
          {cards.map((c) => <li key={c.display_key}>{c.name} #{c.number}: {c.profit.s_cash_preview?.from || "no tier"} → {c.profit.s_cash_preview?.to}</li>)}
        </ul>
      ))}
    </div>
  );
}

function Pct({ value, onChange, step = 1 }: { value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5 text-gray-500">
      <input type="number" step={step} value={+(value * 100).toFixed(2)} className={`${inputCls} w-20`}
        onChange={(e) => onChange((Number(e.target.value) || 0) / 100)} />%
    </span>
  );
}

function Field({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div>
        <div className="text-sm text-gray-200">{label}</div>
        <div className="text-xs text-gray-500 max-w-md">{hint}</div>
      </div>
      <div className="shrink-0 text-sm">{children}</div>
    </div>
  );
}

function GraderCard({ id, g, onChange }: { id: string; g: Grader; onChange: (g: Grader) => void }) {
  const setTier = (i: number, t: Partial<ServiceTier>) => onChange({ ...g, tiers: g.tiers.map((x, j) => (j === i ? { ...x, ...t } : x)) });
  return (
    <section className="rounded-lg border border-gray-800 bg-gray-900 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-gray-100">{g.name || id.toUpperCase()}</h2>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-xs text-gray-400" title="Shipping there and back, insurance and supplies, per card">
            Shipping & logistics per card <Money cents={g.ship_cents} onChange={(c) => onChange({ ...g, ship_cents: c })} />
          </label>
          <label className="flex items-center gap-2 text-xs text-gray-400" title="The part of shipping that is the trip back. The submission planner takes it off when PSA slabs stay in the PSA vault. Blank or $0 = not set; can't be more than the shipping.">
            Return part of shipping <Money cents={g.return_ship_cents ?? 0} onChange={(c) => onChange(withReturnShip(g, c))} />
          </label>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-gray-500">
            <tr>
              <th className="text-left py-1 pr-3 font-medium">Service tier</th>
              <th className="text-right py-1 pr-3 font-medium">Fee per card</th>
              <th className="text-right py-1 pr-3 font-medium" title="Most a card can be worth for this tier; 0 = no cap">Max value</th>
              <th className="text-right py-1 pr-3 font-medium" title="Calendar days, door to door">Turnaround</th>
              <th className="text-right py-1 pr-3 font-medium" title="Cards per account per month (PSA Bulk: 50); 0 = no limit. A capped tier is still the route when it's cheapest; the Pricing API lists the uncapped tiers as alternatives">Monthly cap</th>
              <th className="text-right py-1 pr-3 font-medium" title="Smallest submission (PSA Bulk: 15); for reference">Min cards</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800">
            {g.tiers.map((t, i) => (
              <tr key={i}>
                <td className="py-1.5 pr-3">
                  <input value={t.name} onChange={(e) => setTier(i, { name: e.target.value })}
                    className="bg-gray-950 border border-gray-700 rounded px-1.5 py-0.5 text-gray-200 w-32" />
                </td>
                <td className="py-1.5 pr-3 text-right"><Money cents={t.fee_cents} onChange={(c) => setTier(i, { fee_cents: c })} /></td>
                <td className="py-1.5 pr-3 text-right"><Money cents={t.max_value_cents} onChange={(c) => setTier(i, { max_value_cents: c })} w="w-24" /></td>
                <td className="py-1.5 pr-3 text-right">
                  <span className="inline-flex items-center gap-1 text-gray-500">
                    <input type="number" min={0} max={730} value={t.turnaround_days} className={`${inputCls} w-16`}
                      onChange={(e) => setTier(i, { turnaround_days: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                    days
                  </span>
                </td>
                <td className="py-1.5 pr-3 text-right">
                  <input type="number" min={0} max={100000} value={t.monthly_cap ?? 0} className={`${inputCls} w-16`}
                    onChange={(e) => setTier(i, { monthly_cap: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                </td>
                <td className="py-1.5 pr-3 text-right">
                  <input type="number" min={0} max={10000} value={t.min_cards ?? 0} className={`${inputCls} w-14`}
                    onChange={(e) => setTier(i, { min_cards: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                </td>
                <td className="py-1.5 text-right">
                  <button onClick={() => onChange({ ...g, tiers: g.tiers.filter((_, j) => j !== i) })} disabled={g.tiers.length <= 1}
                    className="text-gray-500 hover:text-red-400 disabled:opacity-30" title="Remove tier">✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button onClick={() => onChange({ ...g, tiers: [...g.tiers, { name: "New tier", fee_cents: 0, max_value_cents: 0, turnaround_days: 30 }] })}
        className="text-xs text-indigo-300 hover:text-indigo-200">+ Add tier</button>
      <p className="text-[11px] text-gray-500">
        Each card is priced at the cheapest tier whose max value covers its graded price.
      </p>
    </section>
  );
}

// Site-wide numbers behind the buying guide and Deals: grading fees per
// grader and tier, shipping, turnaround, the cost of sourcing and holding
// cards, resale fees and the decision thresholds.
export default function SettingsPage() {
  const session = useSession();
  const [s, setS] = useState<AnalysisSettings | null>(null);
  const [defaults, setDefaults] = useState<AnalysisSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    fetchSettings()
      .then((r) => {
        setS(r.settings);
        setDefaults(r.defaults);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const set = (patch: Partial<AnalysisSettings>) => {
    setSaved(null);
    setS((cur) => (cur ? { ...cur, ...patch } : cur));
  };

  const setCC = (patch: Partial<CCRules>) => {
    const base = s?.collector_crypt ?? { buyer_fee_pct: 0.02, redeem_pct: 0.03, redeem_flat_cents: 1500, resale_fee_pct: 0.15,
      resale_ship_cents: 500, alert_min_margin: 0.25, alert_min_profit_cents: 2500, alert_min_sales: 3, alert_min_under_bin: 0.1 };
    set({ collector_crypt: { ...base, ...patch } });
  };

  const setSnipe = (patch: Partial<SnipeRules>) => {
    const base = s?.snipe ?? { mint_gap: 0.25, discount: 0.4, flip_margin: 0.3 };
    set({ snipe: { ...base, ...patch } });
  };

  const sd: SalesDropRules = { ...DEFAULT_SALES_DROP, ...(s?.sales_drop ?? {}) };
  const setSalesDrop = (patch: Partial<SalesDropRules>) => set({ sales_drop: { ...sd, ...patch } });

  const nd: NoDataRules = noDataRules(s?.no_data);
  const setNoData = (patch: Partial<NoDataRules>) => set({ no_data: { ...nd, ...patch } });

  const gp: GradeProfitRules = { ...DEFAULT_GRADE_PROFIT, ...(s?.grade_profit ?? {}) };
  const setGP = (patch: Partial<GradeProfitRules>) => set({ grade_profit: { ...gp, ...patch } });
  const setRule = (k: "tier_s" | "tier_a" | "tier_b" | "tier_c", patch: Partial<TierRule>) => setGP({ [k]: { ...gp[k], ...patch } });
  const bw: BilledWhen = { ...DEFAULT_GRADE_PROFIT.billed_when!, ...(gp.billed_when ?? {}) };
  const sc: SCashRule = { ...DEFAULT_GRADE_PROFIT.tier_s_cash!, ...(gp.tier_s_cash ?? {}) };
  const setSC = (patch: Partial<SCashRule>) => setGP({ tier_s_cash: { ...sc, ...patch } });

  const fees = sellFees(s?.sell_venues);
  const setFees = (patch: Partial<SellFees>) => set({ sell_venues: { ...(s?.sell_venues ?? {}), ...fees, ...patch } });

  const save = () => {
    if (!s) return;
    const gpErr = (s.grade_profit ? gradeProfitError(s.grade_profit) : null) ?? (s.sell_venues ? sellFeesError(sellFees(s.sell_venues)) : null) ??
      (s.sales_drop ? salesDropError(s.sales_drop) : null) ??
      (s.no_data ? noDataError(noDataRules(s.no_data)) : null) ??
      returnShipError(s.graders);
    if (gpErr) {
      setError(gpErr);
      return;
    }
    setSaving(true);
    setError(null);
    saveSettings(s)
      .then((r) => {
        setS(r.settings);
        setSaved("Saved. The buying guide and Deals use these now.");
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setSaving(false));
  };

  if (!s) return error ? <ErrorMsg msg={error} /> : <Spinner />;

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h1 className="text-xl font-semibold text-white">Settings</h1>
        <p className="text-sm text-gray-500">
          The costs and thresholds behind the buying guide, Deals and the agent's analysis.
          {s.updated_at && <> Last saved {new Date(s.updated_at).toLocaleString()}{s.updated_by ? ` by ${s.updated_by}` : ""}.</>}
        </p>
      </div>

      {session && <>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Accounts</h2>
        <EbayAccountCard />
        <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Photo inspection</h2>
        <PhotoInspectionSettings />
      </>}

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Grading</h2>
      {Object.entries(s.graders).sort(([a], [b]) => (a === "psa" ? -1 : b === "psa" ? 1 : a.localeCompare(b))).map(([id, g]) => (
        <GraderCard key={id} id={id} g={g} onChange={(ng) => set({ graders: { ...s.graders, [id]: ng } })} />
      ))}

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Sourcing and time</h2>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <Field label="Sourcing premium" hint="Paid over raw market price to get a clean, gradable copy: screening, rejects, buying from people who already picked out the best ones.">
          <Pct value={s.sourcing_pct} onChange={(v) => set({ sourcing_pct: v })} />
        </Field>
        <Field label="Cost of capital" hint="Yearly return the money could earn elsewhere. Charged for the turnaround days a card spends at the grader.">
          <Pct value={s.capital_rate} onChange={(v) => set({ capital_rate: v })} />
          <span className="text-gray-500"> / yr</span>
        </Field>
        <Field label="Value graded cards from" hint="PriceCharting: its price when fresh (our sales only override it when they're 1.75x off). Sold comps: like 130point, the median of the last 90 days of eBay sales (accepted best offers included) and Fanatics sales when there are 3 or more, PriceCharting otherwise. eBay sold: the same, eBay sales only, so Fanatics fire sales don't drag values down. Every score, break-even and watchlist value follows this.">
          <select value={s.value_source ?? "pricecharting"} onChange={(e) => set({ value_source: e.target.value as "pricecharting" | "comps" | "ebay" })}
            className="bg-gray-950 border border-gray-700 rounded px-1.5 py-0.5 text-gray-200">
            <option value="pricecharting">PriceCharting</option>
            <option value="comps">Sold comps (130point-style)</option>
            <option value="ebay">eBay sold only (no Fanatics)</option>
          </select>
        </Field>
        <Field label="Price slabs for when they come back" hint="Adjust the 10's price by how cards usually move over the turnaround, based on the release curves (e.g. a 3-month-old set usually keeps falling).">
          <input type="checkbox" checked={s.use_timing} onChange={(e) => set({ use_timing: e.target.checked })} className="accent-indigo-500" />
        </Field>
        <Field label="Auto-watch sets" hint="Set codes (comma-separated, e.g. 30thc) whose cards join the watchlist the first time a copy is up for auction (Fanatics weekly / premier, eBay). Checked every 30 minutes; a card you remove stays off.">
          <input value={(s.auto_watch?.sets ?? []).join(", ")}
            onChange={(e) => set({ auto_watch: { presets: s.auto_watch?.presets ?? ["grade_raw", "undervalued_psa10"], sets: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) } })}
            className="w-48 rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-gray-200" />
        </Field>
        <Field label="Auto-watch targets" hint="The watch presets an auto-watched card gets (grade_raw, undervalued_psa10, artist_slabs, invest_bulk, regrade_9s).">
          <input value={(s.auto_watch?.presets ?? []).join(", ")}
            onChange={(e) => set({ auto_watch: { sets: s.auto_watch?.sets ?? [], presets: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) } })}
            className="w-48 rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-gray-200" />
        </Field>
      </section>

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Selling</h2>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <Field label="A CGC 9 is worth at least" hint="What a grading miss (a CGC 9) is worth when it has no market price, e.g. the lowest Fanatics auction. The cost to make a 10 counts every miss as a 9.">
          <Money cents={s.miss_floor_cgc_cents} onChange={(c) => set({ miss_floor_cgc_cents: c })} />
        </Field>
        <Field label="A PSA 9 is worth at least" hint="Same for PSA: what a PSA 9 is worth when it has no market price.">
          <Money cents={s.miss_floor_psa_cents} onChange={(c) => set({ miss_floor_psa_cents: c })} />
        </Field>
        <Field label="Selling fee on slabs you graded" hint="Where you'd sell your own grades: Fanatics cash ~6%, FanCash 0%, eBay ~13.25%.">
          <Pct value={s.sell_fee_pct} onChange={(v) => set({ sell_fee_pct: v })} step={0.25} />
        </Field>
        <Field label="Resale fee on flips" hint="Selling a slab you bought, in the max bid and flip margin.">
          <Pct value={s.exit_fee_pct} onChange={(v) => set({ exit_fee_pct: v })} step={0.25} />
        </Field>
        <Field label="Sealed: assume free-shipping minimums are met" hint="On the sealed watchlist and Deals, count a shop's free-shipping minimum as met (you'd fill the order out to it), so its shipping is $0 even when one item is under it. Off: the flat rate below the minimum. Tax still applies.">
          <input type="checkbox" checked={s.sealed_assume_free_ship ?? true} onChange={(e) => set({ sealed_assume_free_ship: e.target.checked })} className="accent-indigo-500" />
        </Field>
        <Field label="PCG Flawless is worth" hint="As a multiple of the card's PCG Pristine price. No Flawless (gold label) has sold yet, so the PCG EV values it at the Pristine price; set a multiple (e.g. 3) to also show the EV with its upside. 0 = off.">
          <input type="number" min={0} max={50} step={0.5} value={s.pcg_flawless_vs_pristine ?? 0}
            onChange={(e) => set({ pcg_flawless_vs_pristine: Number(e.target.value) || 0 })}
            className="w-24 rounded border border-gray-700 bg-gray-950 px-2 py-1 text-sm text-gray-200" />
          <span className="ml-1.5 text-sm text-gray-400">× Pristine</span>
        </Field>
        <Field label="Fanatics buyer's premium" hint="Added to every auction hammer price.">
          <Pct value={s.premium_pct} onChange={(v) => set({ premium_pct: v })} />
        </Field>
      </section>

      <h2 id="selling-fees" className="text-xs font-semibold uppercase tracking-wide text-gray-500">Selling fees (Fanatics, eBay)</h2>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <p className="py-2 text-xs text-gray-500">
          The Pricing API's channels and the admin app's Stay or go use these. The eBay final value fee is the resale fee above.
        </p>
        <Field label="eBay: tax the fee is charged on" hint="eBay charges its final value fee on the sales tax too: fee = sale × resale fee × (1 + this).">
          <Pct value={fees.ebay_fee_tax_pct} onChange={(v) => setFees({ ebay_fee_tax_pct: v })} step={0.25} />
        </Field>
        <Field label="Fanatics Buy Now: cash fee" hint="Paid in cash when the sale is under the threshold below.">
          <Pct value={fees.fanatics_bin_fee_pct} onChange={(v) => setFees({ fanatics_bin_fee_pct: v })} step={0.25} />
        </Field>
        <Field label="Fanatics Buy Now: cash fee at or over the threshold" hint="At or over the threshold, cash costs this, so the payout taken is FanCash at face (no fee).">
          <Pct value={fees.fanatics_bin_high_fee_pct} onChange={(v) => setFees({ fanatics_bin_high_fee_pct: v })} step={0.25} />
        </Field>
        <Field label="Fanatics Buy Now: threshold" hint="As a share of the guide (the quote's value). 120% by default.">
          <Pct value={fees.fanatics_bin_high_at_pct} onChange={(v) => setFees({ fanatics_bin_high_at_pct: v })} step={5} />
        </Field>
        <Field label="Fanatics auction: seller bonus tier" hint="Added to the hammer on a cash payout (0% = 100% of the hammer, up to 15%). The FanCash payout adds the buyer's premium instead.">
          <Pct value={fees.fanatics_auction_bonus_pct} onChange={(v) => setFees({ fanatics_auction_bonus_pct: v })} />
        </Field>
        <Field label="CGC through Fanatics: grading per card" hint="A cost-to-mint route next to CGC direct. $0 turns it off.">
          <Money cents={fees.cgc_fanatics_grading_cents} onChange={(c) => setFees({ cgc_fanatics_grading_cents: c })} />
        </Field>
        <Field label="CGC through Fanatics: inbound per card" hint="Sending the card to Fanatics for it.">
          <Money cents={fees.cgc_fanatics_inbound_cents} onChange={(c) => setFees({ cgc_fanatics_inbound_cents: c })} />
        </Field>
        <Field label="CGC through Fanatics: turnaround" hint="Calendar days. 0 = CGC's cheapest tier's turnaround.">
          <input type="number" min={0} step={1} value={fees.cgc_fanatics_turnaround_days} className={`${inputCls} w-20`}
            onChange={(e) => setFees({ cgc_fanatics_turnaround_days: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
          <span className="text-gray-500"> days</span>
        </Field>
      </section>

      {s.auto_prep && (() => {
        const a = s.auto_prep;
        const ap = (patch: Partial<typeof a>) => set({ auto_prep: { ...a, ...patch } });
        const num = (v: number, on: (n: number) => void, step = 0.1) => (
          <input type="number" step={step} value={v} className={`${inputCls} w-20`} onChange={(e) => on(Number(e.target.value) || 0)} />
        );
        return (
          <>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Auto-prep (Buying prep rules)</h2>
            <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
              <Field label="Weekly: pressure at least" hint="Add an auction when this many times its usual weekly sales (all channels) are up this week.">
                {num(a.pressure_min, (v) => ap({ pressure_min: v }))}<span className="text-gray-500">×</span>
              </Field>
              <Field label="Weekly: edge at least" hint="Confidence-weighted edge (what Deals sorts by).">
                <Pct value={a.edge_min} onChange={(v) => ap({ edge_min: v })} />
              </Field>
              <Field label="Weekly: auctions under BIN / eBay by" hint="Its own auction closes at least this far under its eBay or Fanatics Buy Now sold median.">
                <Pct value={a.auction_discount_min} onChange={(v) => ap({ auction_discount_min: v })} />
              </Field>
              <Field label="Only cards in their buy window" hint="Weekly: the grade's window (PSA 10 / CGC 10). Min-bid and lowball: the raw window (post hype).">
                <input type="checkbox" checked={a.require_window} onChange={(e) => ap({ require_window: e.target.checked })} className="accent-indigo-500" />
              </Field>
              <Field label="Near mint from grade" hint="Lowest grade the min-bid and lowball lists take (up to PSA 8 / CGC 8.5).">
                {num(a.nm_min_grade, (v) => ap({ nm_min_grade: v }), 0.5)}
              </Field>
              <Field label="Low grades: raw price from / to" hint="Near-mint low-grade slabs of cards whose raw price is in this range.">
                <Money cents={a.low_raw_min_cents} onChange={(c) => ap({ low_raw_min_cents: c })} /> – <Money cents={a.low_raw_max_cents} onChange={(c) => ap({ low_raw_max_cents: c })} />
              </Field>
              <Field label="Low grades: pay at most" hint="All-in (with buyer's premium), as a share of the raw price.">
                <Pct value={a.low_pct} onChange={(v) => ap({ low_pct: v })} /><span className="text-gray-500"> of raw</span>
              </Field>
              <Field label="Bid early when the max is at most" hint="Cheap auctions where $1 decides it go on the early list (bid now); the rest are bid late.">
                <Money cents={a.early_max_cents} onChange={(c) => ap({ early_max_cents: c })} />
              </Field>
              <Field label="…or the current bid is within" hint="Also bid early when the current bid is already this close to your max.">
                <Money cents={a.early_gap_cents} onChange={(c) => ap({ early_gap_cents: c })} /><span className="text-gray-500"> of the max</span>
              </Field>
            </section>
          </>
        );
      })()}

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Selling what you own (pricing API)</h2>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <Field label="eBay shipping per sale" hint="Label and supplies when you offer free shipping. The eBay fee is the resale fee above.">
          <Money cents={s.ebay_ship_cents} onChange={(c) => set({ ebay_ship_cents: c })} />
        </Field>
        <Field label="Cheap raw cards: eBay Standard Envelope" hint="Raw cards worth less than the second amount ship for the first (stamp, toploader, envelope) instead of a tracked label.">
          <span className="flex items-center gap-2 text-xs text-gray-400">
            <Money cents={s.ebay_envelope_cents ?? 100} onChange={(c) => set({ ebay_envelope_cents: c })} />
            under
            <Money cents={s.ebay_envelope_max_cents ?? 2000} onChange={(c) => set({ ebay_envelope_max_cents: c })} />
          </span>
        </Field>
        <Field label="Sealed: shipping per sale" hint="Sealed timing returns are after the resale fee above and this shipping per product type.">
          <span className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-gray-400 sm:grid-cols-3">
            {(Object.keys(SEALED_KIND_LABEL) as SealedKind[]).filter((k) => !k.startsWith("mtg_") && !k.startsWith("rb_")).map((k) => (
              <label key={k} className="flex items-center justify-between gap-2">
                <span>{SEALED_KIND_LABEL[k]}</span>
                <Money cents={s.sealed_ship_cents?.[k] ?? 0} onChange={(c) => set({ sealed_ship_cents: { ...(s.sealed_ship_cents ?? {}), [k]: c } })} />
              </label>
            ))}
          </span>
        </Field>
        <Field label="Sending a card to the Fanatics vault" hint="Per card, for cards at home sold on Fanatics.">
          <Money cents={s.vault_inbound_cents} onChange={(c) => set({ vault_inbound_cents: c })} />
        </Field>
        <Field label="Withdrawing a card from the vault" hint="Per card, for vault cards sold on eBay.">
          <Money cents={s.vault_withdraw_cents} onChange={(c) => set({ vault_withdraw_cents: c })} />
        </Field>
        <Field label="List above market by" hint="Room for Best Offers. The list price drops to just under a cheaper competing Buy Now.">
          <Pct value={s.list_markup_pct} onChange={(v) => set({ list_markup_pct: v })} />
        </Field>
        <Field label="Auto-accept offers at" hint="Share of market value.">
          <Pct value={s.accept_offer_pct} onChange={(v) => set({ accept_offer_pct: v })} />
        </Field>
        <Field label="Decline offers below" hint="Share of market value.">
          <Pct value={s.min_offer_pct} onChange={(v) => set({ min_offer_pct: v })} />
        </Field>
      </section>

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Buying rules</h2>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <Field label="Target margin on flips" hint="Profit wanted after the resale fee; sets the max bid.">
          <Pct value={s.target_margin} onChange={(v) => set({ target_margin: v })} step={5} />
        </Field>
        <Field label="Buy raw to grade at" hint="Grading EV after every cost at or above this…">
          <Pct value={s.min_roi} onChange={(v) => set({ min_roi: v })} step={5} />
        </Field>
        <Field label="…and at least" hint="Expected profit per copy.">
          <Money cents={s.min_profit_cents} onChange={(c) => set({ min_profit_cents: c })} />
        </Field>
        <Field label="Buy the 10 instead at" hint="Grading EV at or below this (or a 10 cheaper than making one) says buy the slab.">
          <Pct value={s.buy_ten_below_ev} onChange={(v) => set({ buy_ten_below_ev: v })} step={5} />
        </Field>
        <Field label="Cracked PSA 9s that come back a CGC 10" hint="Crossover grading has no public data: start conservative and adjust as your own results come in. Used by the PSA 9 → CGC score.">
          <Pct value={s.crack_psa9_to_cgc10_rate} onChange={(v) => set({ crack_psa9_to_cgc10_rate: v })} step={5} />
        </Field>
        <Field label="Cracked CGC 10s that come back a PSA 10" hint="The rest are counted as PSA 9s. Used by the CGC 10 → PSA score.">
          <Pct value={s.crack_cgc10_to_psa10_rate} onChange={(v) => set({ crack_cgc10_to_psa10_rate: v })} step={5} />
        </Field>
        <Field label="Regrade rates (Consigner board → Graded)" hint="Of slabs at each grade, the share that come back the target's top grade when cracked and resubmitted (PSA: 10; CGC: 10 or Pristine; CGC 10 → CGC: Pristine). Starting assumptions: adjust as your Bought to grade outcomes come in. PSA 9 → CGC and CGC 10 → PSA use the two rates above.">
          <div className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1 text-xs">
            {(s.regrade_rates ?? []).map((r, i) => (
              <Fragment key={`${r.from}>${r.to}`}>
                <span className="text-gray-400 self-center whitespace-nowrap">{r.from.toUpperCase().replace("-", " ")} → {r.to.toUpperCase()}</span>
                <Pct value={r.rate} step={1} onChange={(v) => set({ regrade_rates: (s.regrade_rates ?? []).map((x, j) => (j === i ? { ...x, rate: Math.min(1, Math.max(0, v)) } : x)) })} />
              </Fragment>
            ))}
          </div>
        </Field>
        <Field label="GemRate auto refresh" hint="The weekly PSA (and GemRate-sourced CGC) gem rate jobs fetch GemRate set pages. GemRate's Cloudflare check blocks them since November 2026, so leave this off and upload each set's GemRate CSV export on its set page. CGC jobs that read cgccards.com run either way.">
          <label className="inline-flex items-center gap-2 text-gray-300">
            <input type="checkbox" checked={!!s.gemrate_auto_refresh} onChange={(e) => set({ gemrate_auto_refresh: e.target.checked })} /> On
          </label>
        </Field>
        <PSAPopFields value={clampPSAPop(s.psa_pop)} onChange={(psa_pop) => set({ psa_pop })} />
        <Field label="Suggested max bid: win share" hint="The suggested max bid beats this share of the consigner's recent raw auction finals (measured against each card's raw market), never above what the copy is worth to you. Higher wins more often and pays more.">
          <Pct value={s.bid_win_share ?? 0.7} onChange={(v) => set({ bid_win_share: Math.min(0.95, Math.max(0.5, v)) })} step={5} />
        </Field>
        <Field label="Slabs damaged cracking them open" hint="Valued at the raw price in every regrade play.">
          <Pct value={s.crack_damage_pct ?? 0.02} onChange={(v) => set({ crack_damage_pct: Math.min(0.5, Math.max(0, v)) })} step={0.5} />
        </Field>
        <Field label="Sets go out of print after" hint="Months after release. Out-of-print sets never say buy raw to grade (copies left are unlikely to be pack fresh); mark a set in or out of print by hand on its page.">
          <input type="number" min={0} max={240} value={s.out_of_print_months} className={`${inputCls} w-16`}
            onChange={(e) => set({ out_of_print_months: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
          <span className="text-gray-500"> months</span>
        </Field>
        <Field label="Benchmark return" hint="What the money could earn in the S&P 500 (long-run ~10%/yr). The Timing page flags card categories that beat it after the selling fee.">
          <Pct value={s.benchmark_rate} onChange={(v) => set({ benchmark_rate: v })} step={0.5} />
          <span className="text-gray-500"> / yr</span>
        </Field>
      </section>

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Weekly sales alert</h2>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <Field label="Weekly sales drop that warns" hint="A sales source (eBay, Fanatics, ...) shows a warning on the Developer status page when its last full week sold more than this much below its usual week.">
          <Pct value={sd.drop_pct} onChange={(v) => setSalesDrop({ drop_pct: v })} step={5} />
        </Field>
        <Field label="Usual week: median of" hint="The usual week is the median of this many full weeks before the last full week (1 to 26).">
          <input type="number" min={1} max={26} step={1} value={sd.baseline_weeks} className={`${inputCls} w-16`}
            onChange={(e) => setSalesDrop({ baseline_weeks: Math.round(Number(e.target.value) || 0) })} />
          <span className="text-gray-500"> weeks</span>
        </Field>
        <Field label="Minimum usual weekly sales" hint="Sources that usually sell fewer than this a week aren't checked: their numbers swing too much.">
          <input type="number" min={0} step={1} value={sd.min_weekly_sales} className={`${inputCls} w-20`}
            onChange={(e) => setSalesDrop({ min_weekly_sales: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
          <span className="text-gray-500"> a week</span>
        </Field>
      </section>

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">No-data days</h2>
      <p className="text-xs text-gray-500 -mt-2">
        Days a source had no data are left out of history and sales checks. A daily check marks them; see and set them on <Link to="/no-data-days" className="text-indigo-300 hover:text-indigo-200">No-data days</Link>.
      </p>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <Field label="Outage: failed runs more than" hint="A source's day counts as an outage when more than this share of its runs that day failed.">
          <Pct value={nd.failed_run_share} onChange={(v) => setNoData({ failed_run_share: v })} step={5} />
        </Field>
        <Field label="False zero: cards reading 0" hint="A source's day counts as a false zero when at least this share of the cards checked read 0 although they had copies recently.">
          <Pct value={nd.zero_share} onChange={(v) => setNoData({ zero_share: v })} step={5} />
        </Field>
        <Field label="Minimum cards checked" hint="A false zero needs at least this many cards checked that day (1 to 100,000).">
          <input type="number" min={1} max={100000} step={1} value={nd.min_cards} className={`${inputCls} w-20`}
            onChange={(e) => setNoData({ min_cards: Math.round(Number(e.target.value) || 0) })} />
          <span className="text-gray-500"> cards</span>
        </Field>
        <Field label="Recent copies: last" hint="How far back a card's last non-zero count may be for a 0 to count as false (1 to 60 days).">
          <input type="number" min={1} max={60} step={1} value={nd.lookback_days} className={`${inputCls} w-16`}
            onChange={(e) => setNoData({ lookback_days: Math.round(Number(e.target.value) || 0) })} />
          <span className="text-gray-500"> days</span>
        </Field>
        <Field label="Daily check after" hint="The check runs once a day after this hour (UTC, 0 to 23), for the day before.">
          <input type="number" min={0} max={23} step={1} value={nd.scan_hour_utc} className={`${inputCls} w-16`}
            onChange={(e) => setNoData({ scan_hour_utc: Math.round(Number(e.target.value) || 0) })} />
          <span className="text-gray-500">:00 UTC</span>
        </Field>
      </section>

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Snipe signals</h2>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <Field label="Under cost to make" hint="flag 'Under cost to make' when all-in is at least this far under the cost to make the slab">
          <Pct value={s.snipe?.mint_gap ?? 0.25} onChange={(v) => setSnipe({ mint_gap: v })} />
        </Field>
        <Field label="Deep discount" hint="flag 'Deep discount' when all-in is at least this far under value">
          <Pct value={s.snipe?.discount ?? 0.4} onChange={(v) => setSnipe({ discount: v })} />
        </Field>
        <Field label="Buy Now flip" hint="flag 'Buy Now flip' when relisting nets at least this margin after the selling fee">
          <Pct value={s.snipe?.flip_margin ?? 0.3} onChange={(v) => setSnipe({ flip_margin: v })} />
        </Field>
      </section>

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Collector Crypt</h2>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <Field label="Buyer fee" hint="marketplace royalty on the purchase">
          <Pct value={s.collector_crypt?.buyer_fee_pct ?? 0.02} onChange={(v) => setCC({ buyer_fee_pct: v })} />
        </Field>
        <Field label="Redemption fee" hint="share of the card's price charged to redeem it out of the vault">
          <Pct value={s.collector_crypt?.redeem_pct ?? 0.03} onChange={(v) => setCC({ redeem_pct: v })} />
        </Field>
        <Field label="Redemption shipping" hint="shipping + insurance from the vault to your door, per card">
          <Money cents={s.collector_crypt?.redeem_flat_cents ?? 1500} onChange={(v) => setCC({ redeem_flat_cents: v })} />
        </Field>
        <Field label="eBay fees" hint="final value + payment fees when you resell it">
          <Pct value={s.collector_crypt?.resale_fee_pct ?? 0.15} onChange={(v) => setCC({ resale_fee_pct: v })} />
        </Field>
        <Field label="eBay shipping" hint="shipping the slab to your eBay buyer">
          <Money cents={s.collector_crypt?.resale_ship_cents ?? 500} onChange={(v) => setCC({ resale_ship_cents: v })} />
        </Field>
        <Field label="Alert: margin" hint="Discord alert when profit ÷ all-in cost is at least this">
          <Pct value={s.collector_crypt?.alert_min_margin ?? 0.25} onChange={(v) => setCC({ alert_min_margin: v })} />
        </Field>
        <Field label="Alert: profit" hint="and the profit is at least this much">
          <Money cents={s.collector_crypt?.alert_min_profit_cents ?? 2500} onChange={(v) => setCC({ alert_min_profit_cents: v })} />
        </Field>
        <Field label="Alert: under the cheapest Buy Now" hint="and the all-in cost is at least this far under the cheapest live Buy Now on Fanatics or eBay (none listed: passes)">
          <Pct value={s.collector_crypt?.alert_min_under_bin ?? 0.1} onChange={(v) => setCC({ alert_min_under_bin: v })} />
        </Field>
        <Field label="Alert: sales behind the value" hint="and our value rests on at least this many recent sales (fewer = a guess)">
          <input type="number" min={0} value={s.collector_crypt?.alert_min_sales ?? 3} className={`${inputCls} w-16`}
            onChange={(e) => setCC({ alert_min_sales: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        </Field>
      </section>

      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Profit per graded copy</h2>
      <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-2 divide-y divide-gray-800">
        <Field label="Reject rate" hint="share of raw copies bought that turn out not worth grading and are resold raw">
          <Pct value={gp.reject_rate} onChange={(v) => setGP({ reject_rate: v })} />
        </Field>
        <Field label="Screening lift" hint="picking copies lifts the gem rate by this factor (1.15 = 15% better)">
          <input type="number" step={0.01} value={gp.screen_lift} className={`${inputCls} w-20`} onChange={(e) => setGP({ screen_lift: Number(e.target.value) || 0 })} />
        </Field>
        <Field label="Chance of 10 cap" hint="never count on more than this">
          <Pct value={gp.chance_cap} onChange={(v) => setGP({ chance_cap: v })} />
        </Field>
        <Field label="Prior weight" hint="graded copies the rarity tier's gem rate counts as when shrinking a small sample">
          <input type="number" min={0} value={gp.prior_weight} className={`${inputCls} w-20`} onChange={(e) => setGP({ prior_weight: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        </Field>
        <Field label="Shipping per card" hint="when no consigner is known">
          <Money cents={gp.ship_default_cents} onChange={(v) => setGP({ ship_default_cents: v })} />
        </Field>
        <Field label="Stress test" hint="'profit if 10s drop': the 10 price this much lower">
          <Pct value={gp.stress_pct} onChange={(v) => setGP({ stress_pct: v })} />
        </Field>
        <Field label="Pay up to: return" hint="the highest delivered price that still returns at least this">
          <Pct value={gp.pay_up_min_return} onChange={(v) => setGP({ pay_up_min_return: v })} />
        </Field>
        <Field label="Pay up to: price limit" hint="never more than this share of raw market + shipping">
          <Pct value={gp.pay_up_max_pct} onChange={(v) => setGP({ pay_up_max_pct: v })} />
        </Field>
        <Field label="Combined order only under" hint="raw below this: no single suggestion, only the combined-order list">
          <Money cents={gp.combined_only_under_cents} onChange={(v) => setGP({ combined_only_under_cents: v })} />
        </Field>
        <Field label="One tier lower over" hint="raw above this: one tier lower">
          <Money cents={gp.down_one_over_cents} onChange={(v) => setGP({ down_one_over_cents: v })} />
        </Field>
        <Field label="Big ticket over" hint="raw above this: C at best, labelled Big ticket">
          <Money cents={gp.big_ticket_over_cents} onChange={(v) => setGP({ big_ticket_over_cents: v })} />
        </Field>
        <Field label="Small sample under" hint="fewer graded copies: B at best, unless PSA 10 sells weekly">
          <input type="number" min={0} value={gp.small_sample_under} className={`${inputCls} w-20`} onChange={(e) => setGP({ small_sample_under: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        </Field>
        <Field label="Weekly-sale window" hint="weeks of PSA 10 sales counted for 'sells at least once a week'">
          <input type="number" min={1} max={52} value={gp.weekly_sale_weeks} className={`${inputCls} w-20`} onChange={(e) => setGP({ weekly_sale_weeks: Math.floor(Number(e.target.value) || 0) })} />
        </Field>
        <Field label="Selling days" hint="from graded to paid (0 to 90); the grading EV boards keep 14">
          <input type="number" min={0} max={90} value={gp.selling_days ?? 14} className={`${inputCls} w-20`}
            onChange={(e) => setGP({ selling_days: Math.floor(Number(e.target.value) || 0) })} />
        </Field>
        {([["psa_direct", "PSA direct"], ["psa_fanatics", "PSA via Fanatics"], ["cgc_direct", "CGC direct"], ["cgc_fanatics", "CGC via Fanatics"]] as const).map(([k, label]) => (
          <Field key={k} label={`Fee billed: ${label}`} hint="money tied up counts the fee only from when it's billed">
            <select value={bw[k]} className="bg-gray-950 border border-gray-700 rounded px-1 text-gray-200"
              onChange={(e) => setGP({ billed_when: { ...bw, [k]: e.target.value as Billed } })}>
              <option value="sent">When sent</option>
              <option value="graded">When graded</option>
            </select>
          </Field>
        ))}
        <Field label="Return-on-cash sort: minimum profit" hint="sorting by return on cash hides cards under this profit, and cards that lose money if 10s drop by the stress test">
          <Money cents={gp.roc_min_profit_cents ?? 1000} onChange={(v) => setGP({ roc_min_profit_cents: v })} />
        </Field>
        <Field label="Thin data under" hint="fewer 10 sales than this in 90 days (or no graded copies of its own): tagged thin data, left out of the return-on-cash sort">
          <input type="number" min={0} value={gp.thin_sales_under ?? 10} className={`${inputCls} w-20`}
            onChange={(e) => setGP({ thin_sales_under: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        </Field>
        {(["tier_s", "tier_a", "tier_b", "tier_c"] as const).map((k) => (
          <Field key={k} label={`Tier ${k.slice(-1).toUpperCase()}`} hint="profit, return, chance of 10, graded copies and confidence it needs (profit always above $0)">
            <span className="inline-flex flex-wrap items-center gap-1 justify-end">
              <Money cents={gp[k].min_profit_cents} onChange={(v) => setRule(k, { min_profit_cents: v })} />
              <Pct value={gp[k].min_return} onChange={(v) => setRule(k, { min_return: v })} />
              <Pct value={gp[k].min_chance} onChange={(v) => setRule(k, { min_chance: v })} />
              <input type="number" min={0} title="graded copies" value={gp[k].min_graded ?? 0} className={`${inputCls} w-16`}
                onChange={(e) => setRule(k, { min_graded: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
              <select value={gp[k].min_confidence ?? ""} className="bg-gray-950 border border-gray-700 rounded px-1 text-gray-200"
                onChange={(e) => setRule(k, { min_confidence: e.target.value as TierRule["min_confidence"] })}>
                <option value="">any confidence</option>
                <option value="low">Low+</option>
                <option value="medium">Medium+</option>
                <option value="high">High</option>
              </select>
            </span>
          </Field>
        ))}
        <Field label="S: works my cash" hint="a second way to S: profit, return on cash, chance of 10, graded copies, and still profitable if 10s drop. Off: suggestions don't change; the cards it would move are listed">
          <span className="inline-flex flex-wrap items-center gap-1 justify-end">
            <label className="text-xs text-gray-400"><input type="checkbox" checked={sc.on} onChange={(e) => setSC({ on: e.target.checked })} /> on</label>
            <Money cents={sc.min_profit_cents} onChange={(v) => setSC({ min_profit_cents: v })} />
            <span title="return on cash"><Pct value={sc.min_return_on_cash} onChange={(v) => setSC({ min_return_on_cash: v })} /></span>
            <span title="chance of 10"><Pct value={sc.min_chance} onChange={(v) => setSC({ min_chance: v })} /></span>
            <input type="number" min={0} title="graded copies" value={sc.min_graded} className={`${inputCls} w-16`}
              onChange={(e) => setSC({ min_graded: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
            <label className="text-xs text-gray-400"><input type="checkbox" checked={sc.need_stress} onChange={(e) => setSC({ need_stress: e.target.checked })} /> profitable if 10s drop</label>
          </span>
        </Field>
        {!sc.on && <SCashPreview />}
        {([["cash_graded_avenue", "Cash: slab sells on"], ["cash_raw_avenue", "Cash: rejects resell on"], ["fancash_graded_avenue", "FanCash: slab sells on"], ["fancash_raw_avenue", "FanCash: rejects resell on"]] as const).map(([k, label]) => (
          <Field key={k} label={label} hint="a Sell avenues key: its fees set the selling fee and the reject's raw resale">
            <input type="text" value={gp[k]} className={`${inputCls} w-40 text-left`} onChange={(e) => setGP({ [k]: e.target.value.trim() })} />
          </Field>
        ))}
      </section>

      {defaults && <SavedVsDefaults saved={s} defaults={defaults} />}

      {error && <ErrorMsg msg={error} />}
      <div className="flex flex-wrap items-center gap-3 sticky bottom-0 bg-gray-950/95 py-3 border-t border-gray-800">
        <button onClick={save} disabled={saving || !session}
          className="px-4 py-1.5 rounded bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-500 disabled:opacity-40">
          {saving ? "Saving…" : "Save"}
        </button>
        {defaults && (
          <button onClick={() => set({ ...defaults, updated_at: s.updated_at, updated_by: s.updated_by })}
            className="px-3 py-1.5 rounded border border-gray-700 text-gray-300 text-sm hover:text-white">
            Reset to defaults
          </button>
        )}
        {!session && <span className="text-xs text-amber-300">Sign in with Google to save.</span>}
        {saved && <span className="text-xs text-green-400">{saved}</span>}
      </div>
    </div>
  );
}

const showVal = (v: unknown) => (v === undefined || v === null ? "—" : String(v));

// Read-only: every setting that differs from the code's default (the form
// above, unsaved edits included). "Reset to defaults" below changes them.
function SavedVsDefaults({ saved, defaults }: { saved: AnalysisSettings; defaults: AnalysisSettings }) {
  const rows = settingsDiff(saved as unknown as Record<string, unknown>, defaults as unknown as Record<string, unknown>);
  return (
    <section className="rounded-lg border border-gray-800 bg-gray-900 p-4 space-y-2">
      <h2 className="text-sm font-semibold text-gray-100">Saved vs defaults</h2>
      {rows.length === 0 ? (
        <p className="text-xs text-gray-500">Every setting matches the default.</p>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-gray-500 text-left">
            <tr><th className="py-1 pr-3 font-medium">Setting</th><th className="py-1 pr-3 font-medium">Saved</th><th className="py-1 pr-3 font-medium">Default</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-800 text-gray-300">
            {rows.map((r) => (
              <tr key={r.path} title={r.path}>
                <td className="py-1 pr-3">{r.label}</td>
                <td className="py-1 pr-3 font-mono">{showVal(r.saved)}</td>
                <td className="py-1 pr-3 font-mono text-gray-500">{showVal(r.default)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// PSA populations for owned slabs (collectibles-hq#136): read by fg-collect-core's daily job.
function PSAPopFields({ value, onChange }: { value: PSAPopRules; onChange: (v: PSAPopRules) => void }) {
  const set = (p: Partial<PSAPopRules>) => onChange(clampPSAPop({ ...value, ...p }));
  const num = (v: string) => (v === "" ? 0 : Number(v));
  return (
    <>
      <Field label="PSA population API enabled" hint="Read by fg-collect-core's daily job: dated PSA populations for the slabs you own (PSA slabs, and other slabs whose regrade to PSA pays). The cap counts slab intake's PSA calls too. Turn on only after PSA's daily limit and terms are confirmed.">
        <label className="inline-flex items-center gap-2 text-gray-300">
          <input type="checkbox" checked={value.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> On
        </label>
      </Field>
      <Field label="PSA population daily cap" hint="PSA calls a UTC day, slab intake's included (0 to 100; 0 stops the job). Keep it under PSA's daily limit so intake always has calls left.">
        <input type="number" min={0} max={100} value={value.daily_cap} className={`${inputCls} w-16`} onChange={(e) => set({ daily_cap: num(e.target.value) })} />
      </Field>
      <Field label="PSA population fresh days" hint="A card whose newest PSA population (from the API or a GemRate upload) is newer than this needs no read (1 to 365).">
        <input type="number" min={1} max={365} value={value.fresh_days} className={`${inputCls} w-16`} onChange={(e) => set({ fresh_days: num(e.target.value) })} />
      </Field>
      <Field label="PSA population stale days" hint="A set whose newest PSA population is older than this is listed in the admin app's PSA populations view to upload (1 to 365).">
        <input type="number" min={1} max={365} value={value.stale_days} className={`${inputCls} w-16`} onChange={(e) => set({ stale_days: num(e.target.value) })} />
      </Field>
    </>
  );
}

