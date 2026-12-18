import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  compareSellAvenues, deleteSellAvenue, fetchSellAvenues, previewSellAvenue, psaCompare, saveSellAvenue, sellExpectation,
  type AvenueBreakdown, type AvenueCapture, type AvenueCategory, type AvenueTerms, type AvenueTier, type CaptureGrade, type CaptureUse,
  type MarketBreakdown, type PsaCompareItem, type PsaCompareResponse, type SellAvenue, type SellAvenueOut, type SellExpectItem,
} from "../lib/api";
import { PSA_LIMITS, fmtDays, loadPremium, parsePsaLines, pick, savePremium, totals, type PsaLineError } from "../lib/psaCompare";
import { Spinner } from "../components/Spinner";

// Settings › Sell avenues: every place to sell (consigners, marketplaces,
// auction houses, trade-in, buylists) and its terms for raw singles, graded
// and sealed. Each sale price is walked down to what you keep, fee by fee:
// the commission tier, listing fee (sold or not), shipping in spread over a
// shipment, processing, your own shipping, and a credit payout's cash-out.
// Market-value mode starts from what the item is worth: it sells at market ×
// the avenue's measured capture (its sales ÷ market, by price band), then fees.

const CATS: [AvenueCategory, string][] = [["raw", "Raw singles"], ["graded", "Graded"], ["sealed", "Sealed"]];
const usd = (c?: number) => (c == null ? "—" : `${c < 0 ? "−" : ""}$${(Math.abs(c) / 100).toFixed(Math.abs(c) >= 100000 ? 0 : 2)}`);
const pct = (v?: number) => (v == null ? "—" : `${Math.round(v * 1000) / 10}%`);
const pctCls = (v: number) => (v >= 0.8 ? "text-emerald-300" : v >= 0.6 ? "text-gray-200" : v >= 0.3 ? "text-amber-300" : "text-rose-300");
const KIND: Record<string, string> = { consigner: "Consigner", marketplace: "Marketplace", auction_house: "Auction house", trade: "Trade-in", buylist: "Buylist" };

function Money({ v, onChange, w = "w-20" }: { v?: number; onChange: (c: number) => void; w?: string }) {
  const [s, setS] = useState(v ? (v / 100).toString() : "");
  useEffect(() => setS(v ? (v / 100).toString() : ""), [v]);
  return (
    <span className="inline-flex items-center gap-0.5">$
      <input value={s} inputMode="decimal" onChange={(e) => { setS(e.target.value); onChange(Math.round((parseFloat(e.target.value) || 0) * 100)); }}
        className={`${w} rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200`} />
    </span>
  );
}
function Pct({ v, onChange }: { v?: number; onChange: (f: number) => void }) {
  const [s, setS] = useState(v ? (Math.round(v * 10000) / 100).toString() : "");
  useEffect(() => setS(v ? (Math.round(v * 10000) / 100).toString() : ""), [v]);
  return (
    <span className="inline-flex items-center gap-0.5">
      <input value={s} inputMode="decimal" onChange={(e) => { setS(e.target.value); onChange((parseFloat(e.target.value) || 0) / 100); }}
        className="w-16 rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200" />%
    </span>
  );
}
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="flex items-center gap-2 text-gray-400" title={hint}><span className="min-w-[9rem]">{label}</span>{children}</label>;
}

function BreakdownTip({ b }: { b: AvenueBreakdown }) {
  return (
    <div className="text-[11px] space-y-0.5">
      {b.lines.map((l, i) => (
        <div key={i} className="flex justify-between gap-4"><span className="text-gray-400">{l.label}</span><span className={l.cents < 0 ? "text-rose-300" : "text-gray-200"}>{usd(l.cents)}</span></div>
      ))}
      <div className="flex justify-between gap-4 border-t border-gray-700 pt-0.5"><span className="text-gray-200">You get</span><span className="text-gray-100">{usd(b.net_cents)} ({pct(b.pct_of_sale)})</span></div>
      {b.net_cash_cents != null && <div className="flex justify-between gap-4"><span className="text-gray-400">Cashed out</span><span>{usd(b.net_cash_cents)} ({pct(b.cash_pct_of_sale)})</span></div>}
      {b.if_unsold && b.if_unsold.length > 0 && <div className="text-gray-500">If it doesn&apos;t sell: {b.if_unsold.map((l) => `${l.label} ${usd(l.cents)}`).join(", ")}</div>}
      {b.notes?.map((n) => <div key={n} className="text-gray-500">{n}</div>)}
    </div>
  );
}

function NetCell({ b }: { b: AvenueBreakdown }) {
  const [open, setOpen] = useState(false);
  return (
    <td className="py-1 px-2 text-right relative cursor-help" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <div className={`tabular-nums ${b.net_cents <= 0 ? "text-rose-400" : "text-gray-100"}`}>{usd(b.net_cents)}</div>
      <div className={`text-[10px] ${pctCls(b.pct_of_sale)}`}>{pct(b.pct_of_sale)}{b.cash_pct_of_sale != null && <span className="text-gray-500"> · cash {pct(b.cash_pct_of_sale)}</span>}</div>
      {open && (
        <div className="absolute z-30 right-0 top-full mt-1 w-80 rounded border border-gray-700 bg-gray-950 p-2 text-left shadow-xl">
          <BreakdownTip b={b} />
        </div>
      )}
    </td>
  );
}

const captureSrc = (u: CaptureUse) =>
  u.source === "band" ? `${u.n} sales in this price band` : u.source === "channel" ? `${u.n} sales, all prices (band too thin)`
    : u.source === "peers" && u.channel?.startsWith("consigners_all:") ? `too few of its own: what tracked consigners selling the same way get at this price, ${u.n} sales`
    : u.source === "peers" ? `not measured (not a tracked seller): what tracked consigners get at this price, ${u.n} sales`
    : u.source === "assumed" ? "your % (not enough measured sales)" : "no measure and no % set: assumes market";

function MarketCell({ b }: { b: MarketBreakdown }) {
  const [open, setOpen] = useState(false);
  const u = b.capture;
  const measured = u.source === "band" || u.source === "channel" || u.source === "peers";
  return (
    <td className="py-1 px-2 text-right relative cursor-help" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <div className={`tabular-nums ${b.net_cents <= 0 ? "text-rose-400" : "text-gray-100"}`}>{usd(b.net_cents)}</div>
      <div className={`text-[10px] ${pctCls(b.net_pct_of_market)}`}>
        {pct(b.net_pct_of_market)}{b.cash_pct_of_market != null && <span className="text-gray-500"> · cash {pct(b.cash_pct_of_market)}</span>}
      </div>
      <div className={`text-[10px] ${measured ? "text-sky-300/80" : "text-gray-600"}`} title={captureSrc(u)}>
        sells {pct(u.ratio)}{measured ? "" : "*"}
      </div>
      {open && (
        <div className="absolute z-30 right-0 top-full mt-1 w-80 rounded border border-gray-700 bg-gray-950 p-2 text-left shadow-xl space-y-1">
          <div className="text-[11px] text-gray-300">
            Market {usd(b.market_cents)} → sells at {pct(u.ratio)} of market = {usd(b.sale_cents)}
          </div>
          <div className="text-[10px] text-gray-500">
            {captureSrc(u)}{measured && u.lo !== u.hi ? `; middle half ${pct(u.lo)}–${pct(u.hi)} → you get ${usd(b.net_lo_cents)}–${usd(b.net_hi_cents)}` : ""}
          </div>
          <BreakdownTip b={b} />
        </div>
      )}
    </td>
  );
}

function CaptureTable({ c }: { c?: AvenueCapture | null }) {
  if (!c || c.cells.length === 0) return <p className="text-gray-500">No measured sales for this avenue and category: its &ldquo;Sells at&rdquo; % is used.</p>;
  return (
    <div>
      <div className="text-gray-300 mb-1">Measured: sells at this share of market <span className="text-gray-500">({c.channel}, last 180 days, median and middle half)</span></div>
      <table><tbody>
        <tr>{c.cells.map((x) => <td key={x.band} className="px-2 text-center text-[10px] text-gray-500">{x.label}</td>)}</tr>
        <tr>{c.cells.map((x) => (
          <td key={x.band} className={`px-2 text-center tabular-nums ${x.n < 15 ? "text-gray-600" : "text-gray-100"}`} title={`${x.n} sales`}>
            {pct(x.p50)}<div className="text-[10px] text-gray-500">{pct(x.p25)}–{pct(x.p75)} · {x.n}</div>
          </td>
        ))}</tr>
      </tbody></table>
    </div>
  );
}

const DEFAULT_PRICES = "1, 2, 5, 10, 25, 50, 100, 250, 1000";
const parsePrices = (s: string) => s.split(/[\s,]+/).map((x) => Math.round(parseFloat(x.replace("$", "")) * 100)).filter((c) => c >= 0 && !Number.isNaN(c)).slice(0, 15);

function CompareTab() {
  const [cat, setCat] = useState<AvenueCategory>("raw");
  const [mode, setMode] = useState<"market" | "sale">("market");
  const [grade, setGrade] = useState<CaptureGrade>("");
  const [ps, setPs] = useState(DEFAULT_PRICES);
  const [res, setRes] = useState<Awaited<ReturnType<typeof compareSellAvenues>> | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    const prices = parsePrices(ps);
    if (prices.length === 0) return;
    const t = setTimeout(() => {
      compareSellAvenues(cat, prices, mode, cat === "graded" ? grade : "").then((r) => { setRes(r); setErr(""); }).catch((e) => setErr(String(e)));
    }, 300);
    return () => clearTimeout(t);
  }, [cat, ps, mode, grade]);
  const btn = (on: boolean) => `px-2 py-1 rounded ${on ? "bg-gray-800 text-white" : "text-gray-400 hover:text-gray-200"}`;
  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {CATS.map(([c, l]) => <button key={c} onClick={() => setCat(c)} className={btn(cat === c)}>{l}</button>)}
        <span className="mx-2 text-gray-700">|</span>
        <button onClick={() => setMode("market")} className={btn(mode === "market")} title="Each price is what the item is worth; it sells at the avenue's measured share of market">Market value</button>
        <button onClick={() => setMode("sale")} className={btn(mode === "sale")} title="Each price is what it sells for at the avenue">Sale price</button>
        {cat === "graded" && mode === "market" && (
          <select value={grade} onChange={(e) => setGrade(e.target.value as CaptureGrade)} className="rounded border border-gray-700 bg-gray-900 px-1 py-1 text-gray-200">
            <option value="">All grades</option><option value="psa-10">PSA 10</option><option value="psa-9">PSA 9</option>
            <option value="cgc-10">CGC 10</option><option value="cgc-10-pristine">CGC Pristine 10</option><option value="other">Other grades</option>
          </select>
        )}
        <span className="text-gray-500 ml-2">{mode === "market" ? "Market values" : "Sale prices"} $</span>
        <input value={ps} onChange={(e) => setPs(e.target.value)} className="w-72 rounded border border-gray-700 bg-gray-900 px-2 py-1 text-gray-200" />
      </div>
      {mode === "market" ? (
        <p className="text-gray-500">
          What you keep from an item <em>worth</em> each price. It sells at the share of market that avenue&apos;s sales get (blue
          &ldquo;sells&rdquo;, measured by price band over 180 days; * = no measure, your % from the avenue&apos;s terms), then the fees. Percent = what
          you keep ÷ market. Fanatics auctions sell at the hammer, and the 20% buyer&apos;s premium is added in the fees (FanCash pays the total). Hover for the range and every fee.
        </p>
      ) : (
        <p className="text-gray-500">
          What you keep when an item sells for each price (hover for every fee). Consigners&apos; shipping-in is spread over the items per shipment set on each avenue.
        </p>
      )}
      {err && <p className="text-red-400">{err}</p>}
      {!res ? <Spinner /> : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="text-gray-500"><tr>
              <th className="py-1 pr-2 text-left font-medium">Avenue</th>
              {res.prices.map((p) => <th key={p} className="py-1 px-2 text-right font-medium">{usd(p)}</th>)}
            </tr></thead>
            <tbody>
              {res.avenues.map((a) => (
                <tr key={a.key} className="border-t border-gray-800">
                  <td className="py-1 pr-2">
                    <div className="text-gray-200">{a.name}</div>
                    <div className="text-[10px] text-gray-500">{KIND[a.kind]}{a.payout_method === "credit" ? " · credit" : ""}{a.verified ? " · verified" : " · not verified"}</div>
                  </td>
                  {res.mode === "market"
                    ? a.market_breakdowns?.map((b) => <MarketCell key={b.market_cents} b={b} />)
                    : a.breakdowns?.map((b) => <NetCell key={b.sale_cents} b={b} />)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const BIN_CLS: Record<string, string> = {
  bulk: "text-gray-400", store: "text-amber-300", consign: "text-sky-300", list: "text-emerald-300", trade: "text-violet-300", unknown: "text-rose-300",
};

// One line per item: display_key [grade_key] [market $]; "sealed 54.99" for a
// sealed item by price.
function parseItems(text: string): SellExpectItem[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 1000).map((l, i) => {
    const parts = l.split(/[\s,]+/);
    const it: SellExpectItem = { item_id: String(i + 1) };
    for (const p of parts) {
      if (/^\$?\d+(\.\d+)?$/.test(p)) it.market_cents = Math.round(parseFloat(p.replace("$", "")) * 100);
      else if (p === "sealed" || p === "raw") it.category = p;
      else if (/^(psa|cgc|bgs|tag|pcg|sgc)-/.test(p)) { it.grade_key = p; it.category = "graded"; }
      else it.display_key = p;
    }
    return it;
  });
}

function SortTab() {
  const [text, setText] = useState("");
  const [minNet, setMinNet] = useState(100);
  const [bulk, setBulk] = useState(50);
  const [face, setFace] = useState(false);
  const [trade, setTrade] = useState(false);
  const [res, setRes] = useState<Awaited<ReturnType<typeof sellExpectation>> | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState("");
  const run = async () => {
    const items = parseItems(text);
    if (items.length === 0) return;
    setBusy(true); setErr("");
    try { setRes(await sellExpectation({ items, min_net_cents: minNet, bulk_below_cents: bulk, credit_at_face: face, allow_trade: trade })); }
    catch (e) { setErr(String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 text-xs">
      <p className="text-gray-500">
        The sell-expectation API the admin app&apos;s bins will call. One card per line: its display key, then a grade (psa-9, cgc-10, ...) for slabs, and a
        market price to override ours (needed for sealed: &ldquo;sealed 54.99&rdquo;).
      </p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder={"sv3pt5-en-199\nsv3pt5-en-199 psa-9\nsealed 54.99"}
        className="w-full rounded border border-gray-700 bg-gray-900 p-2 font-mono text-gray-200" />
      <div className="flex flex-wrap items-center gap-3 text-gray-400">
        <Field label="Bulk under (market)"><Money v={bulk} onChange={setBulk} w="w-14" /></Field>
        <Field label="Store if best nets under"><Money v={minNet} onChange={setMinNet} w="w-14" /></Field>
        <label className="flex items-center gap-1"><input type="checkbox" checked={face} onChange={(e) => setFace(e.target.checked)} /> credit at face value</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={trade} onChange={(e) => setTrade(e.target.checked)} /> trade-in can win</label>
        <button disabled={busy} onClick={run} className="px-2 py-1 rounded border border-indigo-800 text-indigo-200 hover:bg-indigo-950/60 disabled:opacity-40">{busy ? "Sorting…" : "Sort"}</button>
      </div>
      {err && <p className="text-red-400">{err}</p>}
      {res && (
        <>
          <div className="flex flex-wrap gap-4">
            {Object.entries(res.bins).map(([b, s]) => (
              <span key={b} className={BIN_CLS[b]}>{b}: {s.quantity} · {usd(s.expected_net_cents)}</span>
            ))}
          </div>
          <table className="w-full">
            <thead className="text-gray-500"><tr>
              <th className="py-1 pr-2 text-left font-medium">Card</th><th className="px-2 text-right font-medium">Market</th>
              <th className="px-2 text-left font-medium">Bin</th><th className="px-2 text-right font-medium">Expected net</th><th className="px-2 text-left font-medium">Why</th>
            </tr></thead>
            <tbody>
              {res.items.map((x) => (
                <Fragment key={x.item_id}>
                  <tr className="border-t border-gray-800 cursor-pointer hover:bg-gray-900/60" onClick={() => setOpen(open === x.item_id ? "" : x.item_id)}>
                    <td className="py-1 pr-2"><div className="text-gray-200">{x.name ?? x.display_key ?? x.category}</div>
                      <div className="text-[10px] text-gray-500">{x.display_key} {x.grade_key}</div></td>
                    <td className="px-2 text-right tabular-nums">{usd(x.market_cents)}<div className="text-[10px] text-gray-500">{x.market_source}</div></td>
                    <td className={`px-2 ${BIN_CLS[x.bin]}`}>{x.bin}{x.avenue ? <div className="text-[10px] text-gray-500">{x.options.find((o) => o.avenue === x.avenue)?.name}</div> : null}</td>
                    <td className="px-2 text-right tabular-nums">{usd(x.expected_net_cents)}</td>
                    <td className="px-2 text-gray-400">{x.error ? <span className="text-rose-300">{x.reason}</span> : x.reason}</td>
                  </tr>
                  {open === x.item_id && x.options.length > 0 && (
                    <tr><td colSpan={5} className="pb-2 pl-4">
                      <table className="text-[11px]"><tbody>
                        {x.options.map((o) => (
                          <tr key={o.avenue}>
                            <td className="pr-3 text-gray-300">{o.name}</td>
                            <td className="pr-3 text-gray-500">sells {pct(o.capture.ratio)} ({o.capture.source}{o.capture.n ? `, ${o.capture.n}` : ""}) = {usd(o.sale_cents)}</td>
                            <td className="pr-3 text-right text-gray-100">{usd(o.net_cents)}{o.net_cash_cents !== o.net_cents && <span className="text-gray-500"> · cash {usd(o.net_cash_cents)}</span>}</td>
                            <td className="pr-3 text-gray-500">{usd(o.net_lo_cents)}–{usd(o.net_hi_cents)}</td>
                            <td className="text-gray-500">{o.days_to_cash ? `${o.days_to_cash}d` : ""}{o.terms_verified ? "" : " · terms not verified"}</td>
                          </tr>
                        ))}
                      </tbody></table>
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

// ---- PSA auction vs BIN ----

const srcShort = (u?: CaptureUse) =>
  !u ? "" : u.source === "band" ? "price band" : u.source === "channel" ? "all prices" : u.source === "peers" ? "peers" : u.source === "assumed" ? "assumed" : "no measure";

function SaleCell({ b }: { b?: MarketBreakdown }) {
  if (!b) return <td className="px-2 text-right text-gray-600">—</td>;
  const u = b.capture;
  return (
    <>
      <td className="px-2 text-right tabular-nums" title={captureSrc(u)}>
        <div className="text-gray-200">{pct(u.ratio)} <span className="text-gray-500">= {usd(b.sale_cents)}</span></div>
        <div className="text-[10px] text-gray-500">{u.lo !== u.hi ? `${pct(u.lo)}–${pct(u.hi)} · ` : ""}{u.n ? `${u.n} sales · ` : ""}{srcShort(u)}</div>
      </td>
      <MarketCell b={b} />
    </>
  );
}

function PsaDetail({ x }: { x: PsaCompareItem }) {
  const h = x.history;
  const l = x.live;
  const all = x.live_auctions_all;
  return (
    <div className="grid gap-4 md:grid-cols-3 text-[11px] text-gray-400 py-1">
      <div>
        <div className="text-gray-300 mb-0.5">This card&apos;s PSA history (180 days)</div>
        {!h ? <div className="text-gray-600">Card not in the catalog.</div> : (
          <>
            <div>Auction: {h.auction_sales} sales{h.auction_approx ? ` (${h.auction_approx} pre-close bids)` : ""}{h.auction_median_pct != null ? `, median ${pct(h.auction_median_pct)} of market` : ""}</div>
            <div>Buy Now: {h.bin_sales} sales{h.bin_median_pct != null ? `, median ${pct(h.bin_median_pct)} of market` : ""}
              {h.bin_median_days_to_sell != null ? `, ${h.bin_median_days_to_sell} days to sell (median of ${h.bin_days_n})` : ""}</div>
            <div>Buy Now ended, no sale seen: {h.ended_no_sale}</div>
          </>
        )}
      </div>
      <div>
        <div className="text-gray-300 mb-0.5">PSA live now {l?.partial && <span className="ml-1 px-1 rounded border border-amber-900 text-[10px] text-amber-300" title="PSA's last store scan was incomplete">partial</span>}</div>
        {!l ? <div className="text-gray-600">—</div> : (
          <>
            <div>Buy Now: {l.bin_copies} {l.bin_copies === 1 ? "copy" : "copies"}{l.bin_lowest_cents != null ? `, lowest ${usd(l.bin_lowest_cents)}` : ""}
              {l.bin_median_ask_pct != null ? `, median ask ${pct(l.bin_median_ask_pct)} of market` : ""}</div>
            {l.bin.map((c, i) => (
              <div key={i} className="pl-2 text-gray-500">
                {c.url ? <a href={c.url} target="_blank" rel="noreferrer" className="hover:text-indigo-300">{usd(c.price_cents)}</a> : usd(c.price_cents)}
                {c.ask_pct != null ? ` (${pct(c.ask_pct)})` : ""} · listed {fmtDays(c.days_listed, c.at_least)}
              </div>
            ))}
            <div className="mt-0.5">Auctions: {l.auctions.length}</div>
            {l.auctions.map((a, i) => (
              <div key={i} className="pl-2 text-gray-500">
                {a.url ? <a href={a.url} target="_blank" rel="noreferrer" className="hover:text-indigo-300">{usd(a.bid_cents)}</a> : usd(a.bid_cents)}
                {` · ${a.bids} bids`}{a.ends_at ? ` · ends ${new Date(a.ends_at).toLocaleString()}` : ""}
              </div>
            ))}
          </>
        )}
      </div>
      <div>
        <div className="text-gray-300 mb-0.5">Live auctions, all sellers</div>
        {!all ? <div className="text-gray-600">—</div> : !all.tracked ? <div>not tracked</div> : (
          <div>{(all.ebay ?? 0) + (all.fanatics ?? 0)} copies at auction now (eBay {all.ebay ?? 0}, Fanatics {all.fanatics ?? 0})</div>
        )}
      </div>
    </div>
  );
}

function PsaLimits({ limits }: { limits?: string[] }) {
  return (
    <ul className="list-disc pl-4 text-[11px] text-gray-500 space-y-0.5">
      {(limits?.length ? limits : PSA_LIMITS).map((t) => <li key={t}>{t}</li>)}
    </ul>
  );
}

function PsaTab() {
  const [text, setText] = useState("");
  const [premium, setPremium] = useState(loadPremium);
  const [premiumText, setPremiumText] = useState(() => String(Math.round(loadPremium() * 1000) / 10));
  const [res, setRes] = useState<PsaCompareResponse | null>(null);
  const [lineErrors, setLineErrors] = useState<PsaLineError[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState("");
  const run = async () => {
    const { items, errors } = parsePsaLines(text);
    setLineErrors(errors);
    if (items.length === 0) { setRes(null); return; }
    setBusy(true); setErr("");
    try { setRes(await psaCompare(items, premium)); } catch (e) { setErr(String(e)); } finally { setBusy(false); }
  };
  const onPremium = (v: string) => {
    setPremiumText(v);
    const f = parseFloat(v);
    const p = Number.isFinite(f) ? Math.min(1, Math.max(0, f / 100)) : 0;
    setPremium(p);
    savePremium(p);
  };
  const t = useMemo(() => (res ? totals(res.items, premium) : null), [res, premium]);
  const scan = res?.store_scan;
  return (
    <div className="space-y-2 text-xs">
      <p className="text-gray-500">
        For each PSA slab: what it should net in PSA Consignment&apos;s auctions and as a PSA Buy Now (the &ldquo;PSA Consignment (auction)&rdquo; and
        &ldquo;(Buy Now)&rdquo; avenues: market × what PSA&apos;s sales of that format get, less PSA&apos;s fees), with the card&apos;s own PSA history and live copies.
        One card per line, as in Sort a list: card key, PSA grade (psa-10, psa-9, …), and a market price to override ours.
      </p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder={"sv3pt5-en-199 psa-10\nsv3pt5-en-199 psa-9 $150"}
        className="w-full rounded border border-gray-700 bg-gray-900 p-2 font-mono text-gray-200" />
      <div className="flex flex-wrap items-center gap-3 text-gray-400">
        <Field label="Auction premium" hint="Pick Auction only when its net beats Buy Now's by at least this much (0 allowed). Saved in this browser.">
          <span className="inline-flex items-center gap-0.5">
            <input value={premiumText} inputMode="decimal" onChange={(e) => onPremium(e.target.value)}
              className="w-12 rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-right text-gray-200" />%
          </span>
        </Field>
        <button disabled={busy} onClick={run} className="px-2 py-1 rounded border border-indigo-800 text-indigo-200 hover:bg-indigo-950/60 disabled:opacity-40">{busy ? "Comparing…" : "Compare"}</button>
        {scan && !scan.complete && (
          <span className="px-1.5 rounded border border-amber-900 text-[10px] text-amber-300" title={`Last PSA store scan saw ${scan.seen.toLocaleString()} of ${scan.total.toLocaleString()} listings`}>
            PSA live counts partial
          </span>
        )}
      </div>
      {err && <p className="text-red-400">{err}</p>}
      {lineErrors.length > 0 && (
        <ul className="text-rose-300 space-y-0.5">
          {lineErrors.map((e) => <li key={e.line}>Line {e.line} &ldquo;{e.text}&rdquo;: {e.error}</li>)}
        </ul>
      )}
      {res && t && (
        <>
          <table className="w-full">
            <thead className="text-gray-500"><tr>
              <th className="py-1 pr-2 text-left font-medium">Card</th>
              <th className="px-2 text-right font-medium">Market</th>
              <th className="px-2 text-right font-medium">Auction sells</th><th className="px-2 text-right font-medium">Auction net</th>
              <th className="px-2 text-right font-medium">BIN sells</th><th className="px-2 text-right font-medium">BIN net</th>
              <th className="px-2 text-left font-medium">Recommendation</th>
            </tr></thead>
            <tbody>
              {res.items.map((x) => {
                const p = x.auction && x.bin ? pick(x.auction.net_cents, x.bin.net_cents, premium) : null;
                return (
                  <Fragment key={x.item_id}>
                    <tr className="border-t border-gray-800 cursor-pointer hover:bg-gray-900/60" onClick={() => setOpen(open === x.item_id ? "" : x.item_id)}>
                      <td className="py-1 pr-2"><div className="text-gray-200">{x.name || x.display_key}</div>
                        <div className="text-[10px] text-gray-500">{x.display_key} {x.grade_key}</div></td>
                      <td className="px-2 text-right tabular-nums">{usd(x.market_cents)}<div className="text-[10px] text-gray-500">{x.market_source}</div></td>
                      {x.error || x.market_cents == null ? (
                        <td colSpan={5} className="px-2 text-rose-300">{x.reason || x.error}</td>
                      ) : (
                        <>
                          <SaleCell b={x.auction} />
                          <SaleCell b={x.bin} />
                          <td className="px-2">
                            {p ? (
                              <>
                                <div className={p.pick === "auction" ? "text-sky-300" : "text-emerald-300"}>{p.pick === "auction" ? "Auction" : "BIN"}</div>
                                <div className="text-[10px] text-gray-500">auction {p.diff_cents >= 0 ? "+" : ""}{usd(p.diff_cents)}{x.bin && x.bin.net_cents > 0 ? ` (${p.diff_pct >= 0 ? "+" : ""}${pct(p.diff_pct)})` : ""}</div>
                              </>
                            ) : <span className="text-gray-500">{x.reason}</span>}
                            {x.below_ask && <div className="mt-0.5 inline-block px-1 rounded border border-amber-900 text-[10px] text-amber-300">PSA BIN copies listed below this</div>}
                          </td>
                        </>
                      )}
                    </tr>
                    {open === x.item_id && !x.error && x.market_cents != null && (
                      <tr><td colSpan={7} className="pb-2 pl-4"><PsaDetail x={x} /></td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-4 border-t border-gray-800 pt-2 text-gray-300">
            <span className="text-sky-300">Auction: {t.auction.items} {t.auction.items === 1 ? "card" : "cards"} · {usd(t.auction.net_cents)}</span>
            <span className="text-emerald-300">BIN: {t.bin.items} {t.bin.items === 1 ? "card" : "cards"} · {usd(t.bin.net_cents)}</span>
            <span>Picks total {usd(t.auction.net_cents + t.bin.net_cents)}</span>
            <span className="text-gray-500">All at auction {usd(t.all_auction_net_cents)} · all as BIN {usd(t.all_bin_net_cents)}</span>
            {t.errors > 0 && <span className="text-rose-300">{t.errors} with errors (left out)</span>}
          </div>
          {res.note && <p className="text-[11px] text-gray-500">{res.note}</p>}
        </>
      )}
      <PsaLimits limits={res?.limits} />
    </div>
  );
}

const emptyTerms = (): AvenueTerms => ({ accepts: true, tiers: [{ payout_pct: 0.85 }], payout_method: "cash" });

function TiersEditor({ tiers, onChange }: { tiers: AvenueTier[]; onChange: (t: AvenueTier[]) => void }) {
  const set = (i: number, t: Partial<AvenueTier>) => onChange(tiers.map((x, j) => (j === i ? { ...x, ...t } : x)));
  const addRow = () => {
    const last = tiers[tiers.length - 1];
    const prev = tiers.length > 1 ? tiers[tiers.length - 2].up_to_cents ?? 0 : 0;
    onChange([...tiers.slice(0, -1), { ...last, up_to_cents: Math.max(prev * 2, 999) }, { payout_pct: last.payout_pct }]);
  };
  return (
    <table className="text-xs">
      <thead className="text-gray-500"><tr><th className="pr-2 text-left font-medium">Sale price up to</th><th className="px-2 text-left font-medium">You keep</th><th className="px-2 text-left font-medium">minus per item</th><th /></tr></thead>
      <tbody>
        {tiers.map((t, i) => (
          <tr key={i}>
            <td className="pr-2 py-0.5">{i === tiers.length - 1 ? <span className="text-gray-500">and above</span> : <Money v={t.up_to_cents} onChange={(c) => set(i, { up_to_cents: c })} />}</td>
            <td className="px-2"><Pct v={t.payout_pct} onChange={(f) => set(i, { payout_pct: f })} /></td>
            <td className="px-2"><Money v={t.flat_cents} onChange={(c) => set(i, { flat_cents: c })} w="w-14" /></td>
            <td>{tiers.length > 1 && <button onClick={() => {
              const n = tiers.filter((_, j) => j !== i);
              if (i === tiers.length - 1) n[n.length - 1] = { ...n[n.length - 1], up_to_cents: undefined };
              onChange(n);
            }} className="text-gray-500 hover:text-rose-300">✕</button>}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><td colSpan={4}><button onClick={addRow} className="text-indigo-300 hover:text-indigo-200">+ tier</button></td></tr></tfoot>
    </table>
  );
}

function TermsEditor({ t, onChange }: { t: AvenueTerms; onChange: (t: AvenueTerms) => void }) {
  const set = <K extends keyof AvenueTerms>(k: K, v: AvenueTerms[K]) => onChange({ ...t, [k]: v });
  return (
    <div className="grid gap-3 md:grid-cols-2 text-xs">
      <div className="space-y-2">
        <div className="text-gray-300">Payout tiers</div>
        <TiersEditor tiers={t.tiers} onChange={(v) => set("tiers", v)} />
        <Field label="Buyer's premium" hint="Fanatics: the tiers apply to the total with the premium"><Pct v={t.buyer_premium_pct} onChange={(v) => set("buyer_premium_pct", v)} /></Field>
        <Field label="Commission cap per item"><Money v={t.fee_cap_cents} onChange={(v) => set("fee_cap_cents", v)} /></Field>
        <div className="text-gray-300 pt-1">Per-item fees</div>
        <Field label="Listing fee" hint="Charged per item listed, sold or not"><Money v={t.listing_fee_cents} onChange={(v) => set("listing_fee_cents", v)} /></Field>
        <Field label="Unsold fee"><Money v={t.unsold_fee_cents} onChange={(v) => set("unsold_fee_cents", v)} /></Field>
        <Field label="Unsold items are">
          <select value={t.unsold_outcome ?? ""} onChange={(e) => set("unsold_outcome", e.target.value as AvenueTerms["unsold_outcome"])} className="rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200">
            <option value="">—</option><option value="returned">returned</option><option value="kept">kept by them</option><option value="relisted">relisted</option>
          </select>
        </Field>
        <Field label="Service surcharge (sold)"><Money v={t.surcharge_cents} onChange={(v) => set("surcharge_cents", v)} /></Field>
      </div>
      <div className="space-y-2">
        <div className="text-gray-300">Shipping</div>
        <Field label="Shipping in, per shipment" hint="Your cost to send a box to the consigner"><Money v={t.ship_in_cents} onChange={(v) => set("ship_in_cents", v)} /></Field>
        <Field label="Items per shipment">
          <input type="number" min={1} value={t.items_per_shipment ?? ""} onChange={(e) => set("items_per_shipment", Math.max(0, +e.target.value || 0))}
            className="w-20 rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200" />
        </Field>
        <Field label="Buyer pays shipping"><Money v={t.shipping_charged_cents} onChange={(v) => set("shipping_charged_cents", v)} /></Field>
        <Field label="Your envelope / up to"><Money v={t.envelope_cents} onChange={(v) => set("envelope_cents", v)} w="w-14" /> <Money v={t.envelope_max_cents} onChange={(v) => set("envelope_max_cents", v)} w="w-16" /></Field>
        <Field label="Your tracked package"><Money v={t.tracked_cents} onChange={(v) => set("tracked_cents", v)} /></Field>
        <div className="text-gray-300 pt-1">Processing / order fee</div>
        <Field label="Percent + per order"><Pct v={t.processing_pct} onChange={(v) => set("processing_pct", v)} /> <Money v={t.processing_cents} onChange={(v) => set("processing_cents", v)} w="w-14" /></Field>
        <Field label="Small orders: fee / up to"><Money v={t.processing_small_cents} onChange={(v) => set("processing_small_cents", v)} w="w-14" /> <Money v={t.small_order_max_cents} onChange={(v) => set("small_order_max_cents", v)} w="w-16" /></Field>
        <div className="text-gray-300 pt-1">Payout and expectations</div>
        <Field label="Paid as">
          <select value={t.payout_method ?? "cash"} onChange={(e) => set("payout_method", e.target.value as AvenueTerms["payout_method"])} className="rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200">
            <option value="cash">cash</option><option value="credit">credit</option>
          </select>
          {t.payout_method === "credit" && <>cash-out <Pct v={t.cash_out_pct} onChange={(v) => set("cash_out_pct", v)} /></>}
        </Field>
        <Field label="Sells at (÷ market)" hint="The hammer / sale price ÷ market. Used when there are too few measured sales, or always if ticked">
          <Pct v={t.realized_pct} onChange={(v) => set("realized_pct", v)} />
          <label className="flex items-center gap-1"><input type="checkbox" checked={!!t.use_realized} onChange={(e) => set("use_realized", e.target.checked)} /> use instead of measured</label>
        </Field>
        <Field label="Worth sending from"><Money v={t.min_item_cents} onChange={(v) => set("min_item_cents", v)} /></Field>
        <Field label="Days to cash">
          <input type="number" min={0} value={t.days_to_cash ?? ""} onChange={(e) => set("days_to_cash", Math.max(0, +e.target.value || 0))}
            className="w-20 rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200" />
        </Field>
      </div>
      <label className="md:col-span-2 block text-gray-400">Notes
        <textarea value={t.notes ?? ""} rows={2} onChange={(e) => set("notes", e.target.value)} className="mt-1 w-full rounded border border-gray-700 bg-gray-900 p-2 text-gray-200" />
      </label>
    </div>
  );
}

function AvenueEditor({ a, onSaved, onClose }: { a: SellAvenue; onSaved: () => void; onClose: () => void }) {
  const [d, setD] = useState<SellAvenue>(a);
  const [cat, setCat] = useState<AvenueCategory>(() => (CATS.find(([c]) => a.terms[c]?.accepts)?.[0] ?? "raw"));
  const [prev, setPrev] = useState<AvenueBreakdown[]>([]);
  const [prevM, setPrevM] = useState<MarketBreakdown[]>([]);
  const [cap, setCap] = useState<AvenueCapture | null | undefined>((a as SellAvenueOut).capture?.[cat]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof SellAvenue>(k: K, v: SellAvenue[K]) => setD((x) => ({ ...x, [k]: v }));
  const terms = d.terms[cat];
  useEffect(() => {
    if (!terms?.accepts || terms.tiers.length === 0) { setPrev([]); setPrevM([]); setCap(null); return; }
    const t = setTimeout(() => {
      previewSellAvenue(d, cat, parsePrices(DEFAULT_PRICES)).then((r) => {
        setPrev(r.breakdowns); setPrevM(r.market_breakdowns ?? []); setCap(r.capture); setMsg("");
      }).catch((e) => setMsg(String(e)));
    }, 400);
    return () => clearTimeout(t);
  }, [d, cat, terms]);
  const save = async () => {
    setBusy(true); setMsg("");
    try { await saveSellAvenue(d); onSaved(); setMsg("Saved"); } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true);
    try { await deleteSellAvenue(d.key); onSaved(); onClose(); } catch (e) { setMsg(String(e)); setBusy(false); }
  };
  const input = "rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200";
  return (
    <div className="rounded border border-indigo-900 bg-gray-950 p-3 space-y-3 text-xs">
      <div className="grid gap-2 md:grid-cols-3">
        <Field label="Name"><input value={d.name} onChange={(e) => set("name", e.target.value)} className={`${input} w-56`} /></Field>
        <Field label="Kind">
          <select value={d.kind} onChange={(e) => set("kind", e.target.value as SellAvenue["kind"])} className={input}>
            {Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Format">
          <select value={d.format} onChange={(e) => set("format", e.target.value as SellAvenue["format"])} className={input}>
            <option value="auction">auction</option><option value="fixed">fixed price</option><option value="both">both</option>
          </select>
        </Field>
        <Field label="Status">
          <select value={d.status} onChange={(e) => set("status", e.target.value as SellAvenue["status"])} className={input}>
            <option value="active">active</option><option value="investigate">to investigate</option><option value="off">off</option>
          </select>
        </Field>
        <Field label="eBay seller" hint="Its eBay username: sold results are measured from it"><input value={d.ebay_seller ?? ""} onChange={(e) => set("ebay_seller", e.target.value.trim())} className={`${input} w-40`} /></Field>
        <Field label="Measured as" hint="Channel its sales are measured from: fanatics_auction, fanatics_bin, consigner:<ebay user>, ebay_all. Blank = from the eBay seller">
          <input value={d.capture_channel ?? ""} placeholder={(a as SellAvenueOut).capture_channel_used || "—"} onChange={(e) => set("capture_channel", e.target.value.trim())} className={`${input} w-40`} />
        </Field>
        <Field label="Website"><input value={d.website ?? ""} onChange={(e) => set("website", e.target.value)} className={`${input} w-56`} /></Field>
        <Field label="Terms source"><input value={d.source ?? ""} onChange={(e) => set("source", e.target.value)} className={`${input} w-56`} /></Field>
        <Field label="Checked on"><input type="date" value={d.checked_on ?? ""} onChange={(e) => set("checked_on", e.target.value)} className={input} /></Field>
        <label className="flex items-center gap-2 text-gray-300"><input type="checkbox" checked={d.verified} onChange={(e) => set("verified", e.target.checked)} /> I confirmed these terms</label>
      </div>
      <label className="block text-gray-400">To investigate
        <textarea value={d.investigate ?? ""} rows={2} onChange={(e) => set("investigate", e.target.value)} className="mt-1 w-full rounded border border-gray-700 bg-gray-900 p-2 text-gray-200" />
      </label>
      <div className="flex gap-1">
        {CATS.map(([c, l]) => (
          <button key={c} onClick={() => setCat(c)} className={`px-2 py-1 rounded ${cat === c ? "bg-gray-800 text-white" : "text-gray-400 hover:text-gray-200"}`}>
            {l}{d.terms[c]?.accepts ? "" : " (no)"}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-gray-300">
        <input type="checkbox" checked={!!terms?.accepts} onChange={(e) => set("terms", { ...d.terms, [cat]: e.target.checked ? { ...(terms ?? emptyTerms()), accepts: true } : { ...(terms ?? emptyTerms()), accepts: false } })} />
        Takes {CATS.find(([c]) => c === cat)![1].toLowerCase()}
      </label>
      {terms?.accepts && (
        <>
          <TermsEditor t={terms} onChange={(t) => set("terms", { ...d.terms, [cat]: t })} />
          <CaptureTable c={cap} />
          <div>
            <div className="text-gray-300 mb-1">Worked examples (hover for each fee)</div>
            <table><tbody><tr>
              <td />{prev.map((b) => <td key={b.sale_cents} className="text-center text-[10px] text-gray-500 px-2">{usd(b.sale_cents)}</td>)}
            </tr><tr><td className="pr-2 text-[10px] text-gray-500">worth (market)</td>{prevM.map((b) => <MarketCell key={b.market_cents} b={b} />)}</tr>
            <tr><td className="pr-2 text-[10px] text-gray-500">sells for</td>{prev.map((b) => <NetCell key={b.sale_cents} b={b} />)}</tr></tbody></table>
          </div>
        </>
      )}
      <div className="flex items-center gap-2">
        <button disabled={busy} onClick={save} className="px-2 py-1 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/60 disabled:opacity-40">Save</button>
        {a.updated_at && <button disabled={busy} onClick={reset} className="px-2 py-1 rounded border border-gray-700 text-gray-400 hover:bg-gray-800 disabled:opacity-40">
          {a.seeded ? "Reset to researched rates" : "Delete"}
        </button>}
        <button onClick={onClose} className="text-gray-500 hover:text-gray-300">close</button>
        {msg && <span className="text-gray-300">{msg}</span>}
      </div>
    </div>
  );
}

function AvenuesTab() {
  const [list, setList] = useState<SellAvenueOut[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState("");
  const [adding, setAdding] = useState<SellAvenue | null>(null);
  const load = useCallback(() => { fetchSellAvenues().then((r) => setList(r.avenues)).catch((e) => setErr(String(e))); }, []);
  useEffect(load, [load]);
  const groups = useMemo(() => {
    const g: Record<string, SellAvenueOut[]> = { active: [], investigate: [], off: [] };
    for (const a of list ?? []) g[a.status]?.push(a);
    return g;
  }, [list]);
  if (err) return <p className="text-xs text-red-400">{err}</p>;
  if (!list) return <Spinner />;
  const title = { active: "Selling avenues", investigate: "To investigate", off: "Off" } as Record<string, string>;
  return (
    <div className="space-y-4 text-xs">
      {(["active", "investigate", "off"] as const).map((s) => groups[s].length > 0 && (
        <section key={s} className="space-y-1">
          <h2 className="text-sm text-gray-200">{title[s]} <span className="text-gray-500">{groups[s].length}</span></h2>
          {groups[s].map((a) => (
            <div key={a.key} className="rounded border border-gray-800 bg-gray-950/60">
              <button onClick={() => setOpen(open === a.key ? "" : a.key)} className="w-full flex flex-wrap items-center gap-3 px-3 py-2 text-left hover:bg-gray-900/60">
                <span className="text-gray-100">{a.name}</span>
                <span className="text-gray-500">{KIND[a.kind]} · {a.format}</span>
                <span className="text-gray-400">{CATS.filter(([c]) => a.terms[c]?.accepts).map(([, l]) => l).join(", ") || "terms not entered"}</span>
                {a.status === "active" && (a.verified
                  ? <span className="text-emerald-300">verified</span>
                  : <span className="text-amber-300" title={a.source}>not verified{a.checked_on ? ` (source ${a.checked_on})` : ""}</span>)}
                {a.investigate && <span className="text-gray-500 truncate max-w-md" title={a.investigate}>? {a.investigate}</span>}
              </button>
              {open === a.key && <div className="p-2"><AvenueEditor a={a} onSaved={load} onClose={() => setOpen("")} /></div>}
            </div>
          ))}
        </section>
      ))}
      {adding ? <AvenueEditor a={adding} onSaved={() => { setAdding(null); load(); }} onClose={() => setAdding(null)} /> : (
        <button onClick={() => {
          const key = window.prompt("Short key for the new avenue (lowercase, e.g. my_lgs)")?.trim().toLowerCase();
          if (key) setAdding({ key, name: key, kind: "consigner", format: "auction", status: "active", verified: false, terms: { raw: emptyTerms() } });
        }} className="px-2 py-1 rounded border border-indigo-800 text-indigo-200 hover:bg-indigo-950/60">+ Add an avenue</button>
      )}
    </div>
  );
}

export default function SellAvenuesPage() {
  const [tab, setTab] = useState<"compare" | "sort" | "psa" | "avenues">("compare");
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl text-gray-100">Sell avenues</h1>
        <p className="text-sm text-gray-400">
          Every place to sell and what it charges, for raw singles, graded and sealed. Rates are seeded from published fee schedules and marked
          not verified until you confirm them. The sell-expectation and channel analysis read these terms.
        </p>
      </div>
      <div className="flex gap-1 text-sm">
        {(["compare", "sort", "psa", "avenues"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`px-3 py-1 rounded ${tab === t ? "bg-gray-800 text-white" : "text-gray-400 hover:text-gray-200"}`}>
            {{ compare: "Compare", sort: "Sort a list", psa: "PSA auction vs BIN", avenues: "Avenues & terms" }[t]}
          </button>
        ))}
      </div>
      {tab === "compare" ? <CompareTab /> : tab === "sort" ? <SortTab /> : tab === "psa" ? <PsaTab /> : <AvenuesTab />}
    </div>
  );
}
