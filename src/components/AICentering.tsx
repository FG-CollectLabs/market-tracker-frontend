import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AICenteringError, aiSheetURL, bulkApproveAI, controlAICenteringJob, fetchAICenteringJob, fetchAICenteringJobs, fetchAICenteringReview,
  fetchAICenteringStatus, outlinePhotoURL, prepareAICentering, restoreAIRevision, reviewAIRevision, startAICentering,
  type AICenteringFilter, type AICenteringJob, type AICenteringOptions, type AICenteringPrep, type AICenteringReviewItem,
  type AICenteringStatus, type AICPhotoCheck, type OutlineScopeKey,
} from "../lib/api";
import {
  estimateText, firstNofM, fmtTokens, pausedReasonText, startBlock, photoCheckLine, PROGRESS_STATES, progressCounts, reasonText, STATE_LABEL, subscriptionText,
  summaryLines, toggleInclude, tokenEstimateText, usedLeftText,
} from "../lib/aiCentering";
import { GRADING_URL } from "../lib/gradingApp";
import { announceOddsRefreshed } from "../lib/useOddsReload";

// AI centering (collectibles-hq#46): a person starts an on-demand job on the
// pre-grader that corrects the outlines of the board's filtered view. Start
// shows the count and cost first (prepare: nothing queued), then the job
// starts from that confirmation; progress polls the job, and the review goes
// through what the AI changed (approve, reject, edit). No AI runs from here
// without a click on Start.

const DEFAULTS: AICenteringOptions = { skip_confirmed: true, skip_past_max_bid: false, limit: null, result_mode: "propose", precision: "first_pass" };
const SKIPPED: Record<string, string> = {
  no_copy: "not on the pre-grader", confirmed: "already confirmed by a person", past_max_bid: "past max bid", no_outline: "no outline",
  in_live_job: "already in a running job", over_limit: "over the limit",
  photo_without_both_sides: "without both a front and a back photo", photo_poor: "with poor photos",
};

function errText(e: unknown): string {
  if (e instanceof AICenteringError) {
    switch (e.code) {
      case "sign_in_required": return "Sign in with Google to start or review AI centering.";
      case "paused": return "AI centering is paused on the pre-grader (Settings › AI jobs).";
      case "ai_limit": return "Today's AI centering budget is used up.";
      case "token_expired": case "token_used": case "token_mismatch": return "The count is out of date: it was counted again, check it and start.";
      case "apply_disabled": return "Apply is off until the benchmark is approved.";
      case "photo_skipped": return "A copy in this job was skipped for its photos: include it in the box, then start.";
      case "day_budget_used": return e.message || "Today's AI centering token budget is used up: it starts again at midnight UTC.";
      case "subscription_limit": return e.message || "The AI subscription is at its limit: try again later.";
      case "trial_not_needed": return "There are token figures already: set a token budget instead of a trial.";
    }
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

// ---- the board's button ----

export function AICenteringButton({ listings, label }: { listings: OutlineScopeKey[]; label: string }) {
  const [status, setStatus] = useState<AICenteringStatus | null | "absent">(null);
  const [open, setOpen] = useState<"dialog" | { job: number } | { review: AICenteringFilter; job?: number } | null>(null);
  const [running, setRunning] = useState<AICenteringJob | null>(null);
  useEffect(() => {
    let live = true;
    fetchAICenteringStatus().then((s) => live && setStatus(s), (e) => live && setStatus(e instanceof AICenteringError && e.status === 404 ? "absent" : null));
    fetchAICenteringJobs("running").then((r) => live && setRunning(r.jobs[0] ?? null), () => {});
    return () => { live = false; };
  }, [open]);
  if (status === "absent") return null; // the tracker or pre-grader isn't deployed with it yet
  const paused = status?.purpose_mode === "paused";
  const n = listings.length;
  const why = paused ? "AI centering is paused on the pre-grader (Settings › AI jobs): it runs only when set to run."
    : n === 0 ? "No pre-graded cards in this view." : "";
  return (
    <span className="inline-flex items-center gap-1.5">
      <button disabled={!!why} onClick={() => setOpen("dialog")} title={why || "Correct this view's outlines (as filtered) with the AI: shows the count and cost before anything starts"}
        className="px-2 py-1 rounded border border-violet-800 text-violet-200 hover:bg-violet-950/50 disabled:opacity-40 disabled:hover:bg-transparent">
        AI centering ({n})
      </button>
      {running && <button onClick={() => setOpen({ job: running.id })} className="text-violet-300 underline decoration-dotted">job running</button>}
      <button onClick={() => setOpen({ review: "unreviewed" })} className="text-violet-300/80 underline decoration-dotted" title="Review what the AI changed">review</button>
      {status && status.automatic_paused && !paused && (
        <span className="text-[11px] text-amber-300/80" title="The pre-grader's automatic AI checks are paused; an AI centering job a person starts still runs">Automatic AI is paused · this job still runs</span>
      )}
      {open && (
        <div className="fixed inset-0 z-40 overflow-auto bg-gray-950/95 p-4 text-sm">
          {open === "dialog" && <AICenteringDialog listings={listings} summary={label} onClose={() => setOpen(null)} onStarted={(j) => setOpen({ job: j.id })} />}
          {typeof open === "object" && "job" in open && !("review" in open) && (
            <AICenteringProgress jobId={open.job} onClose={() => setOpen(null)} onReview={(f) => setOpen({ review: f, job: open.job })} />
          )}
          {typeof open === "object" && "review" in open && <AICenteringReview filter={open.review} jobId={open.job} onClose={() => setOpen(null)} />}
        </div>
      )}
    </span>
  );
}

// ---- the confirm dialog (R8) ----

export function AICenteringDialog({ listings, summary, onClose, onStarted }: {
  listings: OutlineScopeKey[]; summary: string; onClose: () => void; onStarted: (j: AICenteringJob) => void;
}) {
  const [opts, setOpts] = useState<AICenteringOptions>(DEFAULTS);
  const [prep, setPrep] = useState<AICenteringPrep | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setPrep(null);
    const t = setTimeout(() => {
      prepareAICentering(listings, opts, `${summary}: ${listings.length} cards in view`)
        .then((p) => { if (live) { setPrep(p); setErr(""); } }, (e) => live && setErr(errText(e)));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [listings, opts, summary, tick]);
  const set = <K extends keyof AICenteringOptions>(k: K, v: AICenteringOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));
  const applyOK = !!prep?.apply_enabled;
  const start = async () => {
    if (!prep?.token) return;
    setBusy(true);
    try {
      onStarted(await startAICentering(prep));
    } catch (e) {
      setErr(errText(e));
      if (e instanceof AICenteringError && e.code.startsWith("token_")) setTick((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };
  const skipped = Object.entries(prep?.counts.skipped ?? {}).filter(([, v]) => v > 0);
  const tk = prep?.tokens; // collectibles-hq#300 (absent from an older pre-grader)
  // collectibles-hq#301 R14: the job covers the first N of the view's M copies (run order)
  const nm = prep ? firstNofM(prep, listings.length) : null;
  // #300's day budget used up or the subscription at its stop: Start would be refused
  const block = startBlock(tk, !!opts.trial);
  return (
    <div className="mx-auto max-w-xl rounded border border-gray-800 bg-gray-900 p-4 space-y-3">
      <h2 className="text-base text-gray-100">AI centering</h2>
      <p className="text-gray-400 text-xs">{summary} · {listings.length} cards in this view, as filtered</p>
      <div className="grid gap-2 text-xs text-gray-300">
        <label className="flex items-center gap-2"><input type="checkbox" checked={opts.skip_confirmed} onChange={(e) => set("skip_confirmed", e.target.checked)} />Skip sides already confirmed by a person</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={opts.skip_past_max_bid} onChange={(e) => set("skip_past_max_bid", e.target.checked)} />Skip auctions already past max bid</label>
        <label className="flex items-center gap-2">Limit to the first
          <input type="number" min={1} value={opts.limit ?? ""} placeholder="all" onChange={(e) => set("limit", e.target.value ? Math.max(1, Number(e.target.value)) : null)}
            className="w-20 rounded border border-gray-700 bg-gray-950 px-1 py-0.5" />cards, in run order (ending soonest, hunted, tier)</label>
        <div className="flex items-center gap-3">Result
          <label className="flex items-center gap-1"><input type="radio" checked={opts.result_mode === "propose"} onChange={() => set("result_mode", "propose")} />Propose only</label>
          <label className={`flex items-center gap-1 ${applyOK ? "" : "opacity-40"}`} title={applyOK ? "Saves the outline when it passes every check (you still review it)" : "Apply is off until the benchmark is approved"}>
            <input type="radio" disabled={!applyOK} checked={opts.result_mode === "apply"} onChange={() => set("result_mode", "apply")} />Apply</label>
          {!applyOK && <span className="text-gray-500">Apply is off until the benchmark is approved</span>}
        </div>
        <div className="flex items-center gap-3">Precision
          <label className="flex items-center gap-1"><input type="radio" checked={opts.precision === "first_pass"} onChange={() => set("precision", "first_pass")} />First pass</label>
          <label className="flex items-center gap-1"><input type="radio" checked={opts.precision === "precise"} onChange={() => set("precision", "precise")} />Precise</label>
        </div>
        {tk && !opts.trial && (
          <label className="flex items-center gap-2" title="Standard tokens (1 = one Haiku input token) this run may use before it pauses; sides already started finish. 0 = off. Default: Settings › AI centering on the pre-grader.">
            Run budget
            <input type="number" min={0} step={10000} value={opts.token_budget_run ?? tk.run_budget ?? 0}
              onChange={(e) => set("token_budget_run", e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value))))}
              className="w-32 rounded border border-gray-700 bg-gray-950 px-1 py-0.5" />standard tokens (0 = off)
          </label>
        )}
      </div>
      {tk && (
        <div className="rounded border border-gray-800 p-2 text-xs text-gray-300 space-y-1">
          <div>{opts.trial ? `Trial: at most ${tk.trial_offer?.copies ?? 20} copies; it ignores the token budgets (the safety stop and the subscription stop still apply).` : tokenEstimateText(tk, prep?.counts.copies ?? 0)}</div>
          {!opts.trial && tk.trial_offer?.offered && (
            <button onClick={() => set("trial", true)} className="px-2 py-0.5 rounded border border-violet-800 text-violet-200">Run a {tk.trial_offer.copies}-copy trial</button>
          )}
          {opts.trial && <button onClick={() => set("trial", false)} className="text-violet-300/80 underline decoration-dotted">Back to a normal run</button>}
          <div className="text-gray-500">
            Today: {tk.day_budget ? `${fmtTokens(tk.day_used)} of ${(tk.day_budget).toLocaleString("en-US")} standard` : `${fmtTokens(tk.day_used)} · no day budget`}
            {" · "}safety stop {tk.safety_cap ?? "?"} AI calls a day · {subscriptionText(tk.subscription)}
          </div>
        </div>
      )}
      <div className={`rounded border p-2 text-xs ${prep?.would_exceed && !tk?.decides ? "border-amber-800 text-amber-200" : "border-gray-800 text-gray-300"}`}>
        {prep ? estimateText(tk?.decides ? { ...prep, would_exceed: false } : prep) : err ? "" : "Counting…"}
        {skipped.length > 0 && <div className="mt-1 text-gray-500">Skipped: {skipped.map(([k, v]) => `${v} ${SKIPPED[k] ?? k}`).join(" · ")}</div>}
        {prep?.paused?.purpose && <div className="mt-1 text-amber-300">AI centering is paused on the pre-grader: it won't start.</div>}
        {nm && nm.n < nm.m && <div className="mt-1 text-gray-200">This run covers the first {nm.n} of {nm.m} copies in this view, in run order (ending soonest, hunted, tier).</div>}
      </div>
      {prep?.photo_check && photoCheckLine(prep.photo_check) && (
        <PhotoCheckBox pc={prep.photo_check} include={opts.include ?? []} onToggle={(id) => set("include", toggleInclude(opts.include ?? [], id))} />
      )}
      {block && <p className="text-xs text-amber-300">{errText(new AICenteringError(409, block, ""))}</p>}
      {err && <p className="text-xs text-red-300">{err}</p>}
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="px-3 py-1 rounded border border-gray-700 text-gray-300">Cancel</button>
        <button onClick={start} disabled={busy || !prep?.token || prep.counts.sides === 0 || !!prep.paused?.purpose || !!block}
          className="px-3 py-1 rounded border border-violet-700 bg-violet-900/40 text-violet-100 disabled:opacity-40">
          Start{prep ? ` (${prep.counts.sides} sides)` : ""}
        </button>
      </div>
    </div>
  );
}

// ---- the photo check (collectibles-hq#299 R9, R11) ----

const PC_GROUPS: { key: "to_run" | "without_both_sides" | "poor" | "not_checked"; label: string }[] = [
  { key: "to_run", label: "to run" }, { key: "without_both_sides", label: "without both sides" },
  { key: "poor", label: "poor photos" }, { key: "not_checked", label: "not checked (they run)" },
];

// The pre-grader's script (no AI) checked each copy's photos. Each count opens its list; with skipping
// on, a skipped copy can be included anyway for this job only (the box counts again with a new token).
function PhotoCheckBox({ pc, include, onToggle }: { pc: AICPhotoCheck; include: number[]; onToggle: (id: number) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const list = PC_GROUPS.find((g) => g.key === open);
  return (
    <div className="rounded border border-gray-800 p-2 text-xs text-gray-300">
      <div>Photos (checked by script): {photoCheckLine(pc)}</div>
      <div className="mt-1 flex flex-wrap gap-2">
        {PC_GROUPS.map((g) => (
          <button key={g.key} onClick={() => setOpen(open === g.key ? null : g.key)} disabled={pc[g.key].count === 0}
            className={`underline decoration-dotted disabled:no-underline disabled:opacity-40 ${open === g.key ? "text-violet-200" : "text-violet-300/80"}`}>
            {pc[g.key].count} {g.label}
          </button>
        ))}
      </div>
      {list && (
        <ul className="mt-1 max-h-60 space-y-1 overflow-auto">
          {pc[list.key].copies.map((c) => {
            const skippable = pc.skip && (list.key === "poor" || list.key === "without_both_sides");
            return (
              <li key={c.copy_id} className="flex flex-wrap items-baseline gap-2">
                <span className="text-gray-200">{c.title || `copy ${c.copy_id}`}</span>
                {c.listing_id && <span className="text-gray-500">{c.source}:{c.listing_id}</span>}
                <span className="text-gray-500">{(c.reasons ?? []).join(" · ")}</span>
                {skippable && (
                  <label className="flex items-center gap-1 text-amber-200">
                    <input type="checkbox" checked={include.includes(c.copy_id)} onChange={() => onToggle(c.copy_id)} />Include anyway
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ---- progress (R10) ----

export function AICenteringProgress({ jobId, onClose, onReview }: { jobId: number; onClose: () => void; onReview: (f: AICenteringFilter) => void }) {
  const [job, setJob] = useState<AICenteringJob | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => fetchAICenteringJob(jobId).then((j) => { setJob(j); setErr(""); }, (e) => setErr(errText(e))), [jobId]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000);
    return () => clearInterval(t);
  }, [load]);
  const act = (a: "pause" | "resume" | "cancel") => controlAICenteringJob(jobId, a).then(load, (e) => setErr(errText(e)));
  const c = job ? progressCounts(job) : null;
  return (
    <div className="mx-auto max-w-xl rounded border border-gray-800 bg-gray-900 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base text-gray-100">AI centering job {jobId}{job ? ` · ${job.state}${job.paused_reason ? ` (${pausedReasonText(job.paused_reason)})` : ""}` : ""}</h2>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-200">Close</button>
      </div>
      {c && job && (
        <>
          <div className="grid grid-cols-3 gap-1 text-xs tabular-nums">
            {PROGRESS_STATES.map((s) => <div key={s} className="rounded bg-gray-950 px-2 py-1"><span className="text-gray-500">{STATE_LABEL[s]}</span> {c[s]}</div>)}
          </div>
          <p className="text-xs text-gray-400">{job.total} sides · {job.calls} AI calls · ${job.cost_usd.toFixed(2)} API-equivalent so far · started by {job.started_by}</p>
          {job.tokens && <JobTokens t={job.tokens} />}
          <div className="flex flex-wrap gap-2 text-xs">
            {job.state === "running" && <button onClick={() => act("pause")} className="px-2 py-1 rounded border border-gray-700">Pause</button>}
            {job.state === "paused" && (
              <button onClick={() => act("resume")} className="px-2 py-1 rounded border border-violet-700 text-violet-100"
                title="Starts a new stretch with the full run budget; refused while today's budget is used up or the subscription is at its limit">Continue</button>
            )}
            {(job.state === "running" || job.state === "paused") && <button onClick={() => act("cancel")} className="px-2 py-1 rounded border border-red-900 text-red-200">Cancel</button>}
            <button onClick={() => onReview("unreviewed")} className="px-2 py-1 rounded border border-violet-800 text-violet-200">Review ({c.proposed + c.applied + c.borderline})</button>
            <button onClick={() => onReview("needs_me")} className="px-2 py-1 rounded border border-amber-800 text-amber-200">Needs me ({c.needs_me})</button>
            <button onClick={() => onReview("borderline")} className="px-2 py-1 rounded border border-amber-800 text-amber-200">Borderline ({c.borderline})</button>
          </div>
        </>
      )}
      {err && <p className="text-xs text-red-300">{err}</p>}
    </div>
  );
}

// ---- tokens (collectibles-hq#300 R4, R6, R7, R12) ----

function JobTokens({ t }: { t: NonNullable<AICenteringJob["tokens"]> }) {
  return (
    <div className="rounded border border-gray-800 p-2 text-xs text-gray-300 space-y-0.5">
      <div>Run{t.trial ? " (trial: budgets off)" : ""}: {usedLeftText(t.run)}</div>
      <div>Today: {usedLeftText(t.day)}</div>
      <div className="text-gray-500">
        Safety stop: {t.safety_cap ? `${t.safety_cap.used_today} of ${t.safety_cap.cap} AI calls today` : "?"} · {subscriptionText(t.subscription)}
      </div>
      {t.stopping && <div className="text-amber-300">Stopping: {pausedReasonText(t.stopping)}; sides already started are finishing.</div>}
      {summaryLines(t.summary).map((l) => <div key={l} className="text-gray-400">{l}</div>)}
    </div>
  );
}

// ---- review (R27-R30) ----

function Sheet({ itemId, name }: { itemId: number; name: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => { let live = true; aiSheetURL(itemId, name).then((u) => live && setUrl(u), () => {}); return () => { live = false; }; }, [itemId, name]);
  return url ? <img src={url} alt={name} className="max-w-full rounded border border-gray-800" /> : <div className="text-xs text-gray-500">{name}…</div>;
}

// the full listing photo with the old (dashed) and new lines
function PhotoLines({ it, showOld }: { it: AICenteringReviewItem; showOld: boolean }) {
  const [img, setImg] = useState<{ url: string; w: number; h: number } | null>(null);
  const gid = it.tracker?.grade_odds_id;
  useEffect(() => {
    let live = true;
    setImg(null);
    if (!gid) return;
    outlinePhotoURL(gid, it.side).then((url) => {
      const im = new Image();
      im.onload = () => live && setImg({ url, w: im.naturalWidth, h: im.naturalHeight });
      im.src = url;
    }, () => {});
    return () => { live = false; };
  }, [gid, it.side]);
  if (!gid) return <div className="text-xs text-gray-500">No tracker listing for this copy.</div>;
  if (!img) return <div className="text-xs text-gray-500">Loading photo…</div>;
  const pts = (q?: [number, number][] | null) => (q ?? []).map((p) => p.join(",")).join(" ");
  const sw = Math.max(img.w, img.h) / 500;
  return (
    <svg viewBox={`0 0 ${img.w} ${img.h}`} className="max-h-[70vh] w-full">
      <image href={img.url} width={img.w} height={img.h} />
      {showOld && <polygon points={pts(it.old_cut_quad)} fill="none" stroke="#e879f9" strokeWidth={sw} strokeDasharray={`${sw * 4} ${sw * 3}`} />}
      {showOld && <polygon points={pts(it.old_art_quad)} fill="none" stroke="#22d3ee" strokeWidth={sw} strokeDasharray={`${sw * 4} ${sw * 3}`} />}
      <polygon points={pts(it.new_cut_quad)} fill="none" stroke="#e879f9" strokeWidth={sw} />
      <polygon points={pts(it.new_art_quad)} fill="none" stroke="#22d3ee" strokeWidth={sw} />
    </svg>
  );
}

const cen = (c?: { lr?: number; tb?: number } | null) => (c && c.lr != null && c.tb != null ? `${c.lr.toFixed(1)} / ${c.tb.toFixed(1)}` : "–");

export function AICenteringReview({ filter: initial, jobId, onClose }: { filter: AICenteringFilter; jobId?: number; onClose: () => void }) {
  const [filter, setFilter] = useState(initial);
  const [items, setItems] = useState<AICenteringReviewItem[] | null>(null);
  const [i, setI] = useState(0);
  const [showOld, setShowOld] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [passed, setPassed] = useState<number | null>(null);
  const changed = useRef(new Set<string>());
  useEffect(() => {
    let live = true;
    setItems(null);
    fetchAICenteringReview(filter, jobId).then((r) => { if (live) { setItems(r.items); setI(0); } }, (e) => live && setErr(errText(e)));
    if (jobId) bulkApproveAI(jobId, true).then((r) => live && setPassed(r.count), () => {});
    return () => { live = false; };
  }, [filter, jobId]);
  const it = items?.[i];
  const next = useCallback(() => setI((n) => Math.min(n + 1, Math.max((items?.length ?? 1) - 1, 0))), [items]);
  const done = useCallback((gone: AICenteringReviewItem) => {
    if (gone.tracker) changed.current.add(`${gone.tracker.source}:${gone.tracker.listing_id}`);
    setItems((xs) => xs?.filter((x) => x.item_id !== gone.item_id) ?? null);
  }, []);
  const review = useCallback(async (action: "approve" | "reject") => {
    if (!it || busy || !it.revision_id) return;
    setBusy(true);
    try {
      await reviewAIRevision(it.revision_id, action);
      done(it);
      setErr("");
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  }, [it, busy, done]);
  const edit = useCallback(() => {
    if (it) window.open(`${GRADING_URL}/#/copies/${it.copy_id}?station=${it.side}_outer`, "_blank", "noopener");
  }, [it]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "a") void review("approve");
      else if (e.key === "r") void review("reject");
      else if (e.key === "e") edit();
      else if (e.key === "n" || e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0));
      else if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const close = () => {
    if (changed.current.size > 0) announceOddsRefreshed([...changed.current]);
    onClose();
  };
  const approveAll = async () => {
    if (!jobId || passed == null || passed === 0) return;
    if (!window.confirm(`Approve the ${passed} AI outlines that passed every check? Borderline and Needs me are left for you.`)) return;
    setBusy(true);
    try {
      const r = await bulkApproveAI(jobId, false);
      setErr(r.failed && Object.keys(r.failed).length ? `${Object.keys(r.failed).length} couldn't be approved` : "");
      const again = await fetchAICenteringReview(filter, jobId);
      again.items.forEach((x) => x.tracker && changed.current.add(`${x.tracker.source}:${x.tracker.listing_id}`));
      setItems(again.items);
      setPassed(0);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const restore = async () => {
    if (!it?.revision_id || busy) return;
    setBusy(true);
    try { await restoreAIRevision(it.revision_id, it.copy_id); done(it); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const sheets = useMemo(() => (it?.sheets ?? []).filter((s) => typeof s === "string"), [it]);
  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <h2 className="mr-2 text-base text-gray-100">AI centering review{jobId ? ` · job ${jobId}` : ""}</h2>
        {(["unreviewed", "needs_me", "borderline"] as AICenteringFilter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`px-2 py-1 rounded border ${f === filter ? "border-violet-600 text-violet-100" : "border-gray-700 text-gray-400"}`}>
            {f === "unreviewed" ? "AI-adjusted, not reviewed" : f === "needs_me" ? "Needs me" : "Borderline"}</button>
        ))}
        {jobId && <button onClick={approveAll} disabled={busy || !passed} className="px-2 py-1 rounded border border-emerald-800 text-emerald-200 disabled:opacity-40">Approve all that passed ({passed ?? "…"})</button>}
        <span className="text-gray-500">a approve · r reject · e edit · n / → next</span>
        <button onClick={close} className="ml-auto text-gray-400 hover:text-gray-200">Close</button>
      </div>
      {err && <p className="text-xs text-red-300">{err}</p>}
      {!items ? <p className="text-gray-500">Loading…</p> : !it ? <p className="text-gray-500">Nothing to review here.</p> : (
        <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-300">
              <span>{i + 1} / {items.length}</span>
              <span className="text-gray-100">{it.tracker?.name ?? `copy ${it.copy_id}`}{it.tracker?.number ? ` #${it.tracker.number}` : ""}</span>
              <span>{it.side}</span>
              <span className="text-violet-300">{STATE_LABEL[it.state] ?? it.state}</span>
              {it.tracker?.url && <a href={it.tracker.url} target="_blank" rel="noreferrer" className="text-indigo-300 underline">listing</a>}
              <label className="flex items-center gap-1"><input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} />old lines (dashed)</label>
            </div>
            <PhotoLines it={it} showOld={showOld} />
          </div>
          <div className="space-y-2 text-xs text-gray-300">
            <p>Centering L/R · T/B: {cen(it.centering_before)} → <span className="text-gray-100">{cen(it.centering_after)}</span></p>
            {it.reasons.length > 0 && <p className="text-amber-300/90">{it.reasons.map(reasonText).join(" · ")}</p>}
            <p className="text-gray-500">{it.model ?? ""}{it.cost_usd != null ? ` · $${it.cost_usd.toFixed(3)}` : ""} · revision {it.revision_id || "–"} ({it.revision_status || "none"})</p>
            <div className="flex flex-wrap gap-2">
              <button disabled={busy || !it.revision_id} onClick={() => review("approve")} className="px-2 py-1 rounded border border-emerald-800 text-emerald-200 disabled:opacity-40">Approve (a)</button>
              <button disabled={busy || !it.revision_id} onClick={() => review("reject")} className="px-2 py-1 rounded border border-red-900 text-red-200 disabled:opacity-40">Reject (r)</button>
              <button onClick={edit} className="px-2 py-1 rounded border border-gray-700" title="Opens the pre-grader's outline editor on this side">Edit (e)</button>
              {it.revision_status === "applied" && <button disabled={busy} onClick={restore} className="px-2 py-1 rounded border border-gray-700" title="Put the outline from before the AI back">Restore old</button>}
              <button onClick={next} className="px-2 py-1 rounded border border-gray-700">Next (n)</button>
            </div>
            {sheets.map((s) => <Sheet key={s} itemId={it.item_id} name={s} />)}
          </div>
        </div>
      )}
    </div>
  );
}
