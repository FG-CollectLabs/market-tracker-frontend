import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  decideWatchSuggestions, deleteWatchRule, fetchTrackedSets, fetchWatchAudit, fetchWatchlist, fetchWatchRules, runWatchAudit, saveWatchRule,
  type BrowseSet, type StoredWatchRule, type WatchAuditRun, type WatchRule, type WatchRulesResult, type WatchSnap, type WatchAuditSuggestion,
} from "../lib/api";
import { Spinner } from "../components/Spinner";

// Tools › Watchlist manager: rules for what belongs on the watchlist and
// the hunt list, audits that check every card of a set against them, and
// the suggestions to accept or reject (with a note). An AI auditor reviews
// each suggestion against the market numbers and your earlier notes; a
// rejected suggestion only comes back once the market has moved.

const usd = (c?: number) => (c == null ? "—" : c >= 10000 ? `$${Math.round(c / 100).toLocaleString()}` : `$${(c / 100).toFixed(2)}`);
const TARGET_LABEL: Record<string, string> = { raw_grade: "Raw to grade", raw_invest: "Raw to hold", psa_10: "PSA 10", cgc_10: "CGC 10", regrade: "PSA 9s (regrade)" };
const tl = (t: string) => TARGET_LABEL[t] ?? t;

function actionText(s: WatchAuditSuggestion): { text: string; cls: string } {
  switch (s.action) {
    case "add": return { text: `Watch${s.target ? ` as ${s.target.split(",").map(tl).join(" + ")}` : ""}`, cls: "border-emerald-700 text-emerald-200 bg-emerald-950/40" };
    case "remove": return { text: "Stop watching", cls: "border-rose-800 text-rose-200 bg-rose-950/40" };
    case "add_target": return { text: `Add target: ${tl(s.target ?? "")}`, cls: "border-emerald-800 text-emerald-200 bg-emerald-950/30" };
    case "remove_target": return { text: `Drop target: ${tl(s.target ?? "")}`, cls: "border-rose-900 text-rose-200 bg-rose-950/30" };
    case "hunt": return { text: "Hunt it", cls: "border-amber-700 text-amber-200 bg-amber-950/40" };
    case "unhunt": return { text: "Stop hunting", cls: "border-amber-900 text-amber-300/80 bg-gray-900" };
  }
}

function Score({ s, label }: { s?: number; label: string }) {
  if (s == null) return <span className="text-gray-600">{label} —</span>;
  const cls = s >= 70 ? "bg-green-900/60 text-green-300" : s >= 50 ? "bg-amber-900/50 text-amber-300" : "bg-gray-800 text-gray-400";
  return <span className={`px-1 rounded font-mono text-[11px] ${cls}`}>{label} {s}</span>;
}

function Snap({ s }: { s: WatchSnap }) {
  const ratio = s.raw_cents && s.psa9_cents ? s.psa9_cents / s.raw_cents : undefined;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-400">
      <span>{s.rarity}</span>
      <span>raw <span className="text-gray-200">{usd(s.raw_cents)}</span></span>
      <span>PSA 9 <span className="text-gray-200">{usd(s.psa9_cents)}</span>{ratio != null && <span className="text-gray-500"> ({ratio.toFixed(2)}× raw)</span>}</span>
      <span>PSA 10 <span className="text-gray-200">{usd(s.psa10_cents)}</span></span>
      <Score s={s.score_grade_psa} label="PSA" />
      <Score s={s.score_grade_cgc} label="CGC" />
    </div>
  );
}

const VERDICT: Record<string, [string, string]> = {
  agree: ["AI agrees", "text-emerald-300 border-emerald-800"],
  disagree: ["AI disagrees", "text-rose-300 border-rose-800"],
  unsure: ["AI unsure", "text-gray-300 border-gray-700"],
};

function SuggestionRow({ s, picked, onPick, onDecide, busy }: {
  s: WatchAuditSuggestion; picked: boolean; onPick: (v: boolean) => void; onDecide: (d: "accept" | "reject", note: string) => void; busy: boolean;
}) {
  const [note, setNote] = useState("");
  const a = actionText(s);
  return (
    <div className="flex gap-3 py-2 border-t border-gray-800">
      <input type="checkbox" checked={picked} onChange={(e) => onPick(e.target.checked)} className="mt-1" aria-label="Select" />
      {s.image_url ? <img src={s.image_url} alt="" className="w-10 h-14 object-cover rounded shrink-0" loading="lazy" /> : <div className="w-10 h-14 rounded bg-gray-800 shrink-0" />}
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/cards/${s.display_key}`} className="text-sm text-gray-100 hover:text-indigo-300">{s.name}</Link>
          <span className="text-xs text-gray-500">#{s.number}</span>
          <span className={`text-[11px] px-1.5 py-0.5 rounded border ${a.cls}`}>{a.text}</span>
          {s.ai_verdict && <span className={`text-[11px] px-1.5 py-0.5 rounded border ${VERDICT[s.ai_verdict][1]}`}>{VERDICT[s.ai_verdict][0]}</span>}
        </div>
        <div className="text-xs text-gray-300">Rule: {s.reason}</div>
        {s.ai_reason && <div className="text-xs text-gray-400">AI: {s.ai_reason}</div>}
        <Snap s={s.snapshot} />
        {s.prior && (
          <div className="text-[11px] text-amber-200/80">
            You {s.prior.status} this {s.prior.decided_at?.slice(0, 10)}{s.prior.note ? `: “${s.prior.note}”` : ""}. Back because the market moved
            (then raw {usd(s.prior.snapshot.raw_cents)}, PSA 9 {usd(s.prior.snapshot.psa9_cents)}, score {s.prior.snapshot.score_grade_psa ?? "—"}/{s.prior.snapshot.score_grade_cgc ?? "—"}).
          </div>
        )}
      </div>
      <div className="w-64 shrink-0 space-y-1">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (why), seen by the AI next time"
          className="w-full rounded border border-gray-700 bg-gray-900 px-2 py-1 text-xs text-gray-200" />
        <div className="flex gap-1">
          <button disabled={busy} onClick={() => onDecide("accept", note)}
            className="flex-1 px-2 py-1 rounded border border-emerald-800 text-emerald-200 text-xs hover:bg-emerald-950/60 disabled:opacity-40">Accept</button>
          <button disabled={busy} onClick={() => onDecide("reject", note)}
            className="flex-1 px-2 py-1 rounded border border-gray-700 text-gray-300 text-xs hover:bg-gray-800 disabled:opacity-40">Reject</button>
        </div>
      </div>
    </div>
  );
}

const AUDIT_AI_MAX = 5; // most AI review jobs one audit run queues

function AuditBar({ sets, onDone }: { sets: BrowseSet[]; onDone: () => void }) {
  const [codes, setCodes] = useState("");
  const [ai, setAi] = useState(false); // AI only when asked for
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const run = async (list: string[]) => {
    setMsg("");
    const total: Record<string, number> = {};
    // each chunk of 5 sets is one AI review job: say how many first, and cap it
    const chunks = Math.ceil(list.length / 5);
    let aiLeft = ai ? Math.min(chunks, AUDIT_AI_MAX) : 0;
    if (ai && !window.confirm(`AI review queues ${aiLeft} AI job${aiLeft === 1 ? "" : "s"} (one per 5 sets${chunks > AUDIT_AI_MAX ? `; capped at ${AUDIT_AI_MAX}, the other ${list.length - AUDIT_AI_MAX * 5} sets are audited without AI` : ""}). Go ahead?`)) return;
    let queued = 0;
    for (let i = 0; i < list.length; i += 5) {
      const chunk = list.slice(i, i + 5);
      setBusy(`Auditing ${chunk.join(", ")} (${Math.min(i + 5, list.length)} of ${list.length} sets)…`);
      try {
        const r = await runWatchAudit({ set_codes: chunk, ai: aiLeft > 0 });
        for (const [k, v] of Object.entries(r.audit.counts)) total[k] = (total[k] ?? 0) + v;
        if (r.audit.ai_job_id) { queued++; aiLeft--; }
        if (r.ai_error) { aiLeft = 0; setMsg(`${/limit/i.test(r.ai_error) ? "AI limit reached" : "AI review not queued"}: ${r.ai_error}. The audit itself ran; review the suggestions by hand.`); }
      } catch (e) {
        setMsg(`${chunk.join(", ")}: ${e instanceof Error ? e.message : String(e)}`);
        break;
      }
    }
    setBusy("");
    setMsg((m) => m || `${total.suggestions ?? 0} suggestions from ${total.cards ?? 0} cards` +
      (total.held_back ? ` · ${total.held_back} held back by your earlier rejections (market hasn't moved)` : "") +
      (queued ? ` · ${queued} AI review job${queued === 1 ? "" : "s"} queued` : ""));
    onDone();
  };
  const watched = async () => {
    setBusy("Finding the sets you watch…");
    try {
      const w = await fetchWatchlist(true);
      await run([...new Set(w.items.map((i) => i.set_code))]);
    } catch (e) {
      setBusy(""); setMsg(String(e));
    }
  };
  return (
    <div className="rounded border border-gray-800 bg-gray-950 p-3 space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-gray-300">Audit</span>
        <input list="wm-sets" value={codes} onChange={(e) => setCodes(e.target.value)} placeholder="set codes, e.g. 30th, 30thc, me2"
          className="w-64 rounded border border-gray-700 bg-gray-900 px-2 py-1 text-gray-200" />
        <datalist id="wm-sets">{sets.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</datalist>
        <button disabled={!!busy || !codes.trim()} onClick={() => run(codes.split(/[\s,]+/).map((c) => c.trim().toLowerCase()).filter(Boolean))}
          className="px-2 py-1 rounded border border-indigo-800 text-indigo-200 hover:bg-indigo-950/60 disabled:opacity-40">Run</button>
        <span className="text-gray-600">or</span>
        <button disabled={!!busy} onClick={watched}
          className="px-2 py-1 rounded border border-gray-700 text-gray-300 hover:bg-gray-800 disabled:opacity-40">Every set I watch</button>
        <label className="flex items-center gap-1 text-gray-400"><input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} /> AI review</label>
      </div>
      {busy && <div className="text-gray-400 flex items-center gap-2"><Spinner /> {busy}</div>}
      {msg && <div className="text-gray-300">{msg}</div>}
      <p className="text-gray-500">
        Checks every card of each set against its rules (Rules tab) and replaces that set&apos;s open suggestions. Adds come from the whole set,
        not just what you watch. A suggestion you rejected stays away until raw or PSA 9 moves 15%, a grading score moves 10, or PSA 9 crosses the ratio.
      </p>
    </div>
  );
}

function AuditSummary({ a }: { a: WatchAuditRun }) {
  const state = { none: "no AI review", queued: "AI review queued", running: "AI reviewing…", done: `AI reviewed (${a.ai_model ?? "AI"})`, failed: "AI review failed" }[a.ai_state];
  return (
    <div className="rounded border border-gray-800 bg-gray-950 p-3 text-xs space-y-1">
      <div className="flex flex-wrap gap-3 text-gray-400">
        <span className="text-gray-200">Audit {a.created_at.slice(0, 16).replace("T", " ")}</span>
        <span>{a.set_codes.join(", ")}</span>
        <span>{a.counts.suggestions ?? 0} suggestions · {a.counts.cards ?? 0} cards{a.counts.held_back ? ` · ${a.counts.held_back} held back` : ""}</span>
        <span className={a.ai_state === "failed" ? "text-rose-300" : a.ai_state === "done" ? "text-emerald-300" : "text-amber-300"}>{state}</span>
      </div>
      {a.ai_summary && <p className="text-gray-300">{a.ai_summary}</p>}
      {a.ai_error && <p className="text-rose-300">{a.ai_error}</p>}
    </div>
  );
}

function ReviewTab({ sets }: { sets: BrowseSet[] }) {
  const [data, setData] = useState<{ suggestions: WatchAuditSuggestion[]; audits: WatchAuditRun[] } | null>(null);
  const [err, setErr] = useState("");
  const [setF, setSetF] = useState("");
  const [actF, setActF] = useState("");
  const [aiF, setAiF] = useState("");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulkNote, setBulkNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { fetchWatchAudit("pending").then(setData).catch((e) => setErr(String(e))); }, []);
  useEffect(load, [load]);
  const reviewing = data?.audits.some((a) => a.ai_state === "queued" || a.ai_state === "running");
  useEffect(() => {
    if (!reviewing) return;
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [reviewing, load]);

  const rows = useMemo(() => (data?.suggestions ?? []).filter((s) =>
    (!setF || s.set_code === setF) && (!actF || s.action === actF) && (!aiF || (s.ai_verdict ?? "none") === aiF)), [data, setF, actF, aiF]);
  const bySet = useMemo(() => {
    const m = new Map<string, WatchAuditSuggestion[]>();
    for (const s of rows) m.set(s.set_code, [...(m.get(s.set_code) ?? []), s]);
    return [...m.entries()];
  }, [rows]);
  const setCodes = useMemo(() => [...new Set((data?.suggestions ?? []).map((s) => s.set_code))], [data]);

  const decide = async (ids: number[], d: "accept" | "reject", note: string) => {
    setBusy(true); setErr("");
    try {
      await decideWatchSuggestions(ids, d, note);
      setPicked(new Set());
      setBulkNote("");
      load();
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };
  const latest = data?.audits.filter((a) => a.ai_summary || a.ai_state !== "none").slice(0, 3) ?? [];

  return (
    <div className="space-y-3">
      <AuditBar sets={sets} onDone={load} />
      {latest.map((a) => <AuditSummary key={a.id} a={a} />)}
      {err && <p className="text-xs text-red-400">{err}</p>}
      {!data ? <Spinner /> : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select value={setF} onChange={(e) => setSetF(e.target.value)} className="rounded border border-gray-700 bg-gray-900 px-2 py-1 text-gray-200">
              <option value="">All sets ({data.suggestions.length})</option>
              {setCodes.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={actF} onChange={(e) => setActF(e.target.value)} className="rounded border border-gray-700 bg-gray-900 px-2 py-1 text-gray-200">
              <option value="">Every change</option>
              <option value="add">Watch</option><option value="remove">Stop watching</option>
              <option value="add_target">Add target</option><option value="remove_target">Drop target</option>
              <option value="hunt">Hunt</option><option value="unhunt">Stop hunting</option>
            </select>
            <select value={aiF} onChange={(e) => setAiF(e.target.value)} className="rounded border border-gray-700 bg-gray-900 px-2 py-1 text-gray-200">
              <option value="">Any AI verdict</option>
              <option value="agree">AI agrees</option><option value="disagree">AI disagrees</option>
              <option value="unsure">AI unsure</option><option value="none">Not reviewed</option>
            </select>
            <button onClick={() => setPicked(new Set(rows.map((r) => r.id)))} className="text-indigo-300 hover:text-indigo-200">select shown ({rows.length})</button>
            {picked.size > 0 && (
              <>
                <span className="text-gray-400">{picked.size} selected</span>
                <input value={bulkNote} onChange={(e) => setBulkNote(e.target.value)} placeholder="Note for all"
                  className="w-56 rounded border border-gray-700 bg-gray-900 px-2 py-1 text-gray-200" />
                <button disabled={busy} onClick={() => decide([...picked], "accept", bulkNote)}
                  className="px-2 py-1 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/60 disabled:opacity-40">Accept selected</button>
                <button disabled={busy} onClick={() => decide([...picked], "reject", bulkNote)}
                  className="px-2 py-1 rounded border border-gray-700 text-gray-300 hover:bg-gray-800 disabled:opacity-40">Reject selected</button>
                <button onClick={() => setPicked(new Set())} className="text-gray-500 hover:text-gray-300">clear</button>
              </>
            )}
          </div>
          {rows.length === 0 && <p className="text-sm text-gray-500">Nothing to review. Run an audit above.</p>}
          {bySet.map(([code, ss]) => (
            <section key={code} className="rounded border border-gray-800 bg-gray-950/60 px-3 pb-1">
              <h3 className="py-2 text-sm text-gray-200 flex items-center gap-2">
                <Link to={`/browse/${code}`} className="hover:text-indigo-300">{ss[0].set_name}</Link>
                <span className="text-xs text-gray-500">{code} · {ss.length}</span>
              </h3>
              {ss.map((s) => (
                <SuggestionRow key={s.id} s={s} busy={busy} picked={picked.has(s.id)}
                  onPick={(v) => setPicked((p) => { const n = new Set(p); if (v) n.add(s.id); else n.delete(s.id); return n; })}
                  onDecide={(d, note) => decide([s.id], d, note)} />
              ))}
            </section>
          ))}
        </>
      )}
    </div>
  );
}

const SCORE_PRESETS: [number, string][] = [[0, "any"], [50, "yellow+ (50)"], [70, "green (70)"]];

function RuleEditor({ r, rarities, onSaved }: { r: StoredWatchRule; rarities: { name: string; cards: number }[]; onSaved: () => void }) {
  const [d, setD] = useState<WatchRule>(r.rule);
  const [rq, setRq] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => setD(r.rule), [r]);
  const set = <K extends keyof WatchRule>(k: K, v: WatchRule[K]) => setD((x) => ({ ...x, [k]: v }));
  const shown = rarities.filter((x) => d.rarities.includes(x.name) || (rq ? x.name.toLowerCase().includes(rq.toLowerCase()) : x.cards >= 20)).slice(0, 40);
  const save = async () => {
    setBusy(true); setMsg("");
    try { await saveWatchRule(r.list, r.scope, d); setMsg("Saved"); onSaved(); } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!r.id) return;
    setBusy(true);
    try { await deleteWatchRule(r.id); onSaved(); } catch (e) { setMsg(String(e)); setBusy(false); }
  };
  const isWatch = r.list === "watch";
  return (
    <div className="rounded border border-gray-800 bg-gray-950 p-3 text-xs space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-sm text-gray-100">{isWatch ? "Watchlist" : "Hunt list"} · {r.scope === "*" ? "every set" : `set ${r.scope}`}</h3>
        {r.default && <span className="text-gray-500">built-in default (not saved yet)</span>}
        <label className="flex items-center gap-1 text-gray-300"><input type="checkbox" checked={d.enabled} onChange={(e) => set("enabled", e.target.checked)} /> on</label>
      </div>
      <div>
        <div className="text-gray-400 mb-1">Rarities {d.rarities.length === 0 && <span className="text-gray-500">(none ticked = any)</span>}</div>
        <input value={rq} onChange={(e) => setRq(e.target.value)} placeholder="find a rarity"
          className="mb-1 w-48 rounded border border-gray-700 bg-gray-900 px-2 py-0.5 text-gray-200" />
        <div className="flex flex-wrap gap-1">
          {shown.map((x) => {
            const on = d.rarities.includes(x.name);
            return (
              <button key={x.name} onClick={() => set("rarities", on ? d.rarities.filter((y) => y !== x.name) : [...d.rarities, x.name])}
                className={`px-1.5 py-0.5 rounded border ${on ? "border-indigo-600 bg-indigo-950/60 text-indigo-200" : "border-gray-800 text-gray-400 hover:border-gray-600"}`}>
                {x.name} <span className="text-gray-600">{x.cards}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1 text-gray-400">Grading score at least
          <select value={SCORE_PRESETS.some(([v]) => v === d.min_score) ? d.min_score : -1} onChange={(e) => +e.target.value >= 0 && set("min_score", +e.target.value)}
            className="rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200">
            {SCORE_PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            <option value={-1}>custom</option>
          </select>
          <input type="number" min={0} max={100} value={d.min_score} onChange={(e) => set("min_score", Math.max(0, Math.min(100, +e.target.value || 0)))}
            className="w-14 rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200" />
        </label>
        <label className="flex items-center gap-1 text-gray-400">by
          <select value={d.score_by} onChange={(e) => set("score_by", e.target.value as WatchRule["score_by"])} className="rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200">
            <option value="best">best of PSA / CGC</option><option value="psa">PSA</option><option value="cgc">CGC</option>
          </select>
        </label>
        <label className="flex items-center gap-1 text-gray-400">raw $
          <input type="number" min={0} value={d.min_raw_cents / 100 || ""} placeholder="min" onChange={(e) => set("min_raw_cents", Math.round((+e.target.value || 0) * 100))}
            className="w-16 rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200" />
          to
          <input type="number" min={0} value={d.max_raw_cents / 100 || ""} placeholder="max" onChange={(e) => set("max_raw_cents", Math.round((+e.target.value || 0) * 100))}
            className="w-16 rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200" />
        </label>
      </div>
      {isWatch && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-gray-400">Watch as</span>
          {["raw_grade", "raw_invest", "psa_10", "cgc_10"].map((t) => (
            <label key={t} className="flex items-center gap-1 text-gray-300">
              <input type="checkbox" checked={(d.targets ?? []).includes(t)}
                onChange={(e) => set("targets", e.target.checked ? [...(d.targets ?? []), t] : (d.targets ?? []).filter((x) => x !== t))} /> {tl(t)}
            </label>
          ))}
          <label className="flex items-center gap-1 text-gray-300">+ PSA 9s when PSA 9 ≤
            <input type="number" step={0.05} min={0} max={5} value={d.regrade_max_ratio ?? 0} onChange={(e) => set("regrade_max_ratio", +e.target.value || 0)}
              className="w-16 rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200" /> × raw <span className="text-gray-500">(0 = never)</span>
          </label>
        </div>
      )}
      <label className="block text-gray-400">Guidance for the AI auditor (your words: what you're after, exceptions, what to keep)
        <textarea value={d.guidance} rows={2} onChange={(e) => set("guidance", e.target.value)}
          className="mt-1 w-full rounded border border-gray-700 bg-gray-900 p-2 text-gray-200" />
      </label>
      <div className="flex items-center gap-2">
        <button disabled={busy} onClick={save} className="px-2 py-1 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/60 disabled:opacity-40">Save</button>
        {r.id > 0 && (
          <button disabled={busy} onClick={remove} className="px-2 py-1 rounded border border-gray-700 text-gray-400 hover:bg-gray-800 disabled:opacity-40">
            {r.scope === "*" ? "Reset to default" : "Delete override"}
          </button>
        )}
        {msg && <span className="text-gray-300">{msg}</span>}
      </div>
    </div>
  );
}

function RulesTab() {
  const [res, setRes] = useState<WatchRulesResult | null>(null);
  const [err, setErr] = useState("");
  const [newSet, setNewSet] = useState("");
  const [newList, setNewList] = useState<"watch" | "hunt">("watch");
  const load = useCallback(() => { fetchWatchRules().then(setRes).catch((e) => setErr(String(e))); }, []);
  useEffect(load, [load]);
  if (err) return <p className="text-xs text-red-400">{err}</p>;
  if (!res) return <Spinner />;
  const base = (l: string) => res.rules.find((r) => r.list === l && r.scope === "*")!;
  const addOverride = async () => {
    const code = newSet.trim().toLowerCase();
    if (!code) return;
    try { await saveWatchRule(newList, code, base(newList).rule); setNewSet(""); load(); } catch (e) { setErr(String(e)); }
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">
        One rule per list for every set, and per-set overrides that replace it for that set (for example the 30th Classic Collection, whose
        cards have no IR / SIR rarity). Hunted cards must also fit the watch rule.
      </p>
      {res.rules.map((r) => <RuleEditor key={`${r.list}-${r.scope}`} r={r} rarities={res.rarities} onSaved={load} />)}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-gray-400">Add a set override:</span>
        <select value={newList} onChange={(e) => setNewList(e.target.value as "watch" | "hunt")} className="rounded border border-gray-700 bg-gray-900 px-1 py-1 text-gray-200">
          <option value="watch">Watchlist</option><option value="hunt">Hunt list</option>
        </select>
        <input value={newSet} onChange={(e) => setNewSet(e.target.value)} placeholder="set code" className="w-28 rounded border border-gray-700 bg-gray-900 px-2 py-1 text-gray-200" />
        <button onClick={addOverride} className="px-2 py-1 rounded border border-indigo-800 text-indigo-200 hover:bg-indigo-950/60">Add (starts as a copy of every-set rule)</button>
      </div>
    </div>
  );
}

function HistoryTab() {
  const [rows, setRows] = useState<WatchAuditSuggestion[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { fetchWatchAudit("decided").then((r) => setRows(r.suggestions)).catch((e) => setErr(String(e))); }, []);
  if (err) return <p className="text-xs text-red-400">{err}</p>;
  if (!rows) return <Spinner />;
  if (rows.length === 0) return <p className="text-sm text-gray-500">No decisions yet.</p>;
  return (
    <table className="w-full text-xs">
      <thead className="text-gray-500 text-left"><tr>
        <th className="py-1 pr-2 font-medium">Decided</th><th className="py-1 px-2 font-medium">Card</th><th className="py-1 px-2 font-medium">Change</th>
        <th className="py-1 px-2 font-medium">You</th><th className="py-1 px-2 font-medium">AI</th><th className="py-1 pl-2 font-medium">Note</th>
      </tr></thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.id} className="border-t border-gray-800 align-top">
            <td className="py-1 pr-2 text-gray-500">{s.decided_at?.slice(0, 10)}</td>
            <td className="py-1 px-2"><Link to={`/cards/${s.display_key}`} className="text-gray-200 hover:text-indigo-300">{s.name}</Link> <span className="text-gray-500">{s.set_code} #{s.number}</span></td>
            <td className="py-1 px-2 text-gray-300">{actionText(s).text}</td>
            <td className={`py-1 px-2 ${s.status === "accepted" ? "text-emerald-300" : "text-gray-400"}`}>{s.status}</td>
            <td className="py-1 px-2 text-gray-400">{s.ai_verdict ?? "—"}</td>
            <td className="py-1 pl-2 text-gray-300">{s.note ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function WatchManagerPage() {
  const [tab, setTab] = useState<"review" | "rules" | "history">("review");
  const [sets, setSets] = useState<BrowseSet[]>([]);
  useEffect(() => { fetchTrackedSets().then((r) => setSets(r.sets)).catch(() => {}); }, []);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl text-gray-100">Watchlist manager</h1>
        <p className="text-sm text-gray-400">
          Rules for what belongs on the watchlist and the hunt list. An audit checks each set&apos;s cards against them; an AI auditor reviews
          each suggestion against the market and your earlier notes; you accept or reject. Nothing changes until you accept.
        </p>
      </div>
      <div className="flex gap-1 text-sm" role="tablist">
        {(["review", "rules", "history"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`px-3 py-1 rounded ${tab === t ? "bg-gray-800 text-white" : "text-gray-400 hover:text-gray-200"}`}>
            {{ review: "Review", rules: "Rules", history: "History" }[t]}
          </button>
        ))}
      </div>
      {tab === "review" && <ReviewTab sets={sets} />}
      {tab === "rules" && <RulesTab />}
      {tab === "history" && <HistoryTab />}
    </div>
  );
}
