import { useEffect, useMemo, useState } from "react";
import { announceOddsRefreshed } from "../lib/useOddsReload";
import { AI_LIMIT_LABEL, AI_LIMIT_TITLE, AI_PAUSED_LABEL, AI_PAUSED_TITLE, aiPauseChanged, isLimitError, isPausedError, useAIPause } from "../lib/aiPause";
import { bulkAICheck, bulkAICount, bulkCheckGradeOdds, bulkRefreshOdds, chainAICheck, fetchPriceFreshness, pricesNote, refreshPrices, type AIState, type ChainFilter, type TargetHit } from "../lib/api";

// Bulk actions on the listings a board's filters are showing: pre-grade every
// unchecked raw copy, run the full AI check on all of them, refresh all, and
// a progress bar while sends and AI checks are still in the queue.

type Kind = "pregrade" | "ai";
interface Run { kind: Kind; keys: string[]; at: number }
const RUN_KEY = "watchlist.bulkRuns";
const loadRuns = (): Run[] => {
  try {
    const v = JSON.parse(localStorage.getItem(RUN_KEY) ?? "[]") as Run[];
    return v.filter((r) => Date.now() - r.at < 6 * 3600e3); // a run older than 6h is over
  } catch {
    return [];
  }
};
const saveRuns = (r: Run[]) => {
  try { localStorage.setItem(RUN_KEY, JSON.stringify(r)); } catch { /* private window */ }
};

const keyOf = (h: TargetHit) => `${h.source}|${h.listing_id}`;
const aiOf = (h: TargetHit) => (h.grade_key === "raw" ? h.grade_odds?.ai : h.ai);
const AI_DONE: AIState[] = ["clean", "issues", "removed", "failed", "partial", "skipped"];
const AI_BUSY: AIState[] = ["waiting_pregrade", "sending", "queued", "checking"];
const oddsBusy = (h: TargetHit) => h.grade_odds != null && (h.grade_odds.status === "pending" || h.grade_odds.status === "measuring");
const hasPhotos = (h: TargetHit) => h.image_count == null || h.image_count >= 2;

export default function FilterActions({ hits, onReload, label }: { hits: TargetHit[]; onReload: () => void; label: string }) {
  const [runs, setRuns] = useState<Run[]>(loadRuns);
  const [busy, setBusy] = useState<"" | Kind | "refresh" | "chain">("");
  const pause = useAIPause();
  const [chainFilter, setChainFilter] = useState<ChainFilter>("ten_possible");
  // how fresh the shown cards' prices are (the ones you'd bid on)
  const [fresh, setFresh] = useState<{ count: number; stale: number; refreshing: number } | null>(null);
  const [freshTick, setFreshTick] = useState(0);
  const listingsKey = useMemo(() => hits.slice(0, 500).map(keyOf).join(","), [hits]);
  useEffect(() => {
    const ls = hits.slice(0, 500).map((h) => ({ source: h.source, listing_id: h.listing_id }));
    if (!ls.length) { setFresh(null); return; }
    const t = window.setTimeout(() => { fetchPriceFreshness(ls).then(setFresh).catch(() => setFresh(null)); }, 600);
    return () => window.clearTimeout(t);
  }, [listingsKey, freshTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const refreshAll = async () => {
    setBusy("refresh"); setMsg(null);
    try {
      const r = await refreshPrices(hits.slice(0, 500).map((h) => ({ source: h.source, listing_id: h.listing_id })));
      setMsg({ ok: !r.error, text: r.queued ? `Refreshing prices for ${r.queued} card${r.queued === 1 ? "" : "s"} (Fanatics, eBay Buy Nows, eBay solds): a few minutes.` : "Every card here was refreshed in the last 6 hours." });
      setFreshTick((t) => t + 1);
    } catch (e) {
      setMsg({ ok: false, text: `Price refresh failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally { setBusy(""); }
  };
  const [minP, setMinP] = useState(25);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const byKey = useMemo(() => new Map(hits.map((h) => [keyOf(h), h])), [hits]);
  const toPregrade = useMemo(() => hits.filter((h) => h.source === "ebay" && h.grade_key === "raw" && hasPhotos(h)
    && (!h.grade_odds || (h.grade_odds.status === "failed" && h.grade_odds.copy_id == null))), [hits]);
  const toAI = useMemo(() => hits.filter((h) => {
    const s = aiOf(h)?.state;
    // paused ones are already requested; ready = pre-graded by Pre-grade → AI, waiting for this click
    if (s && s !== "not_checked" && s !== "failed" && s !== "ready" && s !== "limited") return false;
    return h.grade_key === "raw" ? h.source === "ebay" && hasPhotos(h) : h.source === "ebay" || h.source === "fanatics";
  }), [hits]);
  const toRefresh = useMemo(() => [...new Set(hits.map((h) => h.grade_odds?.copy_id != null ? h.grade_odds.id : 0).filter(Boolean))], [hits]);

  // progress: every key in a run, plus anything shown that's still in flight
  const prog = useMemo(() => {
    const keys = new Map<string, Kind>();
    for (const r of runs) for (const k of r.keys) keys.set(k, r.kind);
    for (const h of hits) {
      if (AI_BUSY.includes(aiOf(h)?.state as AIState)) keys.set(keyOf(h), "ai");
      else if (oddsBusy(h) && !keys.has(keyOf(h))) keys.set(keyOf(h), "pregrade");
    }
    let done = 0, sending = 0, queued = 0, checking = 0, gone = 0, ahead = 0, paused = 0, ready = 0, limited = 0;
    for (const [k, kind] of keys) {
      const h = byKey.get(k);
      if (!h) { gone++; done++; continue; } // ended or filtered out
      if (kind === "pregrade") {
        if (!h.grade_odds) sending++;
        else if (oddsBusy(h)) checking++;
        else done++;
        continue;
      }
      const a = aiOf(h);
      const s = a?.state;
      if (s && AI_DONE.includes(s)) done++;
      else if (s === "checking") checking++;
      else if (s === "waiting_pregrade") { if (oddsBusy(h) || !h.grade_odds) sending++; else queued++; }
      else if (s === "paused") paused++; // waits for the pre-grader's AI to be resumed
      else if (s === "ready") ready++; // pre-graded and passed: AI check all sends it
      else if (s === "limited") limited++; // the daily AI limit stopped it: not retried
      else if (s === "queued") { queued++; ahead = Math.max(ahead, a?.ahead ?? 0); }
      else sending++;
    }
    return { total: keys.size, done, sending, queued, checking, gone, ahead, paused, ready, limited };
  }, [runs, hits, byKey]);
  const active = prog.total > 0 && prog.done + prog.paused + prog.ready + prog.limited < prog.total;

  // follow the queue while something's in it; forget runs once they finish
  useEffect(() => {
    if (!active) return; // a finished run stays up until dismissed
    const t = window.setInterval(onReload, 20000);
    return () => window.clearInterval(t);
  }, [active, onReload]);

  const addRun = (kind: Kind, keys: string[]) => {
    const n = [...runs, { kind, keys, at: Date.now() }];
    setRuns(n); saveRuns(n);
  };

  const pregrade = async () => {
    if (!window.confirm(`Pre-grade ${toPregrade.length} raw copies shown in ${label}? Sent to the grading predictor in the background (300 a click).`)) return;
    setBusy("pregrade"); setMsg(null);
    try {
      const r = await bulkCheckGradeOdds(toPregrade.map((h) => h.listing_id));
      addRun("pregrade", toPregrade.slice(0, r.queued + r.already_checked).map(keyOf));
      const parts = [`${r.queued} sent`];
      if (r.already_checked) parts.push(`${r.already_checked} already checked`);
      if (r.no_photos) parts.push(`${r.no_photos} without front + back photos`);
      if (r.over_limit) parts.push(`${r.over_limit} over the ${r.limit} limit: click again later`);
      setMsg({ ok: true, text: `Pre-grade: ${parts.join(" · ")}${pricesNote(r.prices)}.` });
      setFreshTick((t) => t + 1);
      onReload();
    } catch (e) {
      setMsg({ ok: false, text: `Pre-grade failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally { setBusy(""); }
  };

  // count first (N copies, up to N×7 AI jobs, X left today), then send;
  // the server caps a click at what today's AI budget covers and stops at the
  // first "AI limit reached"
  const ai = async () => {
    const items = toAI.map((h) => ({ source: h.source, listing_id: h.listing_id }));
    setBusy("ai"); setMsg(null);
    try {
      const c = await bulkAICount(items);
      if (c.would_send === 0) {
        if (c.budget?.limit_reached) aiPauseChanged();
        setMsg({ ok: false, text: c.budget?.limit_reached ? `${AI_LIMIT_LABEL}: nothing was sent.` : "AI check: nothing to send (already checked or queued)." });
        return;
      }
      const left = c.left_today != null ? `, ${c.left_today} left today` : "";
      const capped = c.eligible > c.would_send ? `\n\nOnly the first ${c.would_send} of ${c.eligible} go this click (${c.budget ? "today's AI limit" : `${c.max_per_click} a click`}).` : "";
      if (!window.confirm(`${c.would_send} cop${c.would_send === 1 ? "y" : "ies"} shown in ${label}: up to ${c.jobs_max} AI jobs (≤${c.jobs_per_copy} each${left}).${capped}\n\nSend ${c.would_send}?`)) return;
      const r = await bulkAICheck(items);
      addRun("ai", r.results.filter((x) => !x.error).map((x) => `${x.source}|${x.listing_id}`));
      const parts = [`${r.sent} queued`];
      if (r.skipped) parts.push(`${r.skipped} already checked or queued`);
      if (r.ai_limit_reached) parts.push(`${AI_LIMIT_LABEL}: ${r.not_sent ?? 0} not sent`);
      else if (r.not_sent) parts.push(`${r.not_sent} not sent`);
      if (r.over_limit) parts.push(`${r.over_limit} over the ${r.limit} this click${r.budget ? " (today's AI limit)" : ""}`);
      const errs = r.results.filter((x) => x.error && !/not sent|ai limit/i.test(x.error));
      if (errs.length) parts.push(`${errs.length} couldn't be sent (${[...new Set(errs.map((x) => x.error))].slice(0, 2).join("; ")})`);
      if (r.ai_limit_reached || r.budget?.limit_reached) aiPauseChanged();
      setMsg({ ok: errs.length === 0 && !r.ai_limit_reached, text: `AI check: ${parts.join(" · ")}${pricesNote(r.prices)}.` });
      setFreshTick((t) => t + 1);
      onReload();
    } catch (e) {
      if (isPausedError(e) || isLimitError(e)) aiPauseChanged();
      setMsg({ ok: false, text: isPausedError(e) ? `${AI_PAUSED_LABEL}: nothing was queued.` : isLimitError(e) ? `${AI_LIMIT_LABEL}: nothing was sent.` : `AI check failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally { setBusy(""); }
  };

  // pre-grade first, then the AI check on the ones that pass, as each lands
  const toChain = useMemo(() => hits.filter((h) => {
    const s = aiOf(h)?.state;
    if (s && s !== "not_checked" && s !== "failed" && s !== "skipped" && s !== "limited") return false;
    return h.grade_key === "raw" ? h.source === "ebay" && hasPhotos(h) : h.source === "ebay" || h.source === "fanatics";
  }), [hits]);
  const chain = async () => {
    const what = chainFilter === "all" ? "every one" : chainFilter === "ten_possible" ? "the ones whose centering still allows a 10" : `the ones with PSA 10 odds of ${minP}%+`;
    if (!window.confirm(`Pre-grade ${toChain.length} cop${toChain.length === 1 ? "y" : "ies"} shown in ${label} (centering, corners, edges), then mark ${what} "ready for AI check" as each result lands? Slabs (no pre-grade) are AI-queued now, within today's AI limit. The ready ones go to the AI only when you click AI check all.`)) return;
    setBusy("chain"); setMsg(null);
    try {
      const r = await chainAICheck(toChain.map((h) => ({ source: h.source, listing_id: h.listing_id })), chainFilter, chainFilter === "min_p" ? minP / 100 : undefined);
      addRun("ai", r.results.filter((x) => x.step === "waiting_pregrade" || x.step === "rushed").map((x) => `${x.source}|${x.listing_id}`));
      const parts = [`${r.waiting_pregrade} pre-grading, then ready for AI check all`];
      if (r.rushed) parts.push(`${r.rushed} slabs AI-queued now`);
      if (r.skipped) parts.push(`${r.skipped} skipped (already checked, or over the cap)`);
      if (r.failed) parts.push(`${r.failed} couldn't be sent`);
      if (r.over_limit) parts.push(`${r.over_limit} over the ${r.item_limit} a click`);
      setMsg({ ok: r.failed === 0, text: `Pre-grade → AI: ${parts.join(" · ")}${pricesNote(r.prices)}.` });
      setFreshTick((t) => t + 1);
      onReload();
    } catch (e) {
      if (isPausedError(e) || isLimitError(e)) aiPauseChanged();
      setMsg({ ok: false, text: isPausedError(e) ? `${AI_PAUSED_LABEL}: nothing was started (pre-grade all still works).` : isLimitError(e) ? `${AI_LIMIT_LABEL}: nothing was started (pre-grade all still works).` : `Pre-grade → AI failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally { setBusy(""); }
  };

  const refresh = async () => {
    setBusy("refresh"); setMsg(null);
    try {
      const r = await bulkRefreshOdds(toRefresh);
      setMsg({ ok: r.failed === 0, text: `Refreshed ${r.refreshed} copies' odds and ${r.ai_statuses} AI statuses${r.failed ? ` · ${r.failed} failed` : ""}${r.over_limit ? ` · ${r.over_limit} over the ${r.limit} limit` : ""}.` });
      announceOddsRefreshed();
      onReload();
    } catch (e) {
      setMsg({ ok: false, text: `Refresh failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally { setBusy(""); }
  };

  const btn = "px-2 py-1 rounded border text-xs disabled:opacity-40 disabled:cursor-default";
  const aiOff = !!pause?.all;
  const aiSpent = !aiOff && !!pause?.budget?.limit_reached;
  const aiLeft = pause?.budget && !aiSpent ? ` · ${pause.budget.left} AI jobs left today` : "";
  const pct = prog.total ? Math.round((100 * prog.done) / prog.total) : 0;
  return (
    <div className="space-y-1.5 print:hidden">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
        <span>Shown listings:</span>
        <button disabled={busy !== "" || toPregrade.length === 0} onClick={pregrade} className={`${btn} border-indigo-800 text-indigo-200 hover:bg-indigo-950/60`}
          title="Send every raw eBay copy shown that hasn't been pre-graded (front and back photos) to the grading predictor">
          {busy === "pregrade" ? "Sending…" : `Pre-grade all (${toPregrade.length})`}
        </button>
        <button disabled={busy !== "" || toAI.length === 0 || aiOff || aiSpent} onClick={ai} className={`${btn} border-violet-800 text-violet-200 hover:bg-violet-950/60`}
          title={aiOff ? AI_PAUSED_TITLE : aiSpent ? AI_LIMIT_TITLE : `The pre-grader's full AI check (label, outline, corners & edges) on every copy shown that hasn't had one: raw copies are pre-graded first if needed. Shows the count and AI jobs first; capped by today's AI limit${aiLeft}.`}>
          {aiOff ? `AI check all: ${AI_PAUSED_LABEL}` : aiSpent ? `AI check all: ${AI_LIMIT_LABEL}` : busy === "ai" ? "Queuing…" : `AI check all (${toAI.length})`}
        </button>
        <span className="inline-flex items-center gap-1">
          <button disabled={busy !== "" || toChain.length === 0 || aiOff || aiSpent} onClick={chain} className={`${btn} border-fuchsia-800 text-fuchsia-200 hover:bg-fuchsia-950/60`}
            title={aiOff ? `${AI_PAUSED_TITLE} Pre-grade all still works.` : aiSpent ? `${AI_LIMIT_TITLE} Pre-grade all still works.` : "The programmatic pre-grade first (centering, corners, edges); the copies that pass are marked ready for AI check, and AI check all sends them (counted first). Slabs go to the AI now, within today's limit. Runs on the server: you can close the page."}>
            {aiOff ? `Pre-grade → AI: ${AI_PAUSED_LABEL}` : aiSpent ? `Pre-grade → AI: ${AI_LIMIT_LABEL}` : busy === "chain" ? "Starting…" : `Pre-grade → AI (${toChain.length})`}
          </button>
          <select value={chainFilter} onChange={(e) => setChainFilter(e.target.value as ChainFilter)} title="Which pre-graded copies go on to the AI check"
            className="rounded border border-gray-700 bg-gray-950 px-1 py-0.5 text-[11px] text-gray-200">
            <option value="ten_possible">if centering allows a 10</option>
            <option value="min_p">if PSA 10 odds ≥</option>
            <option value="all">all of them</option>
          </select>
          {chainFilter === "min_p" && <input value={minP} onChange={(e) => setMinP(Math.max(1, Math.min(99, Number(e.target.value) || 0)))}
            className="w-10 rounded border border-gray-700 bg-gray-950 px-1 py-0.5 text-[11px] text-gray-200 tabular-nums" />}
          {chainFilter === "min_p" && <span>%</span>}
        </span>
        <button disabled={busy !== "" || toRefresh.length === 0} onClick={refresh} className={`${btn} border-gray-700 text-gray-200 hover:bg-gray-800`}
          title="Re-read every shown copy's odds and AI status from the pre-grader now">
          {busy === "refresh" ? "Refreshing…" : `Refresh all (${toRefresh.length})`}
        </button>
        {msg && <span className={msg.ok ? "text-green-300" : "text-amber-300"}>{msg.text}</span>}
      </div>
      {fresh && fresh.count > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-400">
          <span title="Fanatics sold history and live listings, eBay Buy Nows and sold comps, per card">Prices:</span>
          {fresh.stale > 0
            ? <span className="text-amber-300">{fresh.stale} of {fresh.count} cards not refreshed in 24h</span>
            : <span className="text-emerald-300">all {fresh.count} cards refreshed in the last 24h</span>}
          {fresh.refreshing > 0 && <span className="text-sky-300">· {fresh.refreshing} refreshing now</span>}
          <button disabled={busy !== ""} onClick={refreshAll} className="rounded border border-gray-700 px-1.5 py-0.5 text-gray-200 hover:bg-gray-800 disabled:opacity-40"
            title="Fanatics (sales, auctions, Buy Nows), eBay Buy Nows and eBay sold comps for every card shown, now. Cards refreshed in the last 6 hours are skipped.">
            Refresh prices</button>
        </div>
      )}
      {prog.total > 0 && (active || runs.length > 0) && (
        <div className="max-w-xl space-y-0.5">
          <div className="h-2 rounded bg-gray-800 overflow-hidden flex">
            <div className="bg-emerald-500" style={{ width: `${pct}%` }} />
            <div className="bg-sky-500/70" style={{ width: `${(100 * prog.checking) / prog.total}%` }} />
            <div className="bg-amber-500/50" style={{ width: `${(100 * prog.queued) / prog.total}%` }} />
          </div>
          <div className="text-[11px] text-gray-400 tabular-nums">
            {prog.done} of {prog.total} done ({pct}%)
            {prog.checking > 0 && <span className="text-sky-300"> · {prog.checking} checking</span>}
            {prog.queued > 0 && <span className="text-amber-300"> · {prog.queued} queued{prog.ahead ? ` (${prog.ahead} ahead in the rush queue)` : ""}</span>}
            {prog.sending > 0 && <span> · {prog.sending} sending</span>}
            {prog.paused > 0 && <span className="text-amber-300/80" title={AI_PAUSED_TITLE}> · {prog.paused} waiting: {AI_PAUSED_LABEL}</span>}
            {prog.ready > 0 && <span className="text-violet-300" title="Pre-graded and passed the filter: AI check all sends them"> · {prog.ready} ready for AI check</span>}
            {prog.limited > 0 && <span className="text-amber-300/80" title={AI_LIMIT_TITLE}> · {prog.limited} stopped: {AI_LIMIT_LABEL}</span>}
            {prog.gone > 0 && <span className="text-gray-500"> · {prog.gone} no longer shown</span>}
            {active ? <span className="text-gray-500"> · updates every 20s</span>
              : <button onClick={() => { setRuns([]); saveRuns([]); }} className="ml-2 text-gray-500 hover:text-gray-300">dismiss</button>}
          </div>
        </div>
      )}
    </div>
  );
}
