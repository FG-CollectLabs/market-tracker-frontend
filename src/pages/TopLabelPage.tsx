import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  fetchTopLabelQueue, fetchTopLabelReport, saveTopLabel, topLabelCollect,
  type TLAnswer, type TLGroupCount, type TLReport, type TLSlab, type TLStats,
} from "../lib/api";
import { Spinner } from "../components/Spinner";

// Top-label centering: what centering BGS Black Labels (and centering 10
// subgrades), CGC Pristine, PCG Pristine and PSA 10s actually earn, from
// slab listing photos the pre-grader measured; the answer to FG's 48/52
// "contender" cut. Collect sends listings for measurement (no AI); Read
// labels is where BGS subgrades get typed in off the front photo.

const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2));
const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const ratio = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(1)}/${(100 - v).toFixed(1)}`);
const VERDICT: Record<string, [string, string]> = {
  too_loose: ["48/52 too loose", "text-amber-300"],
  about_right: ["48/52 about right", "text-emerald-300"],
  too_tight: ["48/52 too tight", "text-sky-300"],
  not_enough_data: ["not enough data", "text-gray-500"],
};
const DESIGN: Record<string, string> = { all: "All designs", bordered: "Bordered", full_art: "Full art" };
const ERA: Record<string, string> = { all: "All eras", pre_swsh: "Before Sword & Shield", swsh: "Sword & Shield", sv_on: "Scarlet & Violet on" };
const SUBS = [10, 9.5, 9, 8.5, 8, 7.5, 7];

export default function TopLabelPage() {
  const [tab, setTab] = useState<"answer" | "groups" | "labels" | "collect">("answer");
  const [rep, setRep] = useState<TLReport | null>(null);
  const [allOutlines, setAllOutlines] = useState(false);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    setErr("");
    fetchTopLabelReport(allOutlines).then(setRep).catch((e) => setErr(String(e)));
  }, [allOutlines]);
  useEffect(load, [load]);
  const title = (g: string) => rep?.group_titles[g] ?? g;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-white">Top-label centering</h1>
        <p className="text-sm text-gray-400 max-w-3xl">
          What centering actually earns the top labels (BGS Black Label and centering 10, CGC Pristine, PCG Pristine, PSA 10), measured by the
          pre-grader from slab listing photos, against FG's contender cut (every axis within 48/52). Worst axis: 52 = 52/48 on that side's worse axis.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(["answer", "groups", "labels", "collect"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-3 py-1 rounded border ${tab === t ? "border-indigo-600 bg-indigo-900/50 text-white" : "border-gray-700 text-gray-400 hover:text-gray-200"}`}>
            {{ answer: "Answer", groups: "By group", labels: "Read labels", collect: "Collect" }[t]}
          </button>
        ))}
        <label className="ml-3 flex items-center gap-1.5 text-xs text-gray-400" title="Doubted outlines (template mismatch, uncut, AI found it off) are left out unless ticked">
          <input type="checkbox" checked={allOutlines} onChange={(e) => setAllOutlines(e.target.checked)} /> include doubted outlines
        </label>
        {rep && <span className="text-xs text-gray-500">
          {rep.coverage.measured ?? 0} slabs measured{rep.coverage.with_a_doubted_side ? ` · ${rep.coverage.with_a_doubted_side} with a doubted side` : ""}
          {rep.coverage.bgs_subgrades_not_read ? ` · ${rep.coverage.bgs_subgrades_not_read} BGS labels not read` : ""}
        </span>}
      </div>
      {err && <p className="text-sm text-rose-400">{err}</p>}
      {tab === "collect" ? <Collect onSent={load} />
        : tab === "labels" ? <ReadLabels onSaved={load} />
        : !rep ? <Spinner />
        : tab === "answer" ? <Answer rep={rep} title={title} />
        : <Groups rep={rep} title={title} />}
      {rep && (tab === "answer" || tab === "groups") && (
        <details className="text-xs text-gray-500 max-w-4xl">
          <summary className="cursor-pointer text-gray-400">Method</summary>
          <ul className="list-disc pl-5 mt-1 space-y-0.5">{rep.method.map((m) => <li key={m}>{m}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

function Answer({ rep, title }: { rep: TLReport; title: (g: string) => string }) {
  const by = useMemo(() => {
    const m = new Map<string, TLAnswer[]>();
    for (const a of rep.answers) m.set(a.group, [...(m.get(a.group) ?? []), a]);
    return [...m.entries()];
  }, [rep]);
  const side = (needed: number | null, ci: number[] | undefined, verdict: string, n: number) => {
    const [label, tone] = VERDICT[verdict] ?? [verdict, "text-gray-400"];
    return (
      <td className="px-2 py-1 align-top">
        <div className="tabular-nums text-gray-100">{ratio(needed)}{ci && <span className="text-gray-500 text-[11px]"> ({ci[0].toFixed(1)}–{ci[1].toFixed(1)})</span>}</div>
        <div className={`text-[11px] ${tone}`}>{label} · n {n}</div>
      </td>
    );
  };
  return (
    <div className="space-y-5">
      <p className="text-xs text-gray-400 max-w-3xl">
        "Needed": the worst axis 3 in 4 of the group sit at or under (p75), with an 80% interval. Under 51.5 means 48/52 lets in copies the group rarely
        shows (too loose); over 52.5 means the group earns it off-centre more often than 48/52 allows (too tight). A verdict needs 15+ measured a side.
      </p>
      <table className="text-sm">
        <thead className="text-xs text-gray-400 text-left">
          <tr><th className="px-2 py-1">Group</th><th className="px-2 py-1">Design</th><th className="px-2 py-1">Front needed</th><th className="px-2 py-1">Back needed</th><th className="px-2 py-1">Confidence</th></tr>
        </thead>
        <tbody>
          {by.map(([g, rows]) => rows.map((a, i) => (
            <tr key={g + a.design} className={i === 0 ? "border-t border-gray-800" : ""}>
              <td className="px-2 py-1 align-top text-gray-200">{i === 0 ? title(g) : ""}</td>
              <td className="px-2 py-1 align-top text-gray-400">{DESIGN[a.design] ?? a.design}</td>
              {side(a.front_needed, a.front_needed_ci80, a.front_verdict, a.n_front)}
              {side(a.back_needed, a.back_needed_ci80, a.back_verdict, a.n_back)}
              <td className="px-2 py-1 align-top text-gray-300" title={a.why.join("\n")}>{a.confidence}</td>
            </tr>
          )))}
        </tbody>
      </table>
      <div>
        <h2 className="text-sm font-semibold text-gray-200">Where BGS centering 10 turns into 9.5</h2>
        <p className="text-xs text-gray-400">The worst-axis cut that best separates slabs with a centering subgrade of 10 from 9.5 (most 10s within, fewest 9.5s). Needs 10+ of each: read labels to fill it.</p>
        <table className="text-sm mt-1">
          <thead className="text-xs text-gray-400 text-left"><tr><th className="px-2 py-1">Design</th><th className="px-2 py-1">Side</th><th className="px-2 py-1">Cut</th><th className="px-2 py-1">10s within</th><th className="px-2 py-1">9.5s within</th><th className="px-2 py-1">n (10 / 9.5)</th><th /></tr></thead>
          <tbody>
            {rep.boundary.map((b) => (
              <tr key={b.design + b.side}>
                <td className="px-2 py-1 text-gray-300">{DESIGN[b.design]}</td><td className="px-2 py-1 text-gray-300">{b.side}</td>
                <td className="px-2 py-1 tabular-nums text-gray-100">{ratio(b.cut)}</td>
                <td className="px-2 py-1 tabular-nums">{pct(b.share_10_within)}</td><td className="px-2 py-1 tabular-nums">{pct(b.share_9_5_within)}</td>
                <td className="px-2 py-1 tabular-nums text-gray-400">{b.n_centering_10} / {b.n_centering_9_5}</td>
                <td className="px-2 py-1 text-xs text-gray-500">{b.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Groups({ rep, title }: { rep: TLReport; title: (g: string) => string }) {
  const [design, setDesign] = useState("all");
  const [era, setEra] = useState("all");
  const rows = rep.groups.filter((s) => s.design === design && s.era === era);
  const p = (x: TLStats["front_worst"]) => x ? `${fmt(x.p25)} · ${fmt(x.p50)} · ${fmt(x.p75)} · ${fmt(x.p90)}` : "—";
  const sel = "rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-gray-200";
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <select value={design} onChange={(e) => setDesign(e.target.value)} className={sel}>{Object.entries(DESIGN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={era} onChange={(e) => setEra(e.target.value)} className={sel}>{Object.entries(ERA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      <table className="text-sm">
        <thead className="text-xs text-gray-400 text-left">
          <tr>
            <th className="px-2 py-1">Group</th><th className="px-2 py-1">n</th>
            <th className="px-2 py-1" title="Worst axis: p25 · p50 · p75 · p90">Front worst (p25·50·75·90)</th>
            <th className="px-2 py-1">Back worst</th>
            <th className="px-2 py-1" title="Every axis within 48/52: front, back, both">Within 48/52 F · B · both</th>
            <th className="px-2 py-1">Within 48.5/51.5 F · B · both</th>
            <th className="px-2 py-1" title="Per axis within 48/52: front LR, front TB, back LR, back TB">Per axis 48/52</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.group} className="border-t border-gray-800">
              <td className="px-2 py-1 text-gray-200">{title(s.group)}</td>
              <td className="px-2 py-1 tabular-nums text-gray-400" title={`front ${s.n_front}, back ${s.n_back}, confirmed by a person ${s.n_confirmed}`}>{s.n}</td>
              <td className="px-2 py-1 tabular-nums">{p(s.front_worst)}</td>
              <td className="px-2 py-1 tabular-nums">{p(s.back_worst)}</td>
              <td className="px-2 py-1 tabular-nums">{pct(s.within_48_52.front)} · {pct(s.within_48_52.back)} · {pct(s.within_48_52.both)}</td>
              <td className="px-2 py-1 tabular-nums">{pct(s.within_48_5_51_5.front)} · {pct(s.within_48_5_51_5.back)} · {pct(s.within_48_5_51_5.both)}</td>
              <td className="px-2 py-1 tabular-nums text-gray-400">{pct(s.within_48_52.front_lr)} {pct(s.within_48_52.front_tb)} · {pct(s.within_48_52.back_lr)} {pct(s.within_48_52.back_tb)}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td className="px-2 py-2 text-gray-500" colSpan={7}>Nothing measured here yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function Collect({ onSent }: { onSent: () => void }) {
  const [counts, setCounts] = useState<{ groups: TLGroupCount[]; sending: number; per_click: number; auto_per_day: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const count = useCallback(() => { setMsg(""); topLabelCollect(true).then(setCounts).catch((e) => setMsg(String(e))); }, []);
  useEffect(count, [count]);
  const send = async () => {
    if (!counts || !window.confirm(`Send ${counts.sending} slab listings to the pre-grader's centering measurement? Programmatic only (no AI). Runs in the background, 4 at a time.`)) return;
    setBusy(true);
    try {
      const r = await topLabelCollect(false);
      setMsg(`Sending ${r.sending}: results land over the next hour or so.`);
      count();
      onSent();
    } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
  };
  if (!counts) return msg ? <p className="text-sm text-rose-400">{msg}</p> : <Spinner />;
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-gray-400 max-w-3xl">
        Slab listings the tracker already holds (eBay and Fanatics, live and ended, 2+ photos, Pokémon), sent to the pre-grader's slab measurement.
        Black Labels first, modern sets first; up to {counts.per_click} a click. New listings are added {counts.auto_per_day} a day automatically.
      </p>
      <table>
        <thead className="text-xs text-gray-400 text-left"><tr><th className="px-2 py-1">Group</th><th className="px-2 py-1">With photos</th><th className="px-2 py-1">Measured</th><th className="px-2 py-1">Cap</th><th className="px-2 py-1">This click</th></tr></thead>
        <tbody>
          {counts.groups.map((g) => (
            <tr key={g.group} className="border-t border-gray-800 tabular-nums">
              <td className="px-2 py-1 text-gray-200">{g.group}</td><td className="px-2 py-1">{g.eligible}</td><td className="px-2 py-1">{g.measured}</td>
              <td className="px-2 py-1 text-gray-400">{g.limit || "all"}</td><td className="px-2 py-1 text-indigo-200">{g.would_send}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button disabled={busy || counts.sending === 0} onClick={send}
        className="px-3 py-1 rounded border border-indigo-700 text-indigo-200 hover:bg-indigo-950/60 disabled:opacity-40">
        {busy ? "Sending…" : counts.sending ? `Send ${counts.sending} for measurement` : "Nothing left to send"}
      </button>
      {msg && <p className="text-xs text-gray-300">{msg}</p>}
    </div>
  );
}

function ReadLabels({ onSaved }: { onSaved: () => void }) {
  const [q, setQ] = useState<{ total: number; slabs: TLSlab[] } | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => { fetchTopLabelQueue().then(setQ).catch((e) => setErr(String(e))); }, []);
  useEffect(load, [load]);
  if (err) return <p className="text-sm text-rose-400">{err}</p>;
  if (!q) return <Spinner />;
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-400 max-w-3xl">
        BGS slabs measured whose label hasn't been read: type the label colour and the four subgrades printed on it (gold-label 10s first, then
        9.5s). Black Labels need nothing (all four are 10). {q.total} waiting; 30+ each of gold 10s and 9.5s is enough to start.
      </p>
      {q.slabs.length === 0 && <p className="text-sm text-gray-500">Nothing to read: collect more BGS slabs first.</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {q.slabs.map((s) => <LabelCard key={s.source + s.listing_id} s={s} onDone={() => { setQ((v) => v && { total: v.total - 1, slabs: v.slabs.filter((x) => x !== s) }); onSaved(); }} />)}
      </div>
    </div>
  );
}

function LabelCard({ s, onDone }: { s: TLSlab; onDone: () => void }) {
  const [label, setLabel] = useState(s.grade_key === "bgs-9.5" || s.grade_key.startsWith("bgs-10") ? "gold" : "silver");
  const [subs, setSubs] = useState<[number | null, number | null, number | null, number | null]>([null, null, null, null]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (unreadable = false) => {
    setBusy(true); setErr("");
    try {
      await saveTopLabel(unreadable ? { source: s.source, listing_id: s.listing_id, unreadable: true }
        : { source: s.source, listing_id: s.listing_id, label, centering: subs[0], corners: subs[1], edges: subs[2], surface: subs[3] });
      onDone();
    } catch (e) { setErr(String(e).replace(/^Error: /, "")); } finally { setBusy(false); }
  };
  const names = ["Centering", "Corners", "Edges", "Surface"];
  return (
    <div className="rounded border border-gray-800 bg-gray-900/50 p-2 text-xs space-y-1.5">
      <a href={s.front_image} target="_blank" rel="noreferrer" title="Open the full photo">
        <img src={s.front_image} alt="" loading="lazy" className="w-full h-72 object-contain object-top bg-black rounded" />
      </a>
      <div className="flex flex-wrap items-center gap-x-2 text-gray-300">
        <Link to={`/cards/${s.display_key}`} className="text-indigo-300 hover:text-indigo-200">{s.display_key}</Link>
        <span>{s.grade_key}</span>{s.cert && <span className="text-gray-500">cert {s.cert}</span>}
        <a href={s.url} target="_blank" rel="noreferrer" className="text-gray-500 hover:text-gray-300">listing ↗</a>
        {s.front && <span className="text-gray-500">front worst {s.front.worst.toFixed(1)}{s.front.outline === "doubted" ? " (doubted)" : ""}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <select value={label} onChange={(e) => setLabel(e.target.value)} className="rounded border border-gray-700 bg-gray-950 px-1 py-0.5 text-gray-200">
          <option value="black">black</option><option value="gold">gold</option><option value="silver">silver</option><option value="other">other</option>
        </select>
        {names.map((n, i) => (
          <select key={n} value={subs[i] ?? ""} title={n}
            onChange={(e) => setSubs((v) => { const c = [...v] as typeof v; c[i] = e.target.value === "" ? null : Number(e.target.value); return c; })}
            className="rounded border border-gray-700 bg-gray-950 px-1 py-0.5 text-gray-200">
            <option value="">{n}</option>{SUBS.map((v) => <option key={v} value={v}>{n.slice(0, 3)} {v}</option>)}
          </select>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button disabled={busy || (subs[0] == null && label !== "black")} onClick={() => save()}
          className="px-2 py-0.5 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/50 disabled:opacity-40">Save</button>
        <button disabled={busy} onClick={() => save(true)} className="text-gray-500 hover:text-gray-300" title="Label not legible in this photo">unreadable</button>
        {err && <span className="text-rose-400">{err}</span>}
      </div>
    </div>
  );
}
