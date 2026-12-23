import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cancelPIJob, fetchPICopy, fetchPIJob, fetchPIJobItems, fetchPIJobs, fetchPISettings, fetchPIStatus, piFileURL, PIError, postPIFeedback,
  preparePI, reviewHit, startPI,
  type HitReview, type OutlineScopeKey, type PICopyReport, type PIFeedbackIn, type PIInspection, type PIItem, type PIJob,
  type PIListingStatus, type PIPrep, type PISettings, type PITile, type PIVerdict,
} from "../lib/api";
import {
  buttonState, chipText, circleFor, decisionOf, estimateText, findingLabel, itemReason, keyOf, LEFT_OUT_TEXT, passReminder, peerTileFor,
  placeText, progressCounts, scopeForBatch, tileFor, unreadableList, VERDICT_HINT, VERDICT_LABEL, type ScopeRow,
} from "../lib/photoInspection";
import { GRADING_URL } from "../lib/gradingApp";

// Photo inspection (collectibles-hq#49): from the Consigner board's Interested
// and Bidding tabs, a person asks the pre-grader to look at the listings'
// photos for visible reasons not to bid. Nothing runs without a click and a
// confirmation (Inspect photos (N), a row's Inspect, or a report's Re-run).
// The result is shown beside the odds only: it never changes odds, EV or max bid.

const CHIP: Record<PIVerdict, string> = {
  skip: "border-red-800 bg-red-950/50 text-red-200",
  look_closer: "border-amber-800 bg-amber-950/40 text-amber-200",
  cannot_judge: "border-gray-600 bg-gray-800 text-gray-300",
  no_red_flags: "border-emerald-900 bg-emerald-950/30 text-emerald-200",
};

function errText(e: unknown): string {
  if (e instanceof PIError) {
    switch (e.code) {
      case "sign_in_required": return "Sign in with Google to start an inspection or give feedback.";
      case "paused": return e.message || "Photo inspection is paused.";
      case "ai_limit": return "AI limit reached: today's photo-inspection limit is used up.";
      case "budget_changed": return e.message;
      case "token_expired": case "token_used": case "token_mismatch": return "The count is out of date: it was counted again, check it and start.";
      case "migration_missing": return "The pre-grader needs its database update (migration 0049) first.";
    }
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

// usePIStatus: per listing, its latest inspection (for the Photo check column).
// Read when the board's rows change, and again after a job or a re-run.
export function usePIStatus(listings: OutlineScopeKey[]) {
  const [status, setStatus] = useState<Record<string, PIListingStatus>>({});
  const [absent, setAbsent] = useState(false);
  const [tick, setTick] = useState(0);
  const key = useMemo(() => listings.map(keyOf).sort().join(","), [listings]);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const all = key.split(",").map((k) => { const [source, listing_id] = k.split(":"); return { source, listing_id }; });
    const chunks: OutlineScopeKey[][] = [];
    for (let i = 0; i < all.length; i += 200) chunks.push(all.slice(i, i + 200));
    Promise.all(chunks.map((c) => fetchPIStatus(c))).then(
      (rs) => { if (live) setStatus(Object.assign({}, ...rs.map((r) => r.listings))); },
      (e) => { if (live && e instanceof PIError && e.status === 404) setAbsent(true); },
    );
    return () => { live = false; };
  }, [key, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { status, reload, absent };
}

export function usePISettings(dep?: unknown) {
  const [s, setS] = useState<PISettings | null>(null);
  useEffect(() => {
    let live = true;
    fetchPISettings().then((x) => live && setS(x), () => live && setS(null));
    return () => { live = false; };
  }, [dep]);
  return s;
}

// ---- the board's button (R29) ----

export function InspectPhotosButton({ rows, status, label, onDone }: {
  rows: ScopeRow[]; status: Record<string, PIListingStatus>; label: string; onDone: () => void;
}) {
  const [open, setOpen] = useState<"dialog" | { job: number } | null>(null);
  const [running, setRunning] = useState<PIJob | null>(null);
  const settings = usePISettings(open);
  useEffect(() => {
    let live = true;
    fetchPIJobs("running").then((r) => live && setRunning(r.jobs[0] ?? null), () => {});
    return () => { live = false; };
  }, [open]);
  const n = scopeForBatch(rows, status, true).listings.length;
  const st = buttonState(n, settings);
  return (
    <span className="inline-flex items-center gap-1.5">
      <button disabled={st.disabled} onClick={() => setOpen("dialog")}
        title={st.why || "Look at these listings' photos for visible reasons not to bid (copies without a current inspection, as filtered): shows the count and tokens before anything starts"}
        className="px-2 py-1 rounded border border-sky-800 text-sky-200 hover:bg-sky-950/50 disabled:opacity-40 disabled:hover:bg-transparent">
        Inspect photos ({n})
      </button>
      {st.disabled && st.why && <span className="text-[11px] text-gray-500">{st.why}</span>}
      {running && <button onClick={() => setOpen({ job: running.id })} className="text-sky-300 underline decoration-dotted">inspection running</button>}
      {settings && settings.left != null && <span className="text-[11px] text-gray-500 tabular-nums" title="The tracker's photo-inspection limit, copies a day">{settings.left}/{settings.daily_cap} left today</span>}
      {open && (
        <Overlay onClose={() => setOpen(null)}>
          {open === "dialog"
            ? <InspectDialog rows={rows} status={status} summary={label} onClose={() => setOpen(null)} onStarted={(j) => setOpen({ job: j.id })} />
            : <InspectProgress jobId={open.job} onClose={() => { setOpen(null); onDone(); }} />}
        </Overlay>
      )}
    </span>
  );
}

function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return <div className="fixed inset-0 z-40 overflow-auto bg-gray-950/95 p-4 text-sm">{children}</div>;
}

// ---- the confirmation (R30, R31): one confirmation for the whole batch ----

export function InspectDialog({ rows, status, summary, rerun, onClose, onStarted }: {
  rows: ScopeRow[]; status: Record<string, PIListingStatus>; summary: string; rerun?: boolean; onClose: () => void; onStarted: (j: PIJob) => void;
}) {
  const [includeManual, setIncludeManual] = useState(false);
  const scope = useMemo(() => rerun
    ? { listings: rows.map((r) => ({ source: r.source || "ebay", listing_id: r.listing_id })), leftOut: { manual_centering: 0, current: 0, no_copy: 0 } }
    : scopeForBatch(rows, status, includeManual), [rows, status, includeManual, rerun]);
  const [prep, setPrep] = useState<PIPrep | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setPrep(null);
    setErr("");
    if (scope.listings.length === 0) return;
    const t = setTimeout(() => {
      preparePI(scope.listings, { include_manual_centering: includeManual || !!rerun, rerun: !!rerun }, `${summary}: ${scope.listings.length} cards`)
        .then((p) => live && setPrep(p), (e) => live && setErr(errText(e)));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [scope, includeManual, rerun, summary, tick]);
  const start = async () => {
    if (!prep?.token) return;
    setBusy(true);
    try {
      onStarted(await startPI(prep));
    } catch (e) {
      setErr(errText(e));
      if (e instanceof PIError && (e.code.startsWith("token_") || e.code === "budget_changed")) setTick((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };
  // left out here (board) and by the pre-grader (prepare)
  const leftOut: [string, number][] = Object.entries(scope.leftOut).filter(([, v]) => v > 0);
  for (const [k, v] of Object.entries(prep?.counts.skipped ?? {})) if (v > 0) leftOut.push([k, v]);
  const manual = scope.leftOut.manual_centering;
  return (
    <div className="mx-auto max-w-xl rounded border border-gray-800 bg-gray-900 p-4 space-y-3">
      <h2 className="text-base text-gray-100">{rerun ? "Re-run photo inspection" : "Inspect photos"}</h2>
      <p className="text-gray-400 text-xs">{summary}{rerun ? "" : " · copies in this view without a current inspection, soonest ending first"}</p>
      {rerun && <p className="text-xs text-amber-200">Re-run makes a new AI call even if the photos haven't changed: it spends tokens and counts against today's limit. The earlier result stays in the history.</p>}
      {!rerun && (manual > 0 || includeManual) && (
        <label className="flex items-center gap-2 text-xs text-gray-300">
          <input type="checkbox" checked={includeManual} onChange={(e) => setIncludeManual(e.target.checked)} />
          Include copies that still need manual centering{manual > 0 ? ` (${manual} left out)` : ""}
        </label>
      )}
      <div className="rounded border border-gray-800 p-2 text-xs text-gray-300 space-y-1">
        {scope.listings.length === 0 ? "Nothing to inspect: every copy here is left out (below)." : prep ? estimateText(prep) : err ? "" : "Counting…"}
        {leftOut.length > 0 && <div className="text-gray-500">Left out: {leftOut.map(([k, v]) => `${v} ${LEFT_OUT_TEXT[k] ?? k.replace(/_/g, " ")}`).join(" · ")}</div>}
        {prep?.paused?.purpose && <div className="text-amber-300">Photo inspection is paused on the pre-grader: it won't start.</div>}
        <div className="text-gray-500">A copy whose photos were already inspected with the same settings reuses that result: no AI call, nothing against the limit.</div>
      </div>
      {err && <p className="text-xs text-red-300">{err}</p>}
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="px-3 py-1 rounded border border-gray-700 text-gray-300">Cancel</button>
        <button onClick={start} disabled={busy || !prep?.token || prep.counts.copies === 0 || !!prep.paused?.purpose}
          className="px-3 py-1 rounded border border-sky-700 bg-sky-900/40 text-sky-100 disabled:opacity-40">
          {rerun ? "Re-run" : "Inspect"}{prep ? ` (${prep.counts.copies} ${prep.counts.copies === 1 ? "copy" : "copies"})` : ""}
        </button>
      </div>
    </div>
  );
}

// ---- progress (R32) ----

export function InspectProgress({ jobId, onClose }: { jobId: number; onClose: () => void }) {
  const [job, setJob] = useState<PIJob | null>(null);
  const [items, setItems] = useState<PIItem[]>([]);
  const [err, setErr] = useState("");
  const load = useCallback(() => Promise.all([fetchPIJob(jobId), fetchPIJobItems(jobId)])
    .then(([j, it]) => { setJob(j); setItems(it.items); setErr(""); }, (e) => setErr(errText(e))), [jobId]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000);
    return () => clearInterval(t);
  }, [load]);
  const c = job ? progressCounts(job) : null;
  const problems = items.filter((i) => i.state === "failed" || i.state === "skipped" || (i.reasons ?? []).includes("reused"));
  return (
    <div className="mx-auto max-w-xl rounded border border-gray-800 bg-gray-900 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base text-gray-100">Photo inspection {jobId}{job ? ` · ${job.state}` : ""}</h2>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-200">Close</button>
      </div>
      {c && job && (
        <>
          <div className="grid grid-cols-3 gap-1 text-xs tabular-nums">
            {([["done", c.done], ["running", c.running], ["waiting", c.waiting], ["failed", c.failed], ["skipped", c.skipped], ["cancelled", c.cancelled]] as const)
              .map(([k, v]) => <div key={k} className="rounded bg-gray-950 px-2 py-1"><span className="text-gray-500">{k}</span> {v}</div>)}
          </div>
          <p className="text-xs text-gray-400">{job.total} copies · {job.calls} AI calls · started by {job.started_by}</p>
          {(job.state === "running" || job.state === "paused") && c.waiting > 0 && (
            <button onClick={() => cancelPIJob(jobId).then(load, (e) => setErr(errText(e)))} className="px-2 py-1 rounded border border-red-900 text-red-200 text-xs"
              title="Cancels the copies that haven't started; those running finish">Cancel the {c.waiting} waiting</button>
          )}
          {problems.length > 0 && (
            <ul className="text-xs text-gray-400 space-y-0.5 max-h-60 overflow-auto">
              {problems.map((i) => (
                <li key={i.id}><span className="text-gray-300">{i.listing_id ? `${i.source ?? "ebay"} ${i.listing_id}` : `copy ${i.copy_id}`}</span>: {i.state}{itemReason(i) ? ` · ${itemReason(i)}` : ""}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {err && <p className="text-xs text-red-300">{err}</p>}
    </div>
  );
}

// ---- the Photo check column (R34) ----

export interface PIRowListing { source?: string; listing_id: string; display_key: string; price_cents?: number; url?: string; title?: string; manual?: boolean; copy_id?: number }

export function PhotoCheckCell({ l, status, review, onReview, onChanged }: {
  l: PIRowListing; status?: PIListingStatus; review?: HitReview; onReview: (r: HitReview | undefined) => void; onChanged: () => void;
}) {
  const [open, setOpen] = useState<"report" | "inspect" | "rerun" | { job: number } | null>(null);
  const v = status?.final_verdict ?? undefined;
  const copyId = status?.copy_id ?? l.copy_id;
  const row: ScopeRow[] = [{ source: l.source, listing_id: l.listing_id, manual: l.manual, hasCopy: !!copyId }];
  const close = () => { setOpen(null); onChanged(); };
  return (
    <div className="max-w-[16rem] text-[11px] leading-snug">
      {v ? (
        <button onClick={() => setOpen("report")} title={`${VERDICT_HINT[v]}. Click for the report.`} className="text-left">
          <span className={`inline-block rounded border px-1 ${CHIP[v]}`}>{VERDICT_LABEL[v]}</span>
          {status?.headline && <span className="ml-1 text-gray-300">{chipText(v, status.headline).replace(`${VERDICT_LABEL[v]}: `, "")}</span>}
          {!status?.current && <span className="ml-1 text-gray-500" title="The photos changed since: inspect again for a current result">(photos changed)</span>}
          {status?.decision && <span className="ml-1 text-indigo-300" title="Your decision, kept beside the machine's">· you: {status.decision === "pass" ? "pass" : "keep bidding"}</span>}
        </button>
      ) : (
        <span className="text-gray-600">{copyId ? "not inspected" : "not pre-graded"}</span>
      )}
      {copyId && (
        <button onClick={() => setOpen(v && status?.current ? "rerun" : "inspect")} className="ml-1.5 text-sky-300/80 hover:text-sky-200"
          title={v && status?.current ? "Inspect again (a new AI call, counts against today's limit)" : "Inspect this listing's photos (shows the count first)"}>
          {v && status?.current ? "re-run" : "Inspect"}
        </button>
      )}
      {open && (
        <Overlay onClose={close}>
          {open === "report" && copyId && (
            <InspectionReport copyId={copyId} l={l} review={review} onReview={onReview} onClose={close} onRerun={() => setOpen("rerun")} />
          )}
          {(open === "inspect" || open === "rerun") && (
            <InspectDialog rows={row} status={status ? { [keyOf(l)]: status } : {}} summary={l.title ?? l.listing_id} rerun={open === "rerun"}
              onClose={close} onStarted={(j) => setOpen({ job: j.id })} />
          )}
          {typeof open === "object" && <InspectProgress jobId={open.job} onClose={close} />}
        </Overlay>
      )}
    </div>
  );
}

// ---- the report (R36-R45) ----

// TileView: one tile cropped from its stored sheet, with the finding's circle
// and, when marking a miss, a click that records where.
function TileView({ inspectionId, tile, scale, box, onMark, marks }: {
  inspectionId: number; tile: PITile; scale: number; box?: [number, number, number, number];
  onMark?: (x: number, y: number) => void; marks?: { x: number; y: number }[];
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let live = true;
    if (tile.sheet) piFileURL(inspectionId, `${tile.sheet}.jpg`).then((u) => live && setUrl(u), () => {});
    return () => { live = false; };
  }, [inspectionId, tile.sheet]);
  const w = tile.w * scale, h = tile.h * scale;
  const c = circleFor(box, tile, scale);
  const ref = useRef<HTMLDivElement>(null);
  const click = (e: React.MouseEvent) => {
    if (!onMark || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    onMark((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  return (
    <div ref={ref} onClick={click} className={`relative overflow-hidden rounded border border-gray-800 bg-gray-950 ${onMark ? "cursor-crosshair" : ""}`}
      style={{ width: w, height: h }} title={tile.id}>
      {url && <img src={url} alt={tile.id} draggable={false}
        style={{ position: "absolute", left: 0, top: 0, maxWidth: "none", transformOrigin: "0 0", transform: `translate(${-(tile.x ?? 0) * scale}px, ${-(tile.y ?? 0) * scale}px) scale(${scale})` }} />}
      <svg className="absolute inset-0 pointer-events-none" width={w} height={h}>
        {c && <circle cx={c.cx} cy={c.cy} r={c.r} fill="none" stroke="#f43f5e" strokeWidth={2} />}
        {(marks ?? []).map((m, i) => <circle key={i} cx={m.x * w} cy={m.y * h} r={8} fill="none" stroke="#38bdf8" strokeWidth={2} />)}
      </svg>
    </div>
  );
}

const FINDING_LABELS: [string, string][] = [["right", "Right"], ["false_alarm", "False alarm"], ["cant_tell", "Can't tell"]];

export function InspectionReport({ copyId, l, review, onReview, onClose, onRerun }: {
  copyId: number; l: PIRowListing; review?: HitReview; onReview: (r: HitReview | undefined) => void; onClose: () => void; onRerun: () => void;
}) {
  const [rep, setRep] = useState<PICopyReport | null>(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const [msg, setMsg] = useState("");
  const [zoom, setZoom] = useState<string | null>(null);
  const [marking, setMarking] = useState<{ tile: string; x: number; y: number } | null>(null);
  const [missNote, setMissNote] = useState("");
  const [outcome, setOutcome] = useState("");
  const [grade, setGrade] = useState({ grader: "PSA", grade: "" });
  useEffect(() => {
    let live = true;
    fetchPICopy(copyId).then((r) => live && setRep(r), (e) => live && setErr(errText(e)));
    return () => { live = false; };
  }, [copyId, tick]);
  const insp: PIInspection | null = rep?.current ?? rep?.history[0] ?? null;
  const send = async (body: PIFeedbackIn, done?: string) => {
    if (!insp) return;
    try { await postPIFeedback(insp.id, body); setTick((n) => n + 1); if (done) setMsg(done); } catch (e) { setErr(errText(e)); }
  };
  const decide = async (d: "pass" | "keep_bidding") => {
    setErr(""); setMsg("");
    try {
      if (d === "pass") {
        await reviewHit({ source: l.source || "ebay", listing_id: l.listing_id, display_key: l.display_key, status: "pass", price_cents: l.price_cents });
        onReview({ status: "pass", reviewed_at: new Date().toISOString() });
      } else if (!(review?.status === "interested" && !review.result)) {
        await reviewHit({ source: l.source || "ebay", listing_id: l.listing_id, display_key: l.display_key, status: "interested", price_cents: l.price_cents, max_bid_cents: review?.max_bid_cents });
        onReview({ ...(review ?? {}), status: "interested", reviewed_at: new Date().toISOString() } as HitReview);
      }
      await send({ kind: "decision", label: d }, d === "pass" ? passReminder(review) || "Passed: moved to the Passed tab." : "Kept on the Bidding tab.");
    } catch (e) {
      setErr(errText(e));
    }
  };
  if (!insp) {
    return (
      <div className="mx-auto max-w-3xl rounded border border-gray-800 bg-gray-900 p-4 text-sm">
        <div className="flex justify-between"><h2 className="text-gray-100">Photo inspection</h2><button onClick={onClose} className="text-gray-400">Close</button></div>
        <p className="mt-2 text-xs text-gray-400">{err || (rep ? "No inspection yet." : "Loading…")}</p>
      </div>
    );
  }
  const v = insp.final_verdict ?? undefined;
  const out = insp.raw_output;
  const findings = out?.findings ?? [];
  const tiles = insp.tiles ?? [];
  const unread = unreadableList(insp);
  const mine = decisionOf(rep?.feedback.filter((f) => f.inspection_id === insp.id));
  const wholes = tiles.filter((t) => t.kind === "whole");
  const misses = (rep?.feedback ?? []).filter((f) => f.inspection_id === insp.id && f.kind === "missed");
  const outcomes = (rep?.feedback ?? []).filter((f) => f.kind === "outcome" || f.kind === "grade");
  const btn = "px-2 py-1 rounded border text-xs disabled:opacity-40";
  return (
    <div className="mx-auto max-w-5xl rounded border border-gray-800 bg-gray-900 p-4 space-y-4 text-xs text-gray-300">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base text-gray-100">{l.title ?? `Copy ${copyId}`}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {v && <span className={`rounded border px-1.5 py-0.5 ${CHIP[v]}`} title={VERDICT_HINT[v]}>{VERDICT_LABEL[v]}</span>}
            <span className="text-gray-200">{insp.headline ?? (insp.status === "failed" ? `Inspection failed: ${insp.reason ?? "no answer"}` : "")}</span>
            {mine && <span className="rounded bg-indigo-950/60 px-1.5 py-0.5 text-indigo-200" title="Your decision wins on the board; the machine's verdict stays as it was">You: {mine === "pass" ? "Pass" : "Keep bidding"}</span>}
          </div>
          <p className="mt-1 text-gray-500">
            {new Date(insp.created_at).toLocaleString()} · {insp.model ?? "no AI call"}{insp.rederived ? " · verdict re-derived under today's rules" : ""}
            {insp.model_verdict && insp.model_verdict !== v ? ` · the model said ${VERDICT_LABEL[insp.model_verdict]}` : ""}
            {!insp.current ? " · the photos changed since: re-run for a current result" : ""}
          </p>
          <p className="mt-0.5 text-gray-500">Not a grade. Shown beside the odds only; it doesn't change odds, EV or max bid.</p>
        </div>
        <div className="flex flex-col items-end gap-1 whitespace-nowrap">
          <button onClick={onClose} className="text-gray-400 hover:text-gray-200">Close</button>
          {l.url && <a href={l.url} target="_blank" rel="noreferrer" className="text-indigo-300 hover:text-indigo-200">eBay listing ↗</a>}
          <a href={`${GRADING_URL}/#/copies/${copyId}`} target="_blank" rel="noreferrer" className="text-indigo-300 hover:text-indigo-200">Pre-grader copy ↗</a>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button className={`${btn} border-gray-700 text-gray-200`} onClick={() => decide("pass")}>Pass</button>
        <button className={`${btn} border-indigo-800 text-indigo-200`} onClick={() => decide("keep_bidding")}>Keep bidding</button>
        <button className={`${btn} border-sky-800 text-sky-200`} onClick={onRerun} title="A new AI call: spends tokens and counts against today's limit">Re-run…</button>
      </div>
      {msg && <p className="text-amber-200">{msg}</p>}
      {err && <p className="text-red-300">{err}</p>}

      {out?.look_at_first && out.look_at_first.length > 0 && (
        <div><h3 className="text-gray-100">Look at these first</h3>
          <ul className="list-disc pl-5">{out.look_at_first.map((s, i) => <li key={i}>{placeText(s)}</li>)}</ul></div>
      )}

      {findings.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-gray-100">Findings</h3>
          {findings.map((f, i) => {
            const tile = tileFor(tiles, f.tile_id, f.side, f.location);
            const peer = peerTileFor(tiles, tile);
            const lab = findingLabel(rep?.feedback, insp.id, i);
            return (
              <div key={i} className="flex flex-wrap gap-3 rounded border border-gray-800 p-2">
                {tile && <TileView inspectionId={insp.id} tile={tile} scale={Math.min(1, 240 / Math.max(tile.w, tile.h))} box={f.box} />}
                {peer && (
                  <div className="text-[10px] text-gray-500">
                    <TileView inspectionId={insp.id} tile={peer} scale={Math.min(1, 240 / Math.max(peer.w, peer.h))} />
                    the same corner on a typical copy from the same seller or batch
                  </div>
                )}
                <div className="min-w-[14rem] flex-1 space-y-1">
                  <div className="text-gray-100">{f.side} {placeText(f.location)} · {f.type.replace(/_/g, " ")} · {f.severity} · {f.confidence} confidence</div>
                  {f.seen && <div>Seen: {f.seen}</div>}
                  {f.could_be && <div className="text-gray-400">Could also be: {f.could_be}</div>}
                  {f.other_side && <div className="text-gray-500">Other side: {f.other_side.replace(/_/g, " ")}</div>}
                  <div className="flex gap-1 pt-1">
                    {FINDING_LABELS.map(([k, t]) => (
                      <button key={k} onClick={() => send({ kind: "finding", finding_index: i, label: k })}
                        className={`${btn} ${lab === k ? "border-indigo-600 bg-indigo-950/60 text-indigo-100" : "border-gray-700 text-gray-300"}`}>{t}</button>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div>
        <h3 className="text-gray-100">Couldn't be read</h3>
        {unread.length === 0 ? <p className="text-gray-500">Nothing listed as unreadable.</p>
          : <ul className="list-disc pl-5 text-amber-200/90">{unread.map((u, i) => <li key={i}>{u.location}: {u.why}</li>)}</ul>}
        {(insp.not_sent ?? []).length > 0 && <p className="mt-1 text-gray-500">Not sent to the AI (to fit one call; the front is cut first): {insp.not_sent!.join(", ")}.</p>}
      </div>

      {wholes.length > 0 && (
        <div>
          <h3 className="text-gray-100">Front and back <span className="text-gray-500">(click to zoom{marking ? "; marking a miss: click where" : ""})</span></h3>
          <div className="mt-1 flex flex-wrap gap-3">
            {wholes.map((t) => (
              <TileView key={t.id} inspectionId={insp.id} tile={t} scale={zoom === t.id ? 1 : 0.35}
                marks={[...misses.filter((m) => (m.position as { tile?: string } | null)?.tile === t.id).map((m) => m.position as { x: number; y: number }),
                  ...(marking && marking.tile === t.id ? [marking] : [])]}
                onMark={(x, y) => (marking !== null ? setMarking({ tile: t.id, x, y }) : setZoom(zoom === t.id ? null : t.id))} />
            ))}
          </div>
        </div>
      )}

      <div className="rounded border border-gray-800 p-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-gray-100">Missed something?</span>
          {marking === null
            ? <button className={`${btn} border-gray-700`} onClick={() => setMarking({ tile: "", x: 0, y: 0 })}>Mark where on the front or back</button>
            : <>
                <span className="text-gray-400">{marking.tile ? `marked on ${marking.tile}` : "click the spot on the front or back above"}</span>
                <input value={missNote} onChange={(e) => setMissNote(e.target.value)} placeholder="note (optional)" className="w-56 rounded border border-gray-700 bg-gray-950 px-1 py-0.5" />
                <button className={`${btn} border-sky-800 text-sky-200`} disabled={!marking.tile}
                  onClick={() => { void send({ kind: "missed", position: { tile: marking.tile, x: marking.x, y: marking.y }, note: missNote || undefined }, "Miss recorded."); setMarking(null); setMissNote(""); }}>Save</button>
                <button className="text-gray-500" onClick={() => { setMarking(null); setMissNote(""); }}>cancel</button>
              </>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-gray-100">When it arrives:</span>
          <input value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="what was really there" className="w-64 rounded border border-gray-700 bg-gray-950 px-1 py-0.5" />
          <button className={`${btn} border-gray-700`} disabled={!outcome.trim()} onClick={() => { void send({ kind: "outcome", note: outcome.trim() }, "Saved."); setOutcome(""); }}>Save</button>
          <span className="ml-2 text-gray-100">Graded:</span>
          <select value={grade.grader} onChange={(e) => setGrade({ ...grade, grader: e.target.value })} className="rounded border border-gray-700 bg-gray-950 px-1 py-0.5">
            {["PSA", "CGC", "BGS", "TAG", "PCG"].map((g) => <option key={g}>{g}</option>)}
          </select>
          <input value={grade.grade} onChange={(e) => setGrade({ ...grade, grade: e.target.value })} placeholder="grade" className="w-16 rounded border border-gray-700 bg-gray-950 px-1 py-0.5" />
          <button className={`${btn} border-gray-700`} disabled={!grade.grade.trim()}
            onClick={() => { const n = Number(grade.grade); void send({ kind: "grade", value: { grader: grade.grader, grade: Number.isFinite(n) ? n : grade.grade.trim() } }, "Saved."); setGrade({ ...grade, grade: "" }); }}>Save</button>
        </div>
        {outcomes.length > 0 && (
          <ul className="text-gray-400">{outcomes.map((o) => <li key={o.id}>{o.kind === "grade" ? `Graded ${o.value?.grader ?? ""} ${o.value?.grade ?? ""}` : `Arrived: ${o.note}`} · {o.created_by} · {new Date(o.created_at).toLocaleDateString()}</li>)}</ul>
        )}
        <p className="text-gray-500">Kept beside the machine's result; never used for odds, EV or max bid.</p>
      </div>

      {rep && rep.history.length > 1 && (
        <div className="text-gray-500">Earlier runs: {rep.history.slice(1).map((h) => `${new Date(h.created_at).toLocaleDateString()} ${h.final_verdict ? VERDICT_LABEL[h.final_verdict] : h.status}`).join(" · ")}</div>
      )}
    </div>
  );
}
