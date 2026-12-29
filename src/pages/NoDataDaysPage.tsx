import { useEffect, useState } from "react";
import { fetchNoDataDays, setNoDataDay, type NoDataList, type NoDataMark, type NoDataReason, type NoDataScope } from "../lib/api";
import {
  KNOWN_SOURCES, NOTE_MAX, REASON_LABEL, SCOPE_LABEL, SOURCE_RE,
  buildClear, buildSet, defaultRange, isNotSetUp, rangeError, utcToday,
} from "../lib/noDataMarks";
import { useSession } from "../lib/auth";
import { Spinner, ErrorMsg } from "../components/Spinner";

const inputCls = "rounded bg-gray-950 border border-gray-700 px-2 py-1 text-sm text-gray-200";
const btnCls = "rounded bg-indigo-600 px-3 py-1 text-sm text-white hover:bg-indigo-500 disabled:opacity-50";
const NOT_SET_UP = "The no-data table isn't set up yet, so days can't be listed or set. It needs a database update on the tracker.";

type Kind = "" | NoDataScope; // "" = both

// No-data days (collectibles-hq#154): the days a source had an outage or read
// false zeros, which history and the sales checks leave out. The daily check
// marks them; Phil can set or clear a day by hand here.
export default function NoDataDaysPage() {
  const session = useSession();
  const [source, setSource] = useState("fanatics");
  const [kind, setKind] = useState<Kind>("");
  const [range, setRange] = useState(() => defaultRange());
  const [list, setList] = useState<NoDataList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notSetUp, setNotSetUp] = useState(false);
  const [tick, setTick] = useState(0);
  const [saved, setSaved] = useState<string | null>(null);
  const [clearing, setClearing] = useState<NoDataMark | null>(null);

  const src = source.trim();
  const filterError = !SOURCE_RE.test(src) ? "Source: lowercase letters, digits and _" : rangeError(range.from, range.to);

  useEffect(() => {
    if (!session || filterError) return;
    let live = true;
    setList(null);
    setError(null);
    fetchNoDataDays({ source: src, scope: kind || undefined, from: range.from, to: range.to })
      .then((r) => {
        if (!live) return;
        setList(r);
        setNotSetUp(!r.available);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [session, src, kind, range.from, range.to, filterError, tick]);

  const done = (msg: string) => {
    setSaved(msg);
    setClearing(null);
    setTick((t) => t + 1);
  };
  // true when handled here (the table isn't set up); the form shows any other error
  const failed = (e: unknown) => {
    if (!isNotSetUp(e)) return false;
    setNotSetUp(true);
    return true;
  };

  return (
    <div className="space-y-4 max-w-5xl">
      <div>
        <h1 className="text-xl font-semibold text-white">No-data days</h1>
        <p className="text-sm text-gray-500 max-w-3xl">
          Days a source had an outage or read false zeros. They're left out of history and sales checks. The daily check marks them; you can
          set or clear a day by hand.
        </p>
      </div>
      {!session ? (
        <p className="text-sm text-gray-400">Sign in with Google to see and set no-data days.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3 text-xs text-gray-400">
            <label className="flex flex-col gap-1">
              Source
              <input list="no-data-sources" value={source} onChange={(e) => setSource(e.target.value)} className={`${inputCls} w-36`} />
              <datalist id="no-data-sources">{KNOWN_SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
            </label>
            <label className="flex flex-col gap-1">
              Kind
              <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={inputCls}>
                <option value="">Both</option>
                <option value="supply">{SCOPE_LABEL.supply}</option>
                <option value="sales">{SCOPE_LABEL.sales}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              From
              <input type="date" value={range.from} max={utcToday()} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className={inputCls} />
            </label>
            <label className="flex flex-col gap-1">
              To
              <input type="date" value={range.to} max={utcToday()} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className={inputCls} />
            </label>
            <span className="pb-1 text-gray-600">Days are UTC.</span>
          </div>

          {notSetUp ? (
            <p className="rounded border border-amber-800 bg-amber-950/40 px-3 py-2 text-sm text-amber-300">{NOT_SET_UP}</p>
          ) : (
            <>
              {filterError && <p className="text-sm text-amber-300">{filterError}</p>}
              {saved && <p className="text-sm text-green-400">{saved}</p>}
              {!filterError && error && <ErrorMsg msg={error} />}
              {!filterError && !error && !list && <Spinner />}
              {!filterError && list && (
                <MarksTable marks={list.marks} clearing={clearing} onClear={(m) => { setSaved(null); setClearing(m); }} />
              )}
              {clearing && (
                <ClearForm mark={clearing} onCancel={() => setClearing(null)} onDone={() => done("Saved. The day is cleared.")} onFail={failed} />
              )}
              <SetForm source={src} onDone={() => done("Saved. The day is marked no data.")} onFail={failed} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function MarksTable({ marks, clearing, onClear }: { marks: NoDataMark[]; clearing: NoDataMark | null; onClear: (m: NoDataMark) => void }) {
  if (marks.length === 0) return <p className="text-sm text-gray-500">No marked or cleared days in this range.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-800 bg-gray-900">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-gray-500">
          <tr>
            <th className="px-3 py-2 font-medium">Day</th>
            <th className="px-3 py-2 font-medium">Kind</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Reason</th>
            <th className="px-3 py-2 font-medium">Set by</th>
            <th className="px-3 py-2 font-medium">Note</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-800 text-gray-300">
          {marks.map((m) => {
            const picked = clearing?.day === m.day && clearing.scope === m.scope && clearing.source === m.source;
            return (
              <tr key={`${m.source}-${m.scope}-${m.day}`} className={picked ? "bg-gray-800/60" : undefined}>
                <td className="px-3 py-1.5 font-mono tabular-nums">{m.day}</td>
                <td className="px-3 py-1.5">{SCOPE_LABEL[m.scope] ?? m.scope}</td>
                <td className="px-3 py-1.5">{m.no_data ? <span className="text-amber-300">No data</span> : <span className="text-gray-400">Cleared</span>}</td>
                <td className="px-3 py-1.5">{m.reason ? REASON_LABEL[m.reason] ?? m.reason : "—"}</td>
                <td className="px-3 py-1.5 text-gray-400">{m.origin === "auto" ? "Automatic" : m.set_by || "By hand"}</td>
                <td className="px-3 py-1.5 text-gray-400 max-w-xs break-words">{m.note || "—"}</td>
                <td className="px-3 py-1.5 text-right">
                  {m.no_data && (
                    <button onClick={() => onClear(m)} className="text-xs text-indigo-300 hover:text-indigo-200">Clear…</button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function NoteField({ note, setNote, placeholder }: { note: string; setNote: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-gray-400">
      Note (required)
      <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} rows={2} placeholder={placeholder} className={`${inputCls} w-full`} />
      <span className="text-gray-600">{[...note].length} / {NOTE_MAX}</span>
    </label>
  );
}

function ClearForm({ mark, onCancel, onDone, onFail }: { mark: NoDataMark; onCancel: () => void; onDone: () => void; onFail: (e: unknown) => boolean }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = () => {
    const r = buildClear({ source: mark.source, scope: mark.scope, day: mark.day, note });
    if ("error" in r) return setErr(r.error);
    setBusy(true);
    setErr(null);
    setNoDataDay(r.body)
      .then(onDone)
      .catch((e: Error) => {
        if (!onFail(e)) setErr(e.message);
      })
      .finally(() => setBusy(false));
  };
  return (
    <section className="rounded-lg border border-gray-800 bg-gray-900 p-4 space-y-3">
      <h2 className="text-sm font-semibold text-gray-100">
        Clear {mark.day} ({SCOPE_LABEL[mark.scope]}, {mark.source})
      </h2>
      <p className="text-xs text-gray-500">The day counts as normal data again. The daily check won't mark it again.</p>
      <NoteField note={note} setNote={setNote} placeholder="Why the data for this day is fine" />
      {err && <p className="text-sm text-red-400">{err}</p>}
      <div className="flex gap-2">
        <button onClick={submit} disabled={busy} className={btnCls}>{busy ? "Saving…" : "Clear"}</button>
        <button onClick={onCancel} className="rounded px-3 py-1 text-sm text-gray-400 hover:text-gray-200">Cancel</button>
      </div>
    </section>
  );
}

function SetForm({ source: filterSource, onDone, onFail }: { source: string; onDone: () => void; onFail: (e: unknown) => boolean }) {
  const [source, setSource] = useState(filterSource);
  const [scope, setScope] = useState<NoDataScope>("sales");
  const [day, setDay] = useState("");
  const [reason, setReason] = useState<NoDataReason>("manual");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setSource(filterSource), [filterSource]);
  const submit = () => {
    const r = buildSet({ source, scope, day, reason, note });
    if ("error" in r) return setErr(r.error);
    setBusy(true);
    setErr(null);
    setNoDataDay(r.body)
      .then(() => {
        setNote("");
        onDone();
      })
      .catch((e: Error) => {
        if (!onFail(e)) setErr(e.message);
      })
      .finally(() => setBusy(false));
  };
  return (
    <section className="rounded-lg border border-gray-800 bg-gray-900 p-4 space-y-3">
      <h2 className="text-sm font-semibold text-gray-100">Mark a day as no data</h2>
      <div className="flex flex-wrap items-end gap-3 text-xs text-gray-400">
        <label className="flex flex-col gap-1">
          Source
          <input list="no-data-sources" value={source} onChange={(e) => setSource(e.target.value)} className={`${inputCls} w-36`} />
        </label>
        <label className="flex flex-col gap-1">
          Kind
          <select value={scope} onChange={(e) => setScope(e.target.value as NoDataScope)} className={inputCls}>
            <option value="sales">{SCOPE_LABEL.sales}</option>
            <option value="supply">{SCOPE_LABEL.supply}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Day (UTC)
          <input type="date" value={day} max={utcToday()} onChange={(e) => setDay(e.target.value)} className={inputCls} />
        </label>
        <label className="flex flex-col gap-1">
          Reason
          <select value={reason} onChange={(e) => setReason(e.target.value as NoDataReason)} className={inputCls}>
            {(Object.keys(REASON_LABEL) as NoDataReason[]).map((k) => <option key={k} value={k}>{REASON_LABEL[k]}</option>)}
          </select>
        </label>
      </div>
      <NoteField note={note} setNote={setNote} placeholder="What happened that day" />
      {err && <p className="text-sm text-red-400">{err}</p>}
      <button onClick={submit} disabled={busy} className={btnCls}>{busy ? "Saving…" : "Mark no data"}</button>
    </section>
  );
}
