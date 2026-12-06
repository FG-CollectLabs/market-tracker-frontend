import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { fetchRbAutoWatch, saveRbAutoWatch, type RbAutoWatchReport, type RbAutoWatchRule } from "../lib/api";
import { Spinner } from "../components/Spinner";

// Riftbound buy-list rules: which cards are always on the watchlist. The
// backend applies them to the whole catalog every 30 minutes, so new sets
// join on import; a card you take off the watchlist stays off.

const usd = (c: number) => (c >= 100000 ? `$${Math.round(c / 100).toLocaleString()}` : `$${(c / 100).toFixed(2)}`);
const KINDS: [string, string][] = [
  ["overnumbered", "Overnumbered"], ["signature", "Signature"], ["promo", "Promo"], ["showcase", "Showcase"],
  ["special_art", "Special art"], ["ultimate", "Ultimate"], ["alt_art", "Every alt art"],
];
const STATUS: Record<string, [string, string]> = {
  watched: ["On watchlist", "text-emerald-300"],
  to_add: ["Adding", "text-amber-300"],
  removed: ["Taken off by you", "text-gray-500"],
  coming_off: ["Coming off (no longer matches)", "text-rose-300"],
};
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const textOf = (r: RbAutoWatchRule) => ({
  sets: r.champion_sets.join(", "), lines: r.alt_art_skin_lines.join(", "), exclude: r.exclude_words.join(", "),
  skip: (r.promo_skip_words ?? []).join(", "), plain: (r.plain_promo_sets ?? []).join(", "),
});

export default function RiftboundAutoWatchPage() {
  const [rep, setRep] = useState<RbAutoWatchReport | null>(null);
  const [draft, setDraft] = useState<RbAutoWatchRule | null>(null);
  const [text, setText] = useState({ sets: "", lines: "", exclude: "", skip: "", plain: "" });
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [ruleF, setRuleF] = useState("");
  const [statusF, setStatusF] = useState("");
  const [q, setQ] = useState("");

  const load = (r: RbAutoWatchReport) => {
    setRep(r);
    setDraft(r.rule);
    setText(textOf(r.rule));
  };
  useEffect(() => { fetchRbAutoWatch().then(load).catch((e) => setErr(String(e))); }, []);

  const save = async (rule: RbAutoWatchRule) => {
    setBusy(true); setErr(""); setMsg("");
    try {
      load(await saveRbAutoWatch(rule));
      setMsg("Saved and applied");
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };
  const fromDraft = (): RbAutoWatchRule | null =>
    draft && { ...draft, champion_sets: list(text.sets.toLowerCase()), alt_art_skin_lines: list(text.lines), exclude_words: list(text.exclude),
      promo_skip_words: list(text.skip), plain_promo_sets: list(text.plain.toLowerCase()) };

  const ruleGroup = (r: string) => (r.startsWith("alt art:") ? (r.endsWith("skins") ? "alt art: skins" : "alt art: skin line") : r);
  const cards = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rep?.cards ?? []).filter((c) =>
      (!ruleF || ruleGroup(c.rule) === ruleF) && (!statusF || c.status === statusF) &&
      (!t || c.name.toLowerCase().includes(t) || (c.champion ?? "").toLowerCase().includes(t)));
  }, [rep, ruleF, statusF, q]);

  const sel = "rounded border border-gray-700 bg-gray-950 px-1.5 py-0.5 text-xs text-gray-200";
  const lineSet = new Set((draft?.alt_art_skin_lines ?? []).map((l) => l.toLowerCase()));
  const lineOn = (l: string) => [...lineSet].some((w) => l.toLowerCase().startsWith(w));

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold text-white">Riftbound buy-list rules</h1>
        <p className="text-sm text-gray-400 max-w-4xl">
          Standing rules for which Riftbound cards are always on the <Link to="/rb/watchlist" className="text-indigo-300 hover:underline">watchlist</Link>.
          They run over the whole catalog every 30 minutes, so a new set&apos;s cards join as soon as it&apos;s imported. A card you take off the
          watchlist stays off; one the rules added comes off once it stops matching (not for a price dip, and not if you wrote a note on it). Champions and skin counts are League of Legends data (Community Dragon, chromas not counted), refreshed weekly.
        </p>
      </header>
      {err && <div className="text-sm text-rose-400">{err}</div>}
      {!rep || !draft ? <Spinner /> : (
        <>
          <section className="rounded-lg border border-gray-800 bg-gray-900 p-4 space-y-3 text-xs text-gray-300">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
              <span className="text-sm text-gray-100">Rules on</span>
            </label>
            <div>
              <div className="text-gray-500 mb-1">Every card of these kinds</div>
              <div className="flex flex-wrap gap-3">
                {KINDS.map(([k, label]) => (
                  <label key={k} className="flex items-center gap-1">
                    <input type="checkbox" checked={draft.kinds.includes(k)}
                      onChange={(e) => setDraft({ ...draft, kinds: e.target.checked ? [...draft.kinds, k] : draft.kinds.filter((x) => x !== k) })} />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <div className="text-gray-500">Champion-only sets (full-art promo sets: only LoL champions&apos; cards, any kind)</div>
                <input value={text.sets} onChange={(e) => setText({ ...text, sets: e.target.value })} className={`${sel} w-full`} placeholder="rxk/da, sgn" />
              </label>
              <label className="space-y-1">
                <div className="text-gray-500">Alt arts of champions with at least this many LoL skins (0 = off)</div>
                <input type="number" min={0} value={draft.alt_art_min_skins}
                  onChange={(e) => setDraft({ ...draft, alt_art_min_skins: Math.max(0, Number(e.target.value) || 0) })} className={`${sel} w-24`} />
              </label>
              <label className="space-y-1">
                <div className="text-gray-500">…or with a skin in one of these lines (&quot;Star Guardian&quot; covers every season)</div>
                <input value={text.lines} onChange={(e) => setText({ ...text, lines: e.target.value })} className={`${sel} w-full`} placeholder="Crystal Rose, K/DA" />
              </label>
              <label className="space-y-1">
                <div className="text-gray-500">Skip cards under this TCGplayer market (unpriced kept; each watched card costs eBay auction searches)</div>
                <span className="flex items-center gap-1">$
                  <input type="number" min={0} step={1} value={draft.min_market_cents / 100}
                    onChange={(e) => setDraft({ ...draft, min_market_cents: Math.max(0, Math.round((Number(e.target.value) || 0) * 100)) })} className={`${sel} w-24`} />
                </span>
              </label>
              <label className="space-y-1">
                <div className="text-gray-500">Leave out names with these words (tokens are always left out)</div>
                <input value={text.exclude} onChange={(e) => setText({ ...text, exclude: e.target.value })} className={`${sel} w-full`} placeholder="Oversized" />
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={draft.champions_only ?? true} onChange={(e) => setDraft({ ...draft, champions_only: e.target.checked })} className="mt-0.5" />
                <span className="text-gray-300">League of Legends champions only<span className="block text-gray-500">Legends and champion units, in every rule: seals, runes, poros, gear and spells stay off</span></span>
              </label>
              <label className="space-y-1">
                <div className="text-gray-500">Skip promos with these words (tournament prizes)</div>
                <input value={text.skip} onChange={(e) => setText({ ...text, skip: e.target.value })} className={`${sel} w-full`} placeholder="Metal, Prize Wall, Best Of, Top 8" />
              </label>
              <label className="space-y-1">
                <div className="text-gray-500">Promo sets where plain-number cards stay off (event-pack and prerelease foils; lettered Nexus Night chase cards like GG EZ Teemo 197b stay on)</div>
                <input value={text.plain} onChange={(e) => setText({ ...text, plain: e.target.value })} className={`${sel} w-full`} placeholder="opp" />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button onClick={() => { const r = fromDraft(); if (r) save(r); }} disabled={busy}
                className="rounded bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40">
                {busy ? "Saving…" : "Save and apply"}
              </button>
              <button onClick={() => { setDraft(rep.default_rule); setText(textOf(rep.default_rule)); }}
                className="text-gray-400 hover:text-gray-200">Reset to defaults</button>
              {msg && <span className="text-emerald-300">{msg}</span>}
              {rep.updated_by && <span className="text-gray-500">last saved by {rep.updated_by}</span>}
              {!rep.lol_fetched_at && <span className="text-amber-300">No LoL champion data yet: champion-only sets and alt-art rules are skipped</span>}
            </div>
          </section>

          <section className="space-y-2">
            <div className="flex flex-wrap items-center gap-3 text-xs text-gray-400">
              <h2 className="text-sm font-semibold text-gray-100">Cards the rules match ({rep.cards.length})</h2>
              {Object.entries(STATUS).map(([k, [label, cls]]) => (
                <button key={k} onClick={() => setStatusF(statusF === k ? "" : k)}
                  className={`${cls} ${statusF === k ? "underline" : ""}`}>{label} {rep.counts[k] ?? 0}</button>
              ))}
              <select value={ruleF} onChange={(e) => setRuleF(e.target.value)} className={sel}>
                <option value="">Every rule</option>
                {Object.entries(rep.by_rule).sort((a, b) => b[1] - a[1]).map(([r, n]) => <option key={r} value={r}>{r} ({n})</option>)}
              </select>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a card or champion" className={`${sel} w-48`} />
            </div>
            <div className="overflow-x-auto rounded-lg border border-gray-800 bg-gray-900 max-h-[32rem]">
              <table className="w-full text-xs">
                <thead className="text-gray-500 text-left sticky top-0 bg-gray-900">
                  <tr>
                    <th className="py-2 px-3 font-medium">Card</th>
                    <th className="py-2 px-2 font-medium">Set</th>
                    <th className="py-2 px-2 font-medium text-right">Market</th>
                    <th className="py-2 px-2 font-medium">Why</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {cards.map((c) => (
                    <tr key={c.display_key} className="border-t border-gray-800">
                      <td className="py-1 px-3">
                        <Link to={`/cards/${c.display_key}`} className="flex items-center gap-2 text-gray-100 hover:text-indigo-300">
                          {c.image_url && <img src={c.image_url} alt="" loading="lazy" className="h-8 w-6 object-cover rounded-sm" />}
                          <span>{c.name}</span>
                        </Link>
                      </td>
                      <td className="py-1 px-2 whitespace-nowrap text-gray-400">{c.set_code.toUpperCase()} {c.printed_number}</td>
                      <td className="py-1 px-2 text-right tabular-nums text-gray-200">{c.market_cents != null ? usd(c.market_cents) : "–"}</td>
                      <td className="py-1 px-2 text-gray-400">{c.rule}</td>
                      <td className={`py-1 px-3 whitespace-nowrap ${STATUS[c.status]?.[1] ?? ""}`}>{STATUS[c.status]?.[0] ?? c.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {rep.champions && rep.champions.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-gray-100">Champions in Riftbound by LoL skins</h2>
              <p className="text-xs text-gray-500">Green: its alt arts are on the buy list. Highlighted lines are the ones in your rule.</p>
              <div className="overflow-x-auto rounded-lg border border-gray-800 bg-gray-900 max-h-[28rem]">
                <table className="w-full text-xs">
                  <thead className="text-gray-500 text-left sticky top-0 bg-gray-900">
                    <tr>
                      <th className="py-2 px-3 font-medium">Champion</th>
                      <th className="py-2 px-2 font-medium text-right">Skins</th>
                      <th className="py-2 px-2 font-medium text-right" title="Riftbound cards past base rarity">Cards</th>
                      <th className="py-2 px-3 font-medium">Skin lines</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rep.champions.map((c) => (
                      <tr key={c.name} className="border-t border-gray-800 align-top">
                        <td className={`py-1 px-3 whitespace-nowrap ${c.alt_arts ? "text-emerald-300" : "text-gray-300"}`}>{c.name}</td>
                        <td className="py-1 px-2 text-right tabular-nums text-gray-200">{c.skins}</td>
                        <td className="py-1 px-2 text-right tabular-nums text-gray-400">{c.cards}</td>
                        <td className="py-1 px-3 text-gray-500">
                          {c.lines.map((l, i) => (
                            <span key={l} className={lineOn(l) ? "text-indigo-300" : ""}>{l}{i < c.lines.length - 1 ? " · " : ""}</span>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
