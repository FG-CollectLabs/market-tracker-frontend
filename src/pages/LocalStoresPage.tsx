import { useCallback, useEffect, useMemo, useState } from "react";
import { addLocalStore, addShop, fetchLocalStores, updateLocalStore, type LocalStore } from "../lib/api";
import { Spinner, ErrorMsg } from "../components/Spinner";

// Organized-play stores near home (weekly from the Wizards locator), with what
// we learn about each by hand: player discounts, preorder terms, a priority.
// The aim: build a relationship with the stores that sell cheapest to regulars,
// above all for sets expected to spike.

const PRIORITY = ["–", "watch", "good", "top"];
const PRI_TONE = ["text-gray-500", "text-sky-300", "text-emerald-300", "text-amber-300"];
const GAMES: Record<string, string> = { pokemon: "Pokémon", mtg: "Magic", riftbound: "Riftbound" };
const PLAT_TONE: Record<string, string> = { shopify: "text-emerald-300", square: "text-sky-300", wix: "text-sky-300", woocommerce: "text-sky-300" };

function Row({ s, onSaved }: { s: LocalStore; onSaved: () => void }) {
  const [f, setF] = useState({ disc: s.op_discount ?? "", pre: s.preorder_note ?? "", note: s.note ?? "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const dirty = f.disc !== (s.op_discount ?? "") || f.pre !== (s.preorder_note ?? "") || f.note !== (s.note ?? "");
  const save = async (patch: Parameters<typeof updateLocalStore>[1]) => {
    setBusy(true); setErr("");
    try { await updateLocalStore(s.id, patch); onSaved(); } catch (e) { setErr(String(e)); } finally { setBusy(false); }
  };
  const toShops = async () => {
    if (!s.website) return;
    setBusy(true); setErr("");
    try {
      const games = s.op_games.filter((g) => g in GAMES);
      const r = await addShop(s.name, s.website, games.length ? games : ["pokemon", "mtg"]);
      await updateLocalStore(s.id, { shop_key: r.key });
      onSaved();
    } catch (e) { setErr(String(e)); } finally { setBusy(false); }
  };
  const inp = "w-full rounded border border-gray-700 bg-gray-950 px-1.5 py-0.5 text-xs text-gray-200";
  return (
    <tr className={`border-t border-gray-800 align-top ${s.hidden ? "opacity-40" : ""}`}>
      <td className="px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="text-gray-100">{s.name}</span>
          {s.is_premium && <span className="rounded bg-amber-900/50 px-1 text-[10px] text-amber-300" title="Wizards premium store">premium</span>}
        </div>
        <div className="text-[11px] text-gray-500">{s.address}</div>
        {s.website && <a href={s.website} target="_blank" rel="noreferrer" className="text-[11px] text-gray-500 hover:text-indigo-300">{s.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a>}
      </td>
      <td className="px-2 py-2 text-right whitespace-nowrap">{s.distance_mi != null ? `${s.distance_mi.toFixed(0)} mi` : "–"}</td>
      <td className="px-2 py-2">
        <div className="flex flex-col gap-0.5 text-[11px] text-gray-400">
          {Object.entries(GAMES).map(([g, l]) => (
            <label key={g} className="flex items-center gap-1">
              <input type="checkbox" checked={s.op_games.includes(g)} disabled={busy}
                onChange={(e) => save({ op_games: e.target.checked ? [...s.op_games, g] : s.op_games.filter((x) => x !== g) })} />{l}
              {!s.op_games.includes(g) && s.site_games?.includes(g) && (
                <span className="rounded bg-sky-900/50 px-1 text-[10px] text-sky-300" title="Its home page mentions organized play for this game: tick it once confirmed">site</span>
              )}
            </label>
          ))}
        </div>
      </td>
      <td className="px-2 py-2 text-xs">
        <div className={PLAT_TONE[s.platform ?? ""] ?? "text-gray-500"}>{s.platform ?? "–"}</div>
        {s.shop_key ? <div className="text-[11px] text-emerald-400" title="Read daily by the Shops reader: its stock shows on Deals">in Shops{s.shop_enabled === false ? " (off)" : ""}</div>
          : s.platform === "shopify" && <button disabled={busy} onClick={toShops} className="mt-0.5 rounded border border-emerald-700 px-1.5 text-[11px] text-emerald-300 hover:bg-emerald-900/40 disabled:opacity-30" title="Add its storefront to Shops: its stock and prices show on Deals daily">+ Shops</button>}
      </td>
      <td className="px-2 py-2">
        <select value={s.priority} disabled={busy} onChange={(e) => save({ priority: +e.target.value })}
          className={`rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-xs ${PRI_TONE[s.priority]}`}>
          {PRIORITY.map((p, i) => <option key={i} value={i}>{p}</option>)}
        </select>
      </td>
      <td className="px-2 py-2 min-w-[180px]"><input className={inp} placeholder="e.g. 10% off for league players" value={f.disc} onChange={(e) => setF({ ...f, disc: e.target.value })} /></td>
      <td className="px-2 py-2 min-w-[180px]"><input className={inp} placeholder="e.g. MSRP preorders, regulars first" value={f.pre} onChange={(e) => setF({ ...f, pre: e.target.value })} /></td>
      <td className="px-2 py-2 min-w-[160px]"><input className={inp} placeholder="note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></td>
      <td className="px-2 py-2 whitespace-nowrap">
        <button disabled={!dirty || busy} onClick={() => save({ op_discount: f.disc, preorder_note: f.pre, note: f.note })}
          className="rounded bg-indigo-600 px-2 py-0.5 text-xs text-white disabled:opacity-30">save</button>
        <button disabled={busy} onClick={() => save({ hidden: !s.hidden })} className="ml-1 text-[11px] text-gray-500 hover:text-gray-300">{s.hidden ? "unhide" : "hide"}</button>
        {err && <div className="text-[11px] text-rose-400">{err}</div>}
      </td>
    </tr>
  );
}

function AddStore({ onAdded }: { onAdded: () => void }) {
  const [f, setF] = useState({ name: "", website: "", address: "", mi: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const add = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await addLocalStore({ name: f.name, website: f.website || undefined, address: f.address || undefined, distance_mi: f.mi ? parseFloat(f.mi) : undefined });
      setMsg(`added (${r.platform})`); setF({ name: "", website: "", address: "", mi: "" }); onAdded();
    } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
  };
  const inp = "rounded border border-gray-700 bg-gray-900 px-2 py-1 text-xs";
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-gray-400">Add a store the locators miss:</span>
      <input className={`${inp} w-44`} placeholder="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <input className={`${inp} w-52`} placeholder="website" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
      <input className={`${inp} w-52`} placeholder="address" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
      <input className={`${inp} w-16`} placeholder="miles" value={f.mi} onChange={(e) => setF({ ...f, mi: e.target.value })} />
      <button disabled={busy || !f.name.trim()} onClick={add} className="rounded bg-indigo-600 px-2 py-1 text-white disabled:opacity-30">add</button>
      {msg && <span className="text-gray-400">{msg}</span>}
    </div>
  );
}

export default function LocalStoresPage() {
  const [rows, setRows] = useState<LocalStore[]>([]);
  const [last, setLast] = useState<string>();
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [plat, setPlat] = useState("");
  const [maxMi, setMaxMi] = useState(50);
  const [showHidden, setShowHidden] = useState(false);
  const [noChains, setNoChains] = useState(true);
  const [plays, setPlays] = useState("");

  const load = useCallback(() => {
    setErr("");
    return fetchLocalStores().then((r) => { setRows(r.stores); setLast(r.last_refresh); }).catch((e) => setErr(String(e))).finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const ql = q.toLowerCase();
    return rows.filter((s) => (showHidden || !s.hidden) && (!plat || s.platform === plat) && (s.distance_mi == null || s.distance_mi <= maxMi)
      && (!plays || s.op_games.includes(plays) || (s.site_games ?? []).includes(plays)) && (!noChains || !/gamestop|best buy|eb games|target|walmart/i.test(s.name))
      && (!ql || `${s.name} ${s.address ?? ""} ${s.op_discount ?? ""} ${s.note ?? ""}`.toLowerCase().includes(ql)));
  }, [rows, q, plat, maxMi, showHidden, noChains, plays]);
  const plats = useMemo(() => [...new Set(rows.map((s) => s.platform).filter(Boolean) as string[])].sort(), [rows]);
  const known = rows.filter((s) => s.op_discount).length;
  const sel = "rounded border border-gray-700 bg-gray-900 px-2 py-1";

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 text-sm text-gray-200">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Local stores</h1>
        <span className="text-xs text-gray-500">organized-play stores near home · Wizards locator, weekly{last ? ` · read ${new Date(last).toLocaleDateString()}` : ""}</span>
        {loading && <Spinner />}
      </header>
      <p className="max-w-3xl text-xs text-gray-400">
        Stores that run organized play are where player discounts and preorder allocation live. Note what each store offers regulars (discount, MSRP
        preorders, allocation on hot sets) and set a priority: the top ones are the relationships to build. Shopify stores can join Shops so their
        stock and prices show on Deals daily. {known > 0 && `${known} with a known discount.`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search" className={`${sel} w-48`} />
        <select value={plays} onChange={(e) => setPlays(e.target.value)} className={sel} title="Runs organized play for (locator, your ticks, or its site mentions it)"><option value="">plays any game</option>{Object.entries(GAMES).map(([g, l]) => <option key={g} value={g}>plays {l}</option>)}</select>
        <select value={plat} onChange={(e) => setPlat(e.target.value)} className={sel}><option value="">every platform</option>{plats.map((p) => <option key={p} value={p}>{p}</option>)}</select>
        <select value={maxMi} onChange={(e) => setMaxMi(+e.target.value)} className={sel}>{[10, 20, 30, 50, 100].map((m) => <option key={m} value={m}>within {m} mi</option>)}</select>
        <label className="flex items-center gap-1 text-xs text-gray-400"><input type="checkbox" checked={noChains} onChange={(e) => setNoChains(e.target.checked)} /> hide chains</label>
        <label className="flex items-center gap-1 text-xs text-gray-400"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> show hidden</label>
        <span className="text-xs text-gray-500">{shown.length} stores</span>
      </div>
      <AddStore onAdded={load} />
      {err && <ErrorMsg msg={err} />}
      {!loading && rows.length === 0 && !err && <p className="text-gray-500">No stores yet: the weekly local_stores job fills this in (or queue it from Automation).</p>}
      {shown.length > 0 && (
        <div className="overflow-x-auto rounded border border-gray-800">
          <table className="w-full">
            <thead className="text-left text-xs text-gray-400"><tr>
              <th className="px-3 py-2">Store</th>
              <th className="px-2 text-right">Distance</th>
              <th className="px-2" title="Games it runs organized play for (Magic from the Wizards locator; tick the others as you learn them)">Plays</th>
              <th className="px-2">Site</th>
              <th className="px-2">Priority</th>
              <th className="px-2">Player discount</th>
              <th className="px-2">Preorders / allocation</th>
              <th className="px-2">Note</th>
              <th className="px-2"></th>
            </tr></thead>
            <tbody>{shown.map((s) => <Row key={s.id} s={s} onSaved={load} />)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
