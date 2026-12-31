// Profit per graded copy and suggested S/A/B/C tiers, for the watchlist or
// one set (admin). Suggestions only: Phil's own tier is shown beside them
// and never changed. Return on cash and what each grade gains (#305).

import { Fragment, useEffect, useMemo, useState } from "react";
import { fetchGradeProfit, fetchGradeProfitCompare, fetchWatchlist, type GradeProfit, type Payout, type ProfitBoard, type ProfitCard, type Route, type ShipMode } from "../lib/api";
import {
  aCardsText, confidenceText, graderText, loadProfitPrefs, pct, profitableCount, saveProfitPrefs, shipText, sortBySuggestion, splitCombined, tierCellText, usd,
} from "../lib/gradeProfit";
import { defaultSort, isRocSort, loadLimit, rocFilter, ROC_SORT_LABELS, saveLimit, sortRows, ticketSummary, type Limit, type RocSort } from "../lib/returnOnCash";
import { GainTable, HiddenLine, LimitSelect, OverLimitNote, RocCells, RouteSelect, ThinTag } from "./RocBits";

const signCls = (v?: number) => (v == null ? "" : v > 0 ? "text-green-400" : v < 0 ? "text-red-400" : "");

type Sort = "suggestion" | RocSort;
const COLS = 15;

const sRuleText = (p: GradeProfit) => (p.suggested_tier === "S" && p.s_rule ? (p.s_rule === "works_cash" ? "S: works my cash" : "S: big profit") : "");

function Row({ c, own, ticked, onTick }: { c: ProfitCard; own?: string | null; ticked: boolean; onTick: () => void }) {
  const [open, setOpen] = useState(false);
  const p: GradeProfit = c.profit;
  const g = p.best;
  const sr = sRuleText(p);
  return (
    <>
      <tr className="border-t border-gray-800 align-top">
        <td className="py-1.5 pr-1"><input type="checkbox" checked={ticked} onChange={onTick} aria-label={`Tick ${c.name}`} /></td>
        <td className="py-1.5 pr-2">
          <button className="text-left" onClick={() => setOpen(!open)} title="What each grade gains">
            <span className="font-medium text-gray-200">{open ? "▾" : "▸"} {c.name} <span className="text-gray-500">#{c.number}</span></span>
          </button>
          {p.thin_data && <ThinTag g={g ?? p.graders[0]} />}
          <div className="text-[11px] text-gray-500">{c.set_name}</div>
        </td>
        <td className="py-1.5 pr-2 font-semibold" title="Suggested tier (yours in brackets; yours always wins)">
          {tierCellText(p, own)}
          {sr && <div className="text-[10px] font-normal text-sky-300">{sr}</div>}
        </td>
        <td className="py-1.5 pr-2 text-xs max-w-xs">
          {p.reason}
          {p.label && <div className="text-[11px] text-amber-300">{p.label}</div>}
          {p.big_ticket && (
            <div className="text-[11px] text-gray-400">
              One miss costs {usd(p.big_ticket.miss_cost_cents)} · same money buys {aCardsText(p.big_ticket.a_cards)} average A cards
            </div>
          )}
          <OverLimitNote g={g} />
        </td>
        <td className={`py-1.5 pr-2 text-right ${signCls(g?.profit_cents)}`} title={g ? `revenue ${usd(g.revenue_cents)} − total cost ${usd(g.total_cost_cents)}` : undefined}>{usd(g?.profit_cents)}</td>
        <td className="py-1.5 pr-2 text-right">{pct(g?.return)}</td>
        <RocCells g={g} />
        <td className={`py-1.5 pr-2 text-right ${signCls(g?.stress_profit_cents)}`}>{usd(g?.stress_profit_cents)}</td>
        <td className="py-1.5 pr-2 text-right" title={g?.chance_note}>{pct(g?.chance)}</td>
        <td className={`py-1.5 pr-2 text-right ${signCls(g?.miss_result_cents)}`}>{usd(g?.miss_result_cents)}</td>
        <td className="py-1.5 pr-2">{confidenceText(p.confidence)}</td>
        <td className="py-1.5 pr-2" title={p.graders.map((x) => `${x.grader.toUpperCase()}: ${x.dropped ?? x.missing ?? usd(x.profit_cents)}${x.estimate ? " (estimate)" : ""}`).join(" · ")}>{graderText(p)}</td>
        <td className="py-1.5 pr-2 text-right">{usd(g?.pay_up_to_cents)}</td>
        <td className="py-1.5 pr-2 text-xs" title={p.ship.note}>{shipText(p)}</td>
      </tr>
      {open && (
        <tr>
          <td />
          <td colSpan={COLS - 1} className="pb-2">
            {p.graders.map((x) => <GainTable key={x.grader} g={x} />)}
          </td>
        </tr>
      )}
    </>
  );
}

function Th({ label, sortKey, sort, setSort }: { label: string; sortKey?: RocSort; sort: Sort; setSort: (s: Sort) => void }) {
  if (!sortKey) return <th className="pr-2 text-right">{label}</th>;
  return (
    <th className="pr-2 text-right">
      <button className={sort === sortKey ? "text-white underline" : "hover:text-gray-300"} onClick={() => setSort(sortKey)} title={`Sort by ${ROC_SORT_LABELS[sortKey].toLowerCase()}`}>
        {label}{sort === sortKey ? " ↓" : ""}
      </button>
    </th>
  );
}

function Table({ cards, ownTiers, sort, setSort, ticked, toggle }: {
  cards: ProfitCard[]; ownTiers?: Record<string, string | null | undefined>; sort: Sort; setSort: (s: Sort) => void; ticked: Set<string>; toggle: (k: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-500">
            <th className="pr-1" />
            <th className="pr-2">Card</th>
            <th className="pr-2"><button className={sort === "suggestion" ? "text-white underline" : "hover:text-gray-300"} onClick={() => setSort("suggestion")}>Suggested</button></th>
            <th className="pr-2">Reason</th>
            <Th label="Profit" sortKey="profit" sort={sort} setSort={setSort} />
            <Th label="Return" sortKey="return" sort={sort} setSort={setSort} />
            <Th label="Return on cash" sortKey="roc" sort={sort} setSort={setSort} />
            <Th label="Per 30 days" sortKey="roc30" sort={sort} setSort={setSort} />
            <th className="pr-2 text-right">If 10s drop 20%</th>
            <th className="pr-2 text-right">Chance of 10</th>
            <th className="pr-2 text-right">On a miss</th>
            <th className="pr-2">Confidence</th>
            <th className="pr-2">Grader</th>
            <th className="pr-2 text-right">Pay up to, delivered</th>
            <th className="pr-2">Shipping</th>
          </tr>
        </thead>
        <tbody>
          {cards.map((c) => (
            <Fragment key={c.display_key}>
              <Row c={c} own={ownTiers?.[c.display_key]} ticked={ticked.has(c.display_key)} onTick={() => toggle(c.display_key)} />
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The ticked cards' money (R11).
function TickedSummary({ cards, clear }: { cards: ProfitCard[]; clear: () => void }) {
  const s = ticketSummary(cards);
  return (
    <div className="rounded bg-gray-900 border border-gray-700 p-2 my-2 text-sm">
      <b>{cards.length} ticked</b>: card cash now <b>{usd(s.cardCashNowCents)}</b> · fees due later <b>{usd(s.feesLaterCents)}</b> · expected profit{" "}
      <b className={signCls(s.profitCents)}>{usd(s.profitCents)}</b>
      {s.tensToPay != null && <> · {s.tensToPay} {s.tensToPay === 1 ? "10 pays" : "10s pay"} the grading fees</>}
      {s.leftOut.length > 0 && <div className="text-xs text-amber-300">Left out (missing figures): {s.leftOut.join(", ")}</div>}
      <button className="text-xs underline ml-2" onClick={clear}>clear</button>
    </div>
  );
}

export default function GradeProfitPanel({ set }: { set?: string }) {
  const [prefs, setPrefs] = useState(loadProfitPrefs);
  const [limit, setLimitState] = useState<Limit>(loadLimit);
  const [sort, setSort] = useState<Sort>(() => defaultSort(loadLimit()));
  const [includeThin, setIncludeThin] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [ownTiers, setOwnTiers] = useState<Record<string, string | null | undefined>>({});
  const [copied, setCopied] = useState("");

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
    fetchGradeProfit(prefs.payout, prefs.ship, set, prefs.route)
      .then((b) => live && setBoard(b))
      .catch((e: unknown) => live && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      live = false;
    };
  }, [prefs, set]);

  const change = (p: { payout?: Payout; ship?: ShipMode; route?: Route }) => {
    const next = { ...prefs, ...p };
    saveProfitPrefs(next);
    setPrefs(next);
  };
  const setLimit = (l: Limit) => {
    saveLimit(l);
    setLimitState(l);
    setSort(defaultSort(l));
  };
  const toggle = (k: string) => setTicked((t) => {
    const n = new Set(t);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });

  const ordered = useMemo(() => {
    const cards = board?.cards ?? [];
    return sort === "suggestion" ? sortBySuggestion(cards) : sortRows(cards, (c) => c.profit.best, sort);
  }, [board, sort]);
  const { shown, hiddenCount } = useMemo(
    () => (isRocSort(sort) && !showAll ? rocFilter(ordered, (c) => c.profit.best, includeThin) : { shown: ordered, hiddenCount: 0 }),
    [ordered, sort, showAll, includeThin],
  );
  const { singles, combinedOnly } = useMemo(() => splitCombined(shown), [shown]);
  const byKey = useMemo(() => Object.fromEntries((board?.cards ?? []).map((c) => [c.display_key, c])), [board]);
  const tickedCards = useMemo(() => [...ticked].map((k) => byKey[k]).filter(Boolean), [ticked, byKey]);
  const moves = useMemo(() => (board?.cards ?? []).filter((c) => c.profit.s_cash_preview), [board]);

  const copyCompare = () => {
    setCopied("…");
    fetchGradeProfitCompare(20, set)
      .then((r) => navigator.clipboard?.writeText(r.markdown))
      .then(() => setCopied("copied"), (e: unknown) => setCopied(String(e instanceof Error ? e.message : e)));
  };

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
        <RouteSelect value={prefs.route} onChange={(route) => change({ route })} />
        <LimitSelect value={limit} onChange={setLimit} />
        {board && <span className="text-xs text-gray-500">{profitableCount(board.cards)} of {board.cards.length} with profit above $0</span>}
        <button className="text-xs underline text-gray-400" onClick={copyCompare} title="Before and after #305 for the top 20 cards, as a table to paste">
          Copy before/after table{copied && ` (${copied})`}
        </button>
      </div>
      {error && <div className="text-sm text-red-400">{error}</div>}
      {board && (
        <>
          <p className="text-xs text-gray-500 mb-2">{board.note}</p>
          {tickedCards.length > 0 && <TickedSummary cards={tickedCards} clear={() => setTicked(new Set())} />}
          {singles.length ? (
            <Table cards={singles} ownTiers={ownTiers} sort={sort} setSort={setSort} ticked={ticked} toggle={toggle} />
          ) : (
            <p className="text-sm text-gray-500">No cards to show.</p>
          )}
          {isRocSort(sort) && (
            <HiddenLine hidden={hiddenCount} showAll={showAll} setShowAll={setShowAll} includeThin={includeThin} setIncludeThin={setIncludeThin} />
          )}
          {combinedOnly.length > 0 && (
            <>
              <h3 className="font-semibold text-sm mt-3">Buy only in a combined order</h3>
              <Table cards={combinedOnly} ownTiers={ownTiers} sort={sort} setSort={setSort} ticked={ticked} toggle={toggle} />
            </>
          )}
          {moves.length > 0 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-semibold">Cards &quot;S: works my cash&quot; would move ({moves.length}, the rule is off)</summary>
              <ul className="mt-1">
                {moves.map((c) => (
                  <li key={c.display_key}>{c.name} #{c.number}: {c.profit.s_cash_preview?.from || "no tier"} → {c.profit.s_cash_preview?.to}</li>
                ))}
              </ul>
            </details>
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
