// Profit per graded copy and suggested S/A/B/C tiers, for the watchlist or
// one set (admin). Suggestions only: Phil's own tier is shown beside them
// and never changed.

import { useEffect, useMemo, useState } from "react";
import { fetchGradeProfit, fetchWatchlist, type GradeProfit, type Payout, type ProfitBoard, type ProfitCard, type ShipMode } from "../lib/api";
import {
  aCardsText, confidenceText, graderText, loadProfitPrefs, pct, profitableCount, saveProfitPrefs, shipText, sortBySuggestion, splitCombined, tierCellText, usd,
} from "../lib/gradeProfit";

const signCls = (v?: number) => (v == null ? "" : v > 0 ? "text-green-400" : v < 0 ? "text-red-400" : "");

function Row({ c, own }: { c: ProfitCard; own?: string | null }) {
  const p: GradeProfit = c.profit;
  const g = p.best;
  return (
    <tr className="border-t border-gray-800 align-top">
      <td className="py-1.5 pr-2">
        <div className="font-medium text-gray-200">{c.name} <span className="text-gray-500">#{c.number}</span></div>
        <div className="text-[11px] text-gray-500">{c.set_name}</div>
      </td>
      <td className="py-1.5 pr-2 font-semibold" title="Suggested tier (yours in brackets; yours always wins)">{tierCellText(p, own)}</td>
      <td className="py-1.5 pr-2 text-xs max-w-xs">
        {p.reason}
        {p.label && <div className="text-[11px] text-amber-300">{p.label}</div>}
        {p.big_ticket && (
          <div className="text-[11px] text-gray-400">
            One miss costs {usd(p.big_ticket.miss_cost_cents)} · same money buys {aCardsText(p.big_ticket.a_cards)} average A cards
          </div>
        )}
      </td>
      <td className={`py-1.5 pr-2 text-right ${signCls(g?.profit_cents)}`} title={g ? `revenue ${usd(g.revenue_cents)} − total cost ${usd(g.total_cost_cents)}` : undefined}>{usd(g?.profit_cents)}</td>
      <td className="py-1.5 pr-2 text-right">{pct(g?.return)}</td>
      <td className={`py-1.5 pr-2 text-right ${signCls(g?.stress_profit_cents)}`}>{usd(g?.stress_profit_cents)}</td>
      <td className="py-1.5 pr-2 text-right" title={g?.chance_note}>{pct(g?.chance)}</td>
      <td className={`py-1.5 pr-2 text-right ${signCls(g?.miss_result_cents)}`}>{usd(g?.miss_result_cents)}</td>
      <td className="py-1.5 pr-2">{confidenceText(p.confidence)}</td>
      <td className="py-1.5 pr-2" title={p.graders.map((x) => `${x.grader.toUpperCase()}: ${x.dropped ?? x.missing ?? usd(x.profit_cents)}${x.estimate ? " (estimate)" : ""}`).join(" · ")}>{graderText(p)}</td>
      <td className="py-1.5 pr-2 text-right">{usd(g?.pay_up_to_cents)}</td>
      <td className="py-1.5 pr-2 text-xs" title={p.ship.note}>{shipText(p)}</td>
    </tr>
  );
}

function Table({ cards, ownTiers }: { cards: ProfitCard[]; ownTiers?: Record<string, string | null | undefined> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-500">
            <th className="pr-2">Card</th>
            <th className="pr-2">Suggested</th>
            <th className="pr-2">Reason</th>
            <th className="pr-2 text-right">Profit</th>
            <th className="pr-2 text-right">Return</th>
            <th className="pr-2 text-right">If 10s drop 20%</th>
            <th className="pr-2 text-right">Chance of 10</th>
            <th className="pr-2 text-right">On a miss</th>
            <th className="pr-2">Confidence</th>
            <th className="pr-2">Grader</th>
            <th className="pr-2 text-right">Pay up to, delivered</th>
            <th className="pr-2">Shipping</th>
          </tr>
        </thead>
        <tbody>{cards.map((c) => <Row key={c.display_key} c={c} own={ownTiers?.[c.display_key]} />)}</tbody>
      </table>
    </div>
  );
}

export default function GradeProfitPanel({ set }: { set?: string }) {
  const [prefs, setPrefs] = useState(loadProfitPrefs);
  const [ownTiers, setOwnTiers] = useState<Record<string, string | null | undefined>>({});

  // Phil's own tiers, shown beside the suggestions (read only).
  useEffect(() => {
    fetchWatchlist(true)
      .then((r) => setOwnTiers(Object.fromEntries(r.items.map((it) => [it.display_key, it.tier]))))
      .catch(() => setOwnTiers({}));
  }, []);
  const [board, setBoard] = useState<ProfitBoard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    fetchGradeProfit(prefs.payout, prefs.ship, set)
      .then((b) => live && setBoard(b))
      .catch((e: unknown) => live && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      live = false;
    };
  }, [prefs, set]);

  const change = (p: { payout?: Payout; ship?: ShipMode }) => {
    const next = { ...prefs, ...p };
    saveProfitPrefs(next);
    setPrefs(next);
  };

  const { singles, combinedOnly } = useMemo(() => splitCombined(sortBySuggestion(board?.cards ?? [])), [board]);
  const byKey = useMemo(() => Object.fromEntries((board?.cards ?? []).map((c) => [c.display_key, c])), [board]);

  return (
    <section className="rounded border border-gray-700 p-3 my-3">
      <div className="flex flex-wrap items-center gap-3 mb-2">
        <h2 className="font-semibold text-white">Profit per graded copy</h2>
        <label className="text-sm">
          Payout{" "}
          <select className="bg-gray-900 border border-gray-700 rounded px-1" value={prefs.payout} onChange={(e) => change({ payout: e.target.value as Payout })}>
            <option value="cash">Cash</option>
            <option value="fancash">FanCash</option>
          </select>
        </label>
        <label className="text-sm">
          Shipping{" "}
          <select className="bg-gray-900 border border-gray-700 rounded px-1" value={prefs.ship} onChange={(e) => change({ ship: e.target.value as ShipMode })}>
            <option value="single">Single</option>
            <option value="combined">Combined order</option>
          </select>
        </label>
        {board && <span className="text-xs text-gray-500">{profitableCount(board.cards)} of {board.cards.length} with profit above $0</span>}
      </div>
      {error && <div className="text-sm text-red-400">{error}</div>}
      {board && (
        <>
          <p className="text-xs text-gray-500 mb-2">{board.note}</p>
          {singles.length ? <Table cards={singles} ownTiers={ownTiers} /> : <p className="text-sm text-gray-500">No cards in scope.</p>}
          {combinedOnly.length > 0 && (
            <>
              <h3 className="font-semibold text-sm mt-3">Buy only in a combined order</h3>
              <Table cards={combinedOnly} ownTiers={ownTiers} />
            </>
          )}
          {board.combined_orders.length > 0 && (
            <>
              <h3 className="font-semibold text-sm mt-3">Combined orders</h3>
              <ul className="text-sm">
                {board.combined_orders.map((o) => (
                  <li key={o.consigner} className="py-1">
                    <span className="font-medium">{o.label}</span>: {o.display_keys.map((k) => byKey[k]?.name ?? k).join(", ")}
                    {o.basket && <> · {o.basket.items} cards, {usd(o.basket.items_cents)} + {usd(o.basket.ship_cents)} shipping = <b>{usd(o.basket.total_cents)}</b></>}
                    {o.ship_rule && <span className="text-xs text-gray-500"> ({o.ship_rule})</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
