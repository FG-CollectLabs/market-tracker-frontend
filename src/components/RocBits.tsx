// Return on cash (#305): the pieces every list shares: the thin-data tag,
// the gain table, the "What limits me" / route selects and the line under a
// list sorted by return on cash.

import type { GraderProfit, Route } from "../lib/api";
import { pct, usd } from "../lib/gradeProfit";
import { fmtRoc, hiddenLine, thinText, type Limit } from "../lib/returnOnCash";

const sel = "bg-gray-900 border border-gray-700 rounded px-1";
const signCls = (v?: number) => (v == null ? "" : v > 0 ? "text-green-400" : v < 0 ? "text-red-400" : "");
const dash = (s: string) => (s === "—" ? "–" : s);

export function ThinTag({ g }: { g?: GraderProfit }) {
  const why = thinText(g);
  if (!why) return null;
  return <span className="ml-1 rounded bg-amber-900/40 px-1 text-[10px] text-amber-300" title={why}>thin data</span>;
}

export function RocCells({ g }: { g?: GraderProfit }) {
  return (
    <>
      <td className="py-1.5 pr-2 text-right" title={g?.avg_cash_cents != null ? `average cash tied up ${usd(g.avg_cash_cents)}` : undefined}>{fmtRoc(g?.return_on_cash)}</td>
      <td className="py-1.5 pr-2 text-right" title={g?.days != null ? `over ${g.days} days` : undefined}>{fmtRoc(g?.return_on_cash_30d)}</td>
    </>
  );
}

const outcomeText: Record<string, string> = { pristine: "Pristine 10", "10": "10", "9": "9", lower: "Lower (sold raw)", expected: "Expected result" };

// What each grade gains over what was paid (R5), for one grader.
export function GainTable({ g }: { g: GraderProfit }) {
  const t = g.gains;
  if (!t) return <div className="text-xs text-gray-500">{g.grader.toUpperCase()}: {g.dropped ?? (g.missing ? `missing ${g.missing}` : "no figures")}</div>;
  return (
    <div className="mb-2">
      <div className="text-xs text-gray-400 mb-1">
        {g.grader.toUpperCase()}{g.service_tier ? ` ${g.service_tier}` : ""}: card cash {usd(g.card_cash_cents)}, fee {usd(g.fee_cents)} billed
        {g.fee_billed === "graded" ? " when graded" : " when sent"} ({g.fee_days ?? "–"} days), {g.days ?? "–"} days in all, average cash tied up {dash(usd(g.avg_cash_cents))}
      </div>
      <table className="text-xs">
        <thead>
          <tr className="text-left text-gray-500">
            <th className="pr-3">Outcome</th>
            <th className="pr-3 text-right">Chance</th>
            <th className="pr-3 text-right">Sells for</th>
            <th className="pr-3 text-right">After fee</th>
            <th className="pr-3 text-right">Gain</th>
            <th className="pr-3 text-right">% of card cash</th>
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r) => (
            <tr key={r.outcome} className={r.outcome === "expected" ? "border-t border-gray-700 font-medium" : ""}>
              <td className="pr-3">{outcomeText[r.outcome] ?? r.outcome}</td>
              <td className="pr-3 text-right">{r.chance == null ? "–" : `${(r.chance * 100).toFixed(1)}%`}</td>
              <td className="pr-3 text-right">{dash(usd(r.sale_cents))}</td>
              <td className="pr-3 text-right">{dash(usd(r.net_cents))}</td>
              <td className={`pr-3 text-right ${signCls(r.gain_cents)}`}>{dash(usd(r.gain_cents))}</td>
              <td className="pr-3 text-right">{dash(pct(r.gain_pct))}</td>
            </tr>
          ))}
          <tr>
            <td className="pr-3 text-gray-400">Money tied up</td>
            <td colSpan={3} />
            <td className="pr-3 text-right text-red-400">{t.capital_cents == null ? "–" : usd(-t.capital_cents)}</td>
            <td />
          </tr>
          <tr className="font-medium">
            <td className="pr-3">Profit</td>
            <td colSpan={3} />
            <td className={`pr-3 text-right ${signCls(t.profit_cents)}`}>{dash(usd(t.profit_cents))}</td>
            <td className="pr-3 text-right">{fmtRoc(g.return_on_cash)} on cash</td>
          </tr>
        </tbody>
      </table>
      {g.over_limit && <OverLimitNote g={g} />}
    </div>
  );
}

export function OverLimitNote({ g }: { g?: GraderProfit }) {
  const o = g?.over_limit;
  if (!o) return null;
  return (
    <div className="text-[11px] text-amber-300">
      {o.note}
      {o.next_tier ? `: profit ${dash(usd(o.profit_cents))}, return on cash ${fmtRoc(o.return_on_cash)}` : ""}
    </div>
  );
}

export function LimitSelect({ value, onChange }: { value: Limit; onChange: (l: Limit) => void }) {
  return (
    <label className="text-sm" title="Sets the default sort of the lists (kept in this browser)">
      What limits me{" "}
      <select className={sel} value={value} onChange={(e) => onChange(e.target.value as Limit)}>
        <option value="cash">Cash</option>
        <option value="slots">Grading slots</option>
      </select>
    </label>
  );
}

export function RouteSelect({ value, onChange }: { value: Route; onChange: (r: Route) => void }) {
  return (
    <label className="text-sm" title="When the grading fee is billed (Settings › Profit per graded copy)">
      Route{" "}
      <select className={sel} value={value} onChange={(e) => onChange(e.target.value as Route)}>
        <option value="direct">Direct</option>
        <option value="fanatics">Via Fanatics</option>
      </select>
    </label>
  );
}

// Under a list sorted by return on cash: how many it hides, a link that
// shows them, and the thin-data switch.
export function HiddenLine({ hidden, showAll, setShowAll, includeThin, setIncludeThin }: {
  hidden: number; showAll: boolean; setShowAll: (v: boolean) => void; includeThin: boolean; setIncludeThin: (v: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-gray-400 my-2">
      {showAll ? (
        <button className="underline" onClick={() => setShowAll(false)}>Hide the cards the return-on-cash sort leaves out</button>
      ) : hidden > 0 ? (
        <span>{hiddenLine(hidden)} · <button className="underline" onClick={() => setShowAll(true)}>show them</button></span>
      ) : (
        <span>Nothing hidden</span>
      )}
      <label><input type="checkbox" checked={includeThin} onChange={(e) => setIncludeThin(e.target.checked)} /> Include thin data</label>
    </div>
  );
}
