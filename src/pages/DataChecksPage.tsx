import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  fetchCheckPrices, fetchSalesCollection,
  type CheckPriceReport, type SalesCollectionReport,
} from "../lib/api";
import { checkRuleLabel, collectionStatus, filterCheckRows, sortCheckRows } from "../lib/dataChecks";
import { Spinner, ErrorMsg } from "../components/Spinner";

const usd = (c: number) => `$${(c / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (s?: string) => (s ? s.slice(0, 10) : "—");

// Data checks for English cards from Surging Sparks on: graded prices that
// look wrong (left out of EV), and whether each set's sales are collected.
export default function DataChecksPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "sales" ? "sales" : "prices";
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-white">Data checks</h1>
        <p className="text-sm text-gray-500 max-w-3xl">
          English cards released from Surging Sparks on. A price listed here shows as suspect on the card page and is left out of
          grading EV, Hunt and the Pricing API until the data is fixed.
        </p>
      </div>
      <div className="flex gap-6 border-b border-gray-800">
        {([["prices", "Check price"], ["sales", "Sales collection"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setParams(k === "prices" ? {} : { tab: k }, { replace: true })}
            className={`pb-2 -mb-px text-sm border-b-2 ${tab === k ? "border-indigo-500 text-white" : "border-transparent text-gray-500 hover:text-gray-300"}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === "prices" ? <CheckPrices /> : <SalesCollection />}
    </div>
  );
}

function CheckPrices() {
  const [rep, setRep] = useState<CheckPriceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [set, setSet] = useState("");
  useEffect(() => {
    fetchCheckPrices().then(setRep).catch((e: Error) => setError(e.message));
  }, []);
  const rows = useMemo(() => (rep ? sortCheckRows(filterCheckRows(rep.rows ?? [], set)) : []), [rep, set]);
  if (error) return <ErrorMsg msg={error} />;
  if (!rep) return <Spinner />;
  const counts = rep.counts ?? {};
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-400">
        <select value={set} onChange={(e) => setSet(e.target.value)} className="rounded bg-gray-900 border border-gray-700 px-2 py-1 text-gray-200">
          <option value="">All sets</option>
          {(rep.sets ?? []).map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
        {Object.entries(counts).map(([k, n]) => (
          <span key={k} className="rounded border border-gray-800 px-2 py-0.5">{checkRuleLabel(k).replace(/_/g, " ")}: {n}</span>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-gray-500">No suspect prices{set ? " in this set" : ""}.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-xs text-gray-500 text-left">
              <tr>
                <th className="px-2 py-1">Card</th><th className="px-2 py-1">Set</th><th className="px-2 py-1">Grade</th>
                <th className="px-2 py-1 text-right">Price</th><th className="px-2 py-1">Rule</th><th className="px-2 py-1">Against</th>
                <th className="px-2 py-1 text-right">Ratio</th><th className="px-2 py-1 text-right">Sales 90d</th><th className="px-2 py-1 text-right">Median 90d</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {rows.map((r) => (
                <tr key={`${r.display_key}-${r.grade}`} className="text-gray-300" title={r.reason}>
                  <td className="px-2 py-1">
                    <Link to={`/cards/${encodeURIComponent(r.display_key)}`} className="text-indigo-300 hover:underline">{r.name}</Link>{" "}
                    <span className="text-gray-500">#{r.number}</span>
                  </td>
                  <td className="px-2 py-1">{r.set_name}</td>
                  <td className="px-2 py-1">{r.grade.toUpperCase()}</td>
                  <td className="px-2 py-1 text-right">{usd(r.price_cents)}{r.source ? <span className="text-gray-500"> {r.source}</span> : null}</td>
                  <td className="px-2 py-1">{(r.rules ?? []).map(checkRuleLabel).join(", ")}</td>
                  <td className="px-2 py-1">{r.against_grade.toUpperCase()} {usd(r.against_cents)}</td>
                  <td className="px-2 py-1 text-right">{r.ratio.toFixed(1)}x <span className="text-gray-500">/ {r.limit}x</span></td>
                  <td className="px-2 py-1 text-right">{r.sales_90d}</td>
                  <td className="px-2 py-1 text-right">{r.median_90d_cents != null ? usd(r.median_90d_cents) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SalesCollection() {
  const [rep, setRep] = useState<SalesCollectionReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetchSalesCollection().then(setRep).catch((e: Error) => setError(e.message));
  }, []);
  if (error) return <ErrorMsg msg={error} />;
  if (!rep) return <Spinner />;
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500 max-w-3xl">
        A source is collecting when it recorded a sale for the set in the last {rep.collecting_within_days} days.
        "No PSA 10 sale" counts cards with {rep.psa_copies_min}+ PSA graded copies and no PSA 10 sale in 90 days.
      </p>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="text-xs text-gray-500 text-left">
            <tr>
              <th className="px-2 py-1">Set</th><th className="px-2 py-1 text-right">Cards</th><th className="px-2 py-1 text-right">No PSA 10 sale</th>
              <th className="px-2 py-1">Source</th><th className="px-2 py-1">Status</th><th className="px-2 py-1">Last sale</th>
              <th className="px-2 py-1">Last recorded</th><th className="px-2 py-1 text-right">30d</th><th className="px-2 py-1 text-right">90d</th>
              <th className="px-2 py-1 text-right">Cards sold 90d</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800">
            {(rep.sets ?? []).flatMap((s) => (s.sources ?? []).map((src, i) => {
              const st = collectionStatus(src);
              const tone = st === "collecting" ? "text-emerald-300" : st === "collecting, no sales" ? "text-amber-300" : "text-rose-300";
              return (
                <tr key={`${s.code}-${src.source}`} className="text-gray-300">
                  <td className="px-2 py-1">{i === 0 ? s.name : ""}</td>
                  <td className="px-2 py-1 text-right">{i === 0 ? s.cards : ""}</td>
                  <td className="px-2 py-1 text-right">{i === 0 ? s.psa100_no_psa10_90d : ""}</td>
                  <td className="px-2 py-1 capitalize">{src.source}</td>
                  <td className={`px-2 py-1 ${tone}`}>{st}</td>
                  <td className="px-2 py-1">
                    {day(src.last_sale_at)}
                    {src.days_since_last_sale != null ? <span className="text-gray-500"> ({src.days_since_last_sale}d)</span> : null}
                  </td>
                  <td className="px-2 py-1">{day(src.last_recorded_at)}</td>
                  <td className="px-2 py-1 text-right">{src.sales_30d}</td>
                  <td className="px-2 py-1 text-right">{src.sales_90d}</td>
                  <td className="px-2 py-1 text-right">{src.cards_with_sale_90d}</td>
                </tr>
              );
            }))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
