import { useEffect, useState } from "react";
import { fetchPISettings, savePISettings, type PISettings } from "../lib/api";

// The tracker's own switch and daily limit for photo inspection
// (collectibles-hq#49 R33), in copies a day. The pre-grader's own
// photo-inspection cap and app cap still apply; reused results cost nothing.
export default function PhotoInspectionSettings() {
  const [s, setS] = useState<PISettings | null>(null);
  const [cap, setCap] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => fetchPISettings().then((x) => { setS(x); setCap(String(x.daily_cap)); }, (e) => setErr(String(e)));
  useEffect(() => { void load(); }, []);
  const save = async (body: { paused?: boolean; daily_cap?: number }) => {
    setBusy(true); setErr("");
    try { await savePISettings(body); await load(); } catch (e) { setErr(String(e).replace(/^Error: /, "")); } finally { setBusy(false); }
  };
  if (!s) return err ? <p className="text-xs text-gray-500">Photo inspection: {err}</p> : null;
  const n = Number(cap);
  const capOK = cap.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 500;
  return (
    <section className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-gray-200">
          <input type="checkbox" checked={!s.paused} disabled={busy} onChange={(e) => save({ paused: !e.target.checked })} />
          Photo inspection on
        </label>
        <label className="flex items-center gap-1.5 text-gray-400">Daily limit
          <input type="number" min={0} max={500} value={cap} onChange={(e) => setCap(e.target.value)}
            className="w-20 bg-gray-950 border border-gray-700 rounded px-1.5 py-0.5 text-gray-200 font-mono text-right" /> copies
        </label>
        <button disabled={busy || !capOK || n === s.daily_cap} onClick={() => save({ daily_cap: n })}
          className="px-2 py-0.5 rounded border border-gray-700 text-gray-200 disabled:opacity-40">Save</button>
        {s.used_today != null && <span className="text-xs text-gray-500 tabular-nums">{s.used_today} used today · {s.left} left</span>}
      </div>
      <p className="text-xs text-gray-500">
        The Consigner board's Inspect photos button. Counted in copies sent to the AI; a reused result costs nothing.
        The pre-grader's own limits also apply{s.pregrader ? ` (photo inspection ${s.pregrader.used_today}/${s.pregrader.daily_cap} jobs, app ${s.pregrader.app_used_today}/${s.pregrader.app_cap}${s.pregrader.mode === "paused" ? ", paused there" : ""})` : ""}.
        {s.model ? ` Model: ${s.model} (set on the pre-grader).` : ""}
        {s.updated_by ? ` Last changed by ${s.updated_by}.` : ""}
      </p>
      {s.error && <p className="text-xs text-amber-300">{s.error}</p>}
      {err && <p className="text-xs text-red-400">{err}</p>}
    </section>
  );
}
