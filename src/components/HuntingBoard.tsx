import { useEffect, useMemo, useState } from "react";
import { OutlineFilter, OutlineScope, outlineMatches, type OutlineFilterValue } from "./OutlineCheck";
import { aiRunOrder } from "../lib/rawFinds";
import { Link, useSearchParams } from "react-router-dom";
import { fetchHunting, huntTCGplayer, scanHunting, setHunting, type HitReview, type HuntingBoard as Board, type HuntingCopy } from "../lib/api";
import { Spinner, ErrorMsg } from "./Spinner";
import ActionCell, { ShowFilter, countShows, showOf, type Show } from "./ActionCell";
import GradeOddsBadge from "./GradeOddsBadge";
import AICheck from "./AICheck";
import { CheckCentering } from "./CheckCentering";
import { AIReady, CheckAll, ChainCheck } from "./BoardTools";
import { cardThumb } from "../lib/thumb";

// Hunting: watchlist cards being actively hunted (any game) and every live
// copy of them from any seller. Their eBay searches run first and their raw
// copies with a front and back photo are sent to the pre-grader first.

const usd = (c: number | null | undefined) => (c == null ? "—" : c >= 100000 ? `$${Math.round(c / 100).toLocaleString()}` : `$${(c / 100).toFixed(2)}`);
const SRC: Record<string, string> = { tcgplayer: "TCGplayer", ebay: "eBay sold median", pricecharting: "PriceCharting" };

// AI filter: where a copy is with the pre-grader's full AI check.
type AIFilter = "" | "done" | "clean" | "running" | "not";
const AI_DONE = new Set(["clean", "issues", "partial", "removed"]);
const AI_RUNNING = new Set(["waiting_pregrade", "sending", "queued", "paused", "checking"]);
function aiBucket(x: HuntingCopy): Exclude<AIFilter, "" | "clean"> {
  const st = x.grade_odds?.ai?.state;
  if (st && AI_DONE.has(st)) return "done";
  if (st && AI_RUNNING.has(st)) return "running";
  return "not";
}
const aiPass = (x: HuntingCopy, f: AIFilter) =>
  !f || (f === "clean" ? x.grade_odds?.ai?.state === "clean" : aiBucket(x) === f);
// Sources whose raw copies are pre-graded from their photos (TCGplayer: listings with photos).
type OddsSource = "ebay" | "tcgplayer";
const oddsSource = (x: HuntingCopy): x is HuntingCopy & { source: OddsSource } => x.source === "ebay" || x.source === "tcgplayer";
const gradableRaw = (x: HuntingCopy) => oddsSource(x) && x.grade_key === "raw" && x.image_count >= 2;

function endsIn(iso: string | null, now: number) {
  if (!iso) return "";
  const m = Math.round((new Date(iso).getTime() - now) / 60000);
  if (m < 60) return `${m}m`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${Math.round(m / 1440)}d`;
}

export default function HuntingBoard() {
  const [b, setB] = useState<Board | null>(null);
  const [err, setErr] = useState("");
  const [graded, setGraded] = useState(false);
  const [sp, setSp] = useSearchParams();
  const picked = useMemo(() => new Set((sp.get("hunt") ?? "").split(",").filter(Boolean)), [sp]);
  const setPicked = (next: Set<string>) => {
    const q = new URLSearchParams(sp);
    if (next.size) q.set("hunt", [...next].join(",")); else q.delete("hunt");
    setSp(q, { replace: true });
  };
  const toggle = (key: string) => { const n = new Set(picked); if (n.has(key)) n.delete(key); else n.add(key); setPicked(n); };
  const [ai, setAi] = useState<AIFilter>("");
  const [show, setShow] = useState<Show>("open");
  const [rv, setRv] = useState<Record<string, HitReview | undefined>>({});
  const [busy, setBusy] = useState("");
  const now = Date.now();

  const [outlineF, setOutlineF] = useState<OutlineFilterValue>("");
  const load = () => { setErr(""); fetchHunting(graded).then((x) => { setB(x); setRv({}); }).catch((e) => setErr(String(e))); };
  useEffect(load, [graded]);

  const reviewOf = (x: HuntingCopy) => (x.listing_id in rv ? rv[x.listing_id] : x.review);
  const byKey = useMemo(() => Object.fromEntries((b?.cards ?? []).map((c) => [c.display_key, c])), [b]);
  const aiDone = useMemo(() => {
    const m: Record<string, number> = {};
    for (const x of b?.copies ?? []) if (aiBucket(x) === "done") m[x.display_key] = (m[x.display_key] ?? 0) + 1;
    return m;
  }, [b]);
  const copies = useMemo(() => (b?.copies ?? []).filter((x) => picked.size === 0 || picked.has(x.display_key)), [b, picked]);
  const counts = useMemo(() => countShows(copies, reviewOf), [copies, rv]); // eslint-disable-line react-hooks/exhaustive-deps
  const byShow = copies.filter((x) => show === "all" || showOf(reviewOf(x)) === show);
  const aiCounts = useMemo(() => {
    const m = { done: 0, clean: 0, running: 0, not: 0 };
    for (const x of byShow) { m[aiBucket(x)]++; if (x.grade_odds?.ai?.state === "clean") m.clean++; }
    return m;
  }, [byShow]);
  const shown = byShow.filter((x) => aiPass(x, ai) && outlineMatches(x.grade_odds, outlineF));
  const idsOf = (src: OddsSource, f: (x: HuntingCopy) => boolean) => shown.filter((x) => x.source === src && gradableRaw(x) && f(x)).map((x) => x.listing_id);
  const toCheck = idsOf("ebay", (x) => !x.grade_odds), toCheckTCG = idsOf("tcgplayer", (x) => !x.grade_odds);
  const isReady = (x: HuntingCopy) => x.grade_odds?.ai?.state === "ready";
  const toAI = idsOf("ebay", (x) => aiBucket(x) === "not" && !isReady(x)), toAITCG = idsOf("tcgplayer", (x) => aiBucket(x) === "not" && !isReady(x));
  const readyAI = idsOf("ebay", isReady), readyTCG = idsOf("tcgplayer", isReady);

  const [scanMsg, setScanMsg] = useState("");
  const scanKeys = picked.size ? [...picked] : [];
  const scan = async () => {
    setBusy("scan"); setScanMsg("");
    try {
      const r = await scanHunting(scanKeys);
      const quota = r.buy_now.stopped_by === "quota" || r.auctions.stopped_by === "quota";
      setScanMsg(`Found ${r.buy_now.listings} Buy Now${r.buy_now.ended ? ` (${r.buy_now.ended} gone)` : ""} and ${r.auctions.auctions} auctions${r.auctions.ended ? ` (${r.auctions.ended} ended)` : ""}`
        + ` · ${r.buy_now.searched + r.auctions.searched} eBay searches${quota ? " · eBay daily limit hit, partial" : ""}`);
      load();
    } catch (e) { setScanMsg(`Scan failed: ${e instanceof Error ? e.message : String(e)}`); } finally { setBusy(""); }
  };

  const [tcgURL, setTcgURL] = useState("");
  const [tcgMsg, setTcgMsg] = useState("");
  const addTCG = async () => {
    setBusy("tcg"); setTcgMsg("");
    try {
      const r = await huntTCGplayer(tcgURL.trim());
      const t = r.tcgplayer;
      setTcgMsg(`Hunting ${r.name} (${r.display_key}) · ${t.listings} TCGplayer listings with photos${t.new ? `, ${t.new} new` : ""}`
        + (r.scan_error ? ` · read failed: ${r.scan_error}` : " · pre-grades start within ~15 min"));
      setTcgURL("");
      load();
    } catch (e) { setTcgMsg(`Failed: ${e instanceof Error ? e.message : String(e)}`); } finally { setBusy(""); }
  };

  const unhunt = async (key: string) => {
    setBusy(key);
    try { await setHunting([key], false); load(); } catch (e) { setErr(String(e)); } finally { setBusy(""); }
  };

  if (err) return <ErrorMsg msg={err} />;
  if (!b) return <Spinner />;
  return (
    <div className="space-y-4 text-xs">
      <p className="text-gray-400 max-w-4xl">
        Cards you&apos;re actively hunting, more than watching: every live copy from any seller, auctions by end time, then Buy Now cheapest
        against the raw market. Their eBay searches run first every time, and their raw copies with a front and back photo go to the
        pre-grader before anything else. TCGplayer listings with photos are read every 4 hours and each is pre-graded as one copy from its
        photos. Tick cards to see only their copies. Mark a card with <span className="text-amber-300">Hunt</span> on the Cards view.
      </p>
      {b.cards.length === 0 ? <p className="text-gray-500">Nothing hunted yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="text-gray-500 text-left">
              <tr>
                <th className="py-1 pr-1 w-5">
                  <input type="checkbox" title={picked.size ? "Show every card's copies" : "Tick every card"}
                    checked={picked.size > 0 && picked.size === b.cards.length}
                    ref={(el) => { if (el) el.indeterminate = picked.size > 0 && picked.size < b.cards.length; }}
                    onChange={() => setPicked(picked.size ? new Set() : new Set(b.cards.map((c) => c.display_key)))} />
                </th>
                <th className="py-1 pr-3 font-medium">Card</th>
                <th className="py-1 px-2 font-medium text-right">Raw</th>
                <th className="py-1 px-2 font-medium text-right">PSA 10</th>
                <th className="py-1 px-2 font-medium text-right">Live</th>
                <th className="py-1 px-2 font-medium text-right" title="Raw eBay copies with a front and back photo">Gradable</th>
                <th className="py-1 px-2 font-medium text-right" title="Sent to the pre-grader">Checked</th>
                <th className="py-1 px-2 font-medium text-right" title="Live copies the pre-grader's full AI check has finished">AI checked</th>
                <th className="py-1 px-2 font-medium text-right">Auctions</th>
                <th className="py-1 px-2 font-medium text-right">Ending 24h</th>
                <th className="py-1 pl-2" />
              </tr>
            </thead>
            <tbody>
              {b.cards.map((c) => (
                <tr key={c.display_key} className={`border-t border-gray-800 ${picked.has(c.display_key) ? "bg-indigo-950/40" : ""}`}>
                  <td className="py-1 pr-1"><input type="checkbox" checked={picked.has(c.display_key)} onChange={() => toggle(c.display_key)} /></td>
                  <td className="py-1 pr-3">
                    <button onClick={() => toggle(c.display_key)} className="flex items-center gap-2 text-left text-gray-200 hover:text-indigo-300">
                      {c.image_url && <img src={cardThumb(c.image_url)} alt="" className="h-8 w-6 object-cover rounded" loading="lazy" />}
                      <span>{c.name} <span className="text-gray-500">{c.set_code.toUpperCase()} {c.printed_number}</span></span>
                    </button>
                  </td>
                  <td className="py-1 px-2 text-right tabular-nums text-gray-300" title={c.raw_source ? SRC[c.raw_source] : "no price yet"}>
                    {usd(c.raw_cents)}{c.raw_source === "ebay" && <span className="text-gray-500"> eBay</span>}
                  </td>
                  <td className="py-1 px-2 text-right tabular-nums text-gray-300">{usd(c.psa10_cents)}</td>
                  <td className="py-1 px-2 text-right tabular-nums">{c.live}</td>
                  <td className="py-1 px-2 text-right tabular-nums">{c.gradable}</td>
                  <td className="py-1 px-2 text-right tabular-nums">{c.checked}</td>
                  <td className="py-1 px-2 text-right tabular-nums">{aiDone[c.display_key] ?? 0}</td>
                  <td className="py-1 px-2 text-right tabular-nums">{c.auctions}</td>
                  <td className={`py-1 px-2 text-right tabular-nums ${c.ending_24h ? "text-amber-300" : ""}`}>{c.ending_24h}</td>
                  <td className="py-1 pl-2 text-right whitespace-nowrap">
                    <Link to={`/cards/${encodeURIComponent(c.display_key)}`} className="text-indigo-300 hover:text-indigo-200">card</Link>
                    <button onClick={() => unhunt(c.display_key)} disabled={busy === c.display_key} className="ml-2 text-gray-500 hover:text-red-400 disabled:opacity-50">stop hunting</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (tcgURL.trim()) addTCG(); }}>
        <span className="text-gray-400">Hunt from a TCGplayer link</span>
        <input value={tcgURL} onChange={(e) => setTcgURL(e.target.value)} placeholder="https://www.tcgplayer.com/product/712939/…"
          className="w-96 max-w-full rounded border border-gray-700 bg-gray-950 px-2 py-1 text-gray-200 placeholder:text-gray-600" />
        <button type="submit" disabled={busy === "tcg" || !/tcgplayer\.com\/product\/\d+/.test(tcgURL)}
          title="Adds the product's card to the hunting list and reads its TCGplayer listings with photos now; each is pre-graded as one copy"
          className="px-2 py-1 rounded border border-sky-800 text-sky-200 hover:bg-sky-950/60 disabled:opacity-40">
          {busy === "tcg" ? "Reading TCGplayer…" : "Hunt + read photo listings"}
        </button>
        {tcgMsg && <span className="text-gray-400">{tcgMsg}</span>}
      </form>
      <div className="flex flex-wrap items-center gap-3">
        <ShowFilter show={show} setShow={setShow} counts={counts} />
        <label className="flex items-center gap-1 text-gray-400">
          <input type="checkbox" checked={graded} onChange={(e) => setGraded(e.target.checked)} /> include graded copies
        </label>
        <label className="flex items-center gap-1.5 text-gray-400">AI check
          <select value={ai} onChange={(e) => setAi(e.target.value as AIFilter)}
            className="rounded border border-gray-700 bg-gray-950 px-1 py-0.5 text-[11px] text-gray-200">
            <option value="">Any</option>
            <option value="done">AI checked ({aiCounts.done})</option>
            <option value="clean">AI validated clean ({aiCounts.clean})</option>
            <option value="running">AI in progress ({aiCounts.running})</option>
            <option value="not">Not AI checked ({aiCounts.not})</option>
          </select>
        </label>
        <button onClick={scan} disabled={busy === "scan" || scanKeys.length === 0 || scanKeys.length > 10}
          title={scanKeys.length === 0 ? "Tick up to 10 cards first" : scanKeys.length > 10 ? "Up to 10 cards a scan" : "Search eBay now for the ticked cards' Buy Nows and auctions: by name, by the number as printed (110a/167) and by champion + number"}
          className="px-2 py-1 rounded border border-amber-800 text-amber-200 hover:bg-amber-950/60 disabled:opacity-40">
          {busy === "scan" ? "Scanning eBay…" : `Scan eBay now${scanKeys.length ? ` (${scanKeys.length})` : ""}`}
        </button>
        {scanMsg && <span className="text-gray-400">{scanMsg}</span>}
        {picked.size > 0 && <button onClick={() => setPicked(new Set())} className="text-indigo-300 hover:text-indigo-200">all cards ({picked.size} ticked)</button>}
        {toCheck.length > 0 && <CheckAll listingIds={toCheck} />}
        <ChainCheck listingIds={toAI} />
        <AIReady listingIds={readyAI} />
        {toCheckTCG.length > 0 && <span className="text-sky-300/80">TCGplayer:</span>}
        {toCheckTCG.length > 0 && <CheckAll listingIds={toCheckTCG} source="tcgplayer" />}
        {toAITCG.length > 0 && <ChainCheck listingIds={toAITCG} source="tcgplayer" label="TCGplayer" compact />}
        <AIReady listingIds={readyTCG} source="tcgplayer" label="TCGplayer AI check ready" />
        <OutlineFilter value={outlineF} onChange={setOutlineF} />
        <OutlineScope ai label="Hunting" onDone={load} listings={aiRunOrder(shown.filter((x) => x.grade_odds), (x) => ({
          auction: x.marketplace === "auction", endsAt: x.ends_at, hunting: true, tier: x.tier, copyId: x.grade_odds?.copy_id, listingId: x.listing_id,
        })).map((x) => ({ source: x.source, listing_id: x.listing_id }))} />
        <span className="text-gray-500">{shown.length} copies{b.truncated ? " (capped)" : ""}</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="text-gray-500 text-left">
            <tr>
              <th className="py-1 pr-2 font-medium" />
              <th className="py-1 pr-3 font-medium">Copy</th>
              <th className="py-1 px-2 font-medium">Seller</th>
              <th className="py-1 px-2 font-medium text-right">Price + ship</th>
              <th className="py-1 px-2 font-medium text-right" title="All-in ÷ the card's raw market">Vs raw</th>
              <th className="py-1 px-2 font-medium">Ends</th>
              <th className="py-1 px-2 font-medium">Centering</th>
              <th className="py-1 pl-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => {
              const c = byKey[x.display_key];
              return (
                <tr key={x.source + x.listing_id} className="border-t border-gray-800 align-top">
                  <td className="py-1 pr-2">{x.image_url && <img src={x.image_url} alt="" className="h-12 w-9 object-cover rounded" loading="lazy" />}</td>
                  <td className="py-1 pr-3 max-w-md">
                    <div className="text-gray-300">{c ? `${c.name} ${c.printed_number}` : x.display_key}
                      {x.grade_key !== "raw" && <span className="ml-1 px-1 rounded border border-gray-700 text-[10px] text-gray-300">{x.grade_key}</span>}</div>
                    {x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="text-gray-500 hover:text-indigo-300 line-clamp-1">{x.title ?? x.listing_id}</a>
                      : <span className="text-gray-500">{x.title}</span>}
                  </td>
                  <td className="py-1 px-2 text-gray-400">{x.seller ?? x.source}
                    {x.source === "tcgplayer" && <span className="ml-1 px-1 rounded border border-sky-800 text-[10px] text-sky-300" title="TCGplayer listing with the seller's own photos">TCGplayer</span>}</td>
                  <td className="py-1 px-2 text-right tabular-nums text-gray-200 whitespace-nowrap">
                    {usd(x.price_cents)}{x.shipping_cents > 0 && <span className="text-gray-500"> + {usd(x.shipping_cents)}</span>}
                  </td>
                  <td className={`py-1 px-2 text-right tabular-nums ${x.vs_raw != null && x.vs_raw <= 0.9 ? "text-emerald-300" : x.vs_raw != null && x.vs_raw > 1.2 ? "text-rose-300" : "text-gray-300"}`}>
                    {x.vs_raw != null ? `${x.vs_raw.toFixed(2)}×` : "—"}
                  </td>
                  <td className="py-1 px-2 whitespace-nowrap text-gray-300">
                    {x.marketplace === "auction" ? <>{endsIn(x.ends_at, now)}{x.bid_count != null && <span className="text-gray-500"> · {x.bid_count} bids</span>}</> : <span className="text-gray-500">Buy Now</span>}
                  </td>
                  <td className="py-1 px-2">
                    {oddsSource(x) && x.grade_key === "raw"
                      ? x.grade_odds ? <GradeOddsBadge o={x.grade_odds} compact /> : <span className="inline-flex flex-wrap items-center gap-x-2"><CheckCentering listingId={x.listing_id} photos={x.image_count} source={x.source} />
                          {x.image_count >= 2 && <AICheck source={x.source} listingId={x.listing_id} />}</span>
                      : <span className="text-gray-700">—</span>}
                  </td>
                  <td className="py-1 pl-2">
                    {x.source === "ebay"
                      ? <ActionCell listingId={x.listing_id} displayKey={x.display_key} priceCents={x.price_cents} review={reviewOf(x)}
                          shown={{ all_in_cents: x.price_cents + x.shipping_cents, vs_raw: x.vs_raw ?? null }}
                          onChange={(v) => setRv((m) => ({ ...m, [x.listing_id]: v }))} />
                      : <span className="text-gray-700">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
