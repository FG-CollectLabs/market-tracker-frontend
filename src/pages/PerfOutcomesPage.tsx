import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { fetchAcqOutcomes, type AcqOutcomes, type OutcomeCopy, type OutcomeStage } from "../lib/api";
import BidAccuracy from "../components/BidAccuracy";
import { Tile } from "../components/BidsResults";
import { Spinner } from "../components/Spinner";

// Won copies after the win: how many arrived truly gradable, what the graded
// ones came back as, and how that compares with the odds and gem rate the
// board showed when we bid. Received / gradable / grades come from the admin
// app (in-hand checks and grading results posted back to the tracker).

const pc = (v?: number | null) => (v == null ? "–" : `${Math.round(v * 100)}%`);
const usd = (c?: number | null) => (c == null ? "–" : `$${(c / 100).toFixed(c < 10000 ? 2 : 0)}`);
const th = "py-1.5 px-2 font-medium", thr = `${th} text-right`, td = "py-1 px-2", tdr = `${td} text-right tabular-nums`;
const vs = (actual?: number, exp?: number) =>
  actual == null || exp == null ? "" : actual >= exp - 0.03 ? "text-emerald-300" : actual < exp - 0.1 ? "text-rose-300" : "text-amber-300";

const STAGES: [OutcomeStage | "all", string][] = [
  ["all", "All"], ["awaiting", "Not received yet"], ["gradable", "Gradable (not sent)"], ["not_gradable", "Not gradable"],
  ["submitted", "At the grader"], ["graded", "Graded"],
];

export default function PerfOutcomesPage() {
  const [d, setD] = useState<AcqOutcomes | null>(null);
  const [err, setErr] = useState("");
  const [months, setMonths] = useState(24);
  const [stage, setStage] = useState<OutcomeStage | "all">("all");
  useEffect(() => { setD(null); setErr(""); fetchAcqOutcomes(months).then(setD).catch((e) => setErr(String(e))); }, [months]);
  const copies = useMemo(() => (d?.copies ?? []).filter((c) => stage === "all" || c.stage === stage), [d, stage]);
  const s = d?.summary;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <h1 className="text-xl font-semibold text-white">Gradability &amp; grades</h1>
          <p className="text-sm text-gray-400 max-w-4xl">
            Every raw copy we won, after the win: did it arrive truly gradable, and what did it grade against the PSA 10 odds and the
            card&apos;s gem rate the board showed when we bid. Arrival checks, scans and grades come from the admin app; bids from{" "}
            <Link to="/performance/bidding" className="text-indigo-300 hover:text-indigo-200">Bidding</Link>.
          </p>
        </div>
        <span className="ml-auto flex gap-1 text-xs">{[6, 12, 24].map((m) => (
          <button key={m} onClick={() => setMonths(m)} className={`rounded px-2 py-0.5 ${months === m ? "bg-gray-700 text-white" : "text-gray-400 hover:text-gray-200"}`}>{m} mo</button>
        ))}</span>
      </div>
      {err && <div className="text-xs text-rose-400 break-all">{err}</div>}
      {!d && !err && <div className="text-xs text-gray-500 flex items-center gap-2"><Spinner /> Loading…</div>}
      {d && s && (
        <>
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
            <Tile label="Won" value={String(s.won)} sub={`${s.received} received · ${s.awaiting} not yet`} />
            <Tile label="Truly gradable" value={pc(s.gradable_rate)} sub={`${s.gradable} of ${s.received} received · ${s.not_gradable} not`} />
            <Tile label="At the grader" value={String(s.submitted)} sub={`${s.graded} graded${s.median_days_to_grade != null ? ` · median ${s.median_days_to_grade} days won → graded` : ""}`} />
            <Tile label="PSA 10 rate" value={pc(s.psa_ten_rate)} sub={`${s.psa_tens} of ${s.psa_graded} PSA graded`}
              tone={s.psa_ten_rate != null && s.expected_p10 != null ? (s.psa_ten_rate >= s.expected_p10 - 0.03 ? "good" : "bad") : undefined} />
            <Tile label="Expected at bid" value={pc(s.expected_p10)} sub={`pre-grader odds · gem rate ${pc(s.expected_gem_rate)}`} />
            <Tile label="Brier (lower is better)" value={s.brier_p10 != null ? s.brier_p10.toFixed(3) : "–"} sub={`our odds · gem rate ${s.brier_gem_rate != null ? s.brier_gem_rate.toFixed(3) : "–"}`}
              tone={s.brier_p10 != null && s.brier_gem_rate != null ? (s.brier_p10 <= s.brier_gem_rate ? "good" : "bad") : undefined} />
          </div>
          {s.won > 0 && s.received === 0 && (
            <div className="rounded border border-amber-800 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
              None of the {s.won} won copies has an arrival check yet. They come from the admin app (in-hand check and scan per copy); until it
              posts them, gradability and grades stay empty.
            </div>
          )}

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-gray-800 bg-gray-900 p-4 space-y-2 overflow-x-auto">
              <div className="text-sm font-medium text-gray-200">By price band</div>
              <table className="w-full text-xs">
                <thead className="text-gray-500 text-left"><tr>
                  <th className={th}>Raw market</th><th className={thr}>Won</th><th className={thr}>Received</th><th className={thr}>Gradable</th>
                  <th className={thr}>PSA graded</th><th className={thr} title="PSA 10s ÷ PSA graded, against the odds shown at bid">10 rate (odds)</th>
                  <th className={thr} title="the card's PSA gem rate shown at bid">Gem rate</th>
                </tr></thead>
                <tbody>{d.by_band.map((b) => (
                  <tr key={b.band} className="border-t border-gray-800">
                    <td className={`${td} text-gray-300`}>{b.band || "—"}</td>
                    <td className={tdr}>{b.won}</td><td className={tdr}>{b.received}</td>
                    <td className={tdr}>{pc(b.gradable_rate)}</td><td className={tdr}>{b.psa_graded}</td>
                    <td className={`${tdr} ${vs(b.ten_rate, b.expected_p10)}`}>{pc(b.ten_rate)} <span className="text-gray-500">({pc(b.expected_p10)})</span></td>
                    <td className={tdr}>{pc(b.expected_gem_rate)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-900 p-4 space-y-2 overflow-x-auto">
              <div className="text-sm font-medium text-gray-200">Odds at bid vs what came back <span className="text-xs text-gray-500 font-normal">PSA only</span></div>
              {d.calibration.length === 0 ? <div className="text-xs text-gray-500">No PSA grades back yet.</div> : (
                <table className="w-full text-xs">
                  <thead className="text-gray-500 text-left"><tr>
                    <th className={th}>PSA 10 odds at bid</th><th className={thr}>Graded</th><th className={thr}>10s</th>
                    <th className={thr}>Actual</th><th className={thr}>Odds said</th><th className={thr}>Gem rate said</th>
                  </tr></thead>
                  <tbody>{d.calibration.map((c) => (
                    <tr key={c.bucket} className="border-t border-gray-800">
                      <td className={`${td} text-gray-300`}>{c.bucket}</td><td className={tdr}>{c.n}</td><td className={tdr}>{c.tens}</td>
                      <td className={`${tdr} ${vs(c.actual, c.mean_p10)}`}>{pc(c.actual)}</td><td className={tdr}>{pc(c.mean_p10)}</td><td className={tdr}>{pc(c.mean_gem_rate)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
              {d.grades.length > 0 && (
                <div className="text-xs text-gray-400 pt-1">Grades back: {d.grades.map((g) => `${g.grader} ${g.grade} ×${g.n}`).join(" · ")}</div>
              )}
            </div>
          </section>

          <section className="rounded-lg border border-gray-800 bg-gray-900 p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-1 text-xs">
              <span className="text-sm font-medium text-gray-200 mr-2">Copies</span>
              {STAGES.map(([k, l]) => {
                const n = k === "all" ? d.copies.length : d.copies.filter((c) => c.stage === k).length;
                return (
                  <button key={k} onClick={() => setStage(k)}
                    className={`rounded border px-2 py-0.5 ${stage === k ? "border-indigo-500 bg-indigo-950/50 text-indigo-100" : "border-gray-700 text-gray-400 hover:text-gray-200"}`}>
                    {l} <span className="text-gray-500">{n}</span>
                  </button>
                );
              })}
            </div>
            <CopyTable copies={copies} />
          </section>

          <div className="text-[11px] text-gray-500 max-w-4xl">{d.method}</div>
        </>
      )}
      <BidAccuracy />
    </div>
  );
}

function CopyTable({ copies }: { copies: OutcomeCopy[] }) {
  if (copies.length === 0) return <div className="text-xs text-gray-500">None.</div>;
  return (
    <div className="overflow-x-auto max-h-[32rem] overflow-y-auto">
      <table className="w-full text-xs">
        <thead className="text-gray-500 text-left sticky top-0 bg-gray-900"><tr>
          <th className={th}>Won</th><th className={th}>Card</th><th className={thr}>Paid</th><th className={thr}>Raw market</th>
          <th className={thr}>PSA 10 odds at bid</th><th className={thr}>Gem rate</th><th className={th}>Arrived</th><th className={thr}>Odds after scan</th><th className={th}>Grade</th>
        </tr></thead>
        <tbody>{copies.slice(0, 500).map((c) => (
          <tr key={c.listing_id} className="border-t border-gray-800">
            <td className={`${td} text-gray-500 whitespace-nowrap`}>{c.won_at?.slice(0, 10) ?? "–"}</td>
            <td className={`${td} max-w-[20rem]`}>
              {c.url ? <a href={c.url} target="_blank" rel="noreferrer" className="block truncate text-indigo-300/80 hover:text-indigo-200">{c.card_name ? `${c.card_name} · ${c.set_code ?? ""}` : c.title}</a>
                : <span className="block truncate text-gray-300">{c.card_name ?? c.title}</span>}
              {c.seller && <span className="text-[10px] text-gray-500">{c.seller}</span>}
            </td>
            <td className={tdr}>{usd(c.paid_cents)}</td>
            <td className={tdr}>{usd(c.raw_market_cents)}</td>
            <td className={tdr} title={c.ev_source ? `basis: ${c.ev_source.replace(/_/g, " ")}` : undefined}>{pc(c.p10_at_bid)}</td>
            <td className={tdr}>{pc(c.gem_rate_at_bid)}</td>
            <td className={`${td} ${c.in_hand === "not_gradable" ? "text-rose-300" : c.in_hand ? "text-emerald-300" : "text-gray-500"}`}
              title={c.defects?.map((x) => `${x.type}${x.visible_in_listing ? ` (visible in listing: ${x.visible_in_listing})` : ""}`).join(", ")}>
              {c.in_hand ? c.in_hand.replace("_", " ") : "not yet"}{c.defects?.length ? ` · ${c.defects.map((x) => x.type.replace("_", " ")).join(", ")}` : ""}
            </td>
            <td className={tdr}>{pc(c.in_hand_p10)}</td>
            <td className={`${td} ${c.ten ? "text-emerald-300 font-medium" : "text-gray-300"}`}>
              {c.grade ? `${c.grader ?? ""} ${c.grade}` : c.stage === "submitted" ? "at the grader" : "–"}
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
