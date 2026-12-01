import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { fetchBigBox, postBigBoxSnapshot, rematchBigBox, type BigBoxItem, type BigBoxItemIn, type BigBoxSnapshot } from "../lib/api";
import { Spinner, ErrorMsg } from "../components/Spinner";
import { usd } from "./SealedTimingPage";

// Big-box stock (Micro Center first): the store's search page is read in your
// own browser by a bookmarklet (the store blocks automated reads), sent here,
// matched to the sealed catalog and priced against market.

const HERE = `${window.location.origin}${window.location.pathname}#/sealed/bigbox`;

// The bookmarklet: every /product/ tile on the page (name, id, price, visible
// text), the store, the page URL; then opens this page with them.
function bookmarklet(target: string): string {
  const src = `(()=>{const T=${JSON.stringify(target)};const by={};
document.querySelectorAll('a[href*="/product/"]').forEach(a=>{const m=a.href.match(/\\/product\\/(\\d+)/);if(!m)return;
const id=m[1];const tile=a.closest('li')||a.closest('[class*="product"]')||a.parentElement;
const nm=(a.dataset.name||a.getAttribute('title')||a.textContent||'').replace(/\\s+/g,' ').trim();
const o=by[id]||(by[id]={id,name:'',url:a.href.split('?')[0],price:0,text:''});if(nm.length>o.name.length)o.name=nm;
const pe=tile&&tile.querySelector('[itemprop="price"]');const pr=parseFloat((pe&&(pe.getAttribute('content')||pe.textContent)||a.dataset.price||'').replace(/[^0-9.]/g,''));
if(pr>0&&!o.price)o.price=pr;const tx=tile?tile.innerText.replace(/\\s+/g,' ').trim().slice(0,400):'';if(tx.length>o.text.length)o.text=tx;});
const items=Object.values(by).filter(o=>o.name.length>5);if(!items.length){alert('No products found on this page');return;}
const se=document.querySelector('#storeName,.storeName,[class*="store-name"],[class*="storeName"],[class*="selectedStore"]');
const ck=(document.cookie.match(/storeSelected=(\\d+)/)||[])[1]||'';
const p={r:'microcenter',s:((se&&se.textContent)||'').replace(/\\s+/g,' ').trim().slice(0,80)||ck,u:location.href,i:items};
window.open(T+'?d='+encodeURIComponent(JSON.stringify(p)),'_blank');})()`;
  return "javascript:" + encodeURIComponent(src.replace(/\n/g, ""));
}

const GAME: Record<string, string> = { pokemon: "Pokémon", mtg: "Magic", riftbound: "Riftbound" };
const pct = (v?: number) => (v == null ? "–" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(0)}%`);
const tone = (v?: number) => (v == null ? "text-gray-500" : v <= -0.2 ? "text-emerald-300 font-semibold" : v < 0 ? "text-emerald-200/80" : v > 0.1 ? "text-rose-300" : "text-gray-300");

type SortKey = "vs" | "name" | "stock";

function Snapshot({ s }: { s: BigBoxSnapshot }) {
  const [sort, setSort] = useState<SortKey>("vs");
  const [onlyStock, setOnlyStock] = useState(true);
  const [onlyMatched, setOnlyMatched] = useState(false);
  const items = useMemo(() => {
    const xs = s.items.filter((x) => (!onlyStock || x.stock == null || x.stock > 0) && (!onlyMatched || x.market_cents != null));
    const v = (x: BigBoxItem) => x.vs_market ?? 9;
    return xs.sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "stock" ? (b.stock ?? -1) - (a.stock ?? -1) : v(a) - v(b));
  }, [s.items, sort, onlyStock, onlyMatched]);
  const fire = s.items.filter((x) => x.firesale && (x.stock == null || x.stock > 0)).length;
  const under = s.items.filter((x) => x.vs_market != null && x.vs_market < 0 && (x.stock == null || x.stock > 0)).length;
  const sel = "rounded border border-gray-700 bg-gray-900 px-2 py-0.5";
  return (
    <section className="space-y-2">
      <h2 className="flex flex-wrap items-baseline gap-2 font-semibold">
        {GAME[s.game ?? ""] ?? "Mixed"} <span className="text-xs font-normal text-gray-400">{s.store || "store not read"} · {new Date(s.taken_at).toLocaleString()}
          {s.prev_taken_at && ` · vs ${new Date(s.prev_taken_at).toLocaleDateString()}`} · {s.items.length} products · {under} under market · <span className="text-emerald-300">{fire} firesale</span></span>
        {s.page_url && <a href={s.page_url} target="_blank" rel="noreferrer" className="text-xs font-normal text-indigo-300 hover:underline">open page</a>}
      </h2>
      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-400">
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={sel}>
          <option value="vs">most under market</option><option value="stock">most in stock</option><option value="name">name</option>
        </select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} /> in stock only</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={onlyMatched} onChange={(e) => setOnlyMatched(e.target.checked)} /> with a market price only</label>
      </div>
      <div className="overflow-x-auto rounded border border-gray-800">
        <table className="w-full text-xs">
          <thead className="text-left text-gray-400"><tr>
            <th className="px-3 py-1.5">Product</th>
            <th className="px-2 text-right">Price</th>
            <th className="px-2 text-right" title="TCGplayer's market price for the matched TCGplayer product, else the latest PriceCharting month">Market</th>
            <th className="px-2 text-right">vs market</th>
            <th className="px-2 text-right" title="vs the product's launch MSRP">vs MSRP</th>
            <th className="px-2 text-right">Stock</th>
            <th className="px-3 text-right" title="The same product in this store's snapshot before">Last time</th>
          </tr></thead>
          <tbody>{items.map((x) => (
            <tr key={x.sku} className={`border-t border-gray-800 ${x.firesale ? "bg-emerald-950/30" : ""}`}>
              <td className="px-3 py-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="text-gray-100 hover:underline">{x.name}</a> : <span className="text-gray-100">{x.name}</span>}
                  {x.firesale && <span className="rounded bg-emerald-800/60 px-1 text-[10px] text-emerald-200">firesale</span>}
                  {x.clearance && <span className="rounded bg-amber-900/60 px-1 text-[10px] text-amber-200">clearance</span>}
                  {x.open_box && <span className="rounded bg-gray-800 px-1 text-[10px] text-gray-300">open box</span>}
                  {x.new && <span className="rounded bg-sky-900/60 px-1 text-[10px] text-sky-200">new</span>}
                </div>
                <div className="text-[10px] text-gray-500">
                  {x.tcgplayer_product_id
                    ? <a href={`https://www.tcgplayer.com/product/${x.tcgplayer_product_id}`} target="_blank" rel="noreferrer" className="hover:text-indigo-300" title={`TCGplayer product ${x.tcgplayer_product_id}`}>TCGplayer: {x.tcgplayer_name}</a>
                    : x.product_name ? `${x.set_name} · ${x.product_name}` : "not matched"}
                </div>
              </td>
              <td className="px-2 text-right tabular-nums">{x.price_cents != null ? usd(x.price_cents) : "–"}{x.regular_cents && <div className="text-[10px] text-gray-500 line-through">{usd(x.regular_cents)}</div>}</td>
              <td className="px-2 text-right tabular-nums text-gray-300" title={[x.tcgplayer_market_cents != null && `TCGplayer market ${usd(x.tcgplayer_market_cents)}`, x.tcgplayer_low_cents != null && `TCGplayer low ${usd(x.tcgplayer_low_cents)}`, x.pricecharting_cents != null && `PriceCharting ${usd(x.pricecharting_cents)}`].filter(Boolean).join(" · ")}>
                {x.market_cents != null ? usd(x.market_cents) : "–"}
                {x.market_from && <div className="text-[10px] text-gray-500">{x.market_from === "tcgplayer" ? "TCGplayer" : "PriceCharting"}</div>}
              </td>
              <td className={`px-2 text-right tabular-nums ${tone(x.vs_market)}`}>{pct(x.vs_market)}</td>
              <td className="px-2 text-right tabular-nums text-gray-400" title={x.msrp_cents ? `MSRP ${usd(x.msrp_cents)}` : ""}>{pct(x.vs_msrp)}</td>
              <td className={`px-2 text-right ${x.stock === 0 ? "text-rose-400" : "text-gray-300"}`}>{x.stock != null ? (x.stock === 0 ? "sold out" : x.stock) : x.stock_text ?? "–"}</td>
              <td className="px-3 text-right text-gray-400">
                {x.prev_price_cents != null ? <span className={x.price_cents != null && x.price_cents < x.prev_price_cents ? "text-emerald-300" : x.price_cents != null && x.price_cents > x.prev_price_cents ? "text-rose-300" : ""}>{usd(x.prev_price_cents)}</span> : "–"}
                {x.prev_stock != null && x.stock != null && x.prev_stock !== x.stock && <div className="text-[10px]">stock {x.prev_stock} → {x.stock}</div>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

export default function BigBoxPage() {
  const loc = useLocation();
  const nav = useNavigate();
  const [snaps, setSnaps] = useState<BigBoxSnapshot[]>([]);
  const [method, setMethod] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const posting = useRef(false);

  const [retry, setRetry] = useState(0);
  const load = useCallback(() => fetchBigBox().then((r) => { setSnaps(r.snapshots); setMethod(r.method); }).catch((e) => setErr(String(e))).finally(() => setLoading(false)), []);

  // React won't render a javascript: href; set it on the element
  useEffect(() => { linkRef.current?.setAttribute("href", bookmarklet(HERE)); }, []);

  // arriving from the bookmarklet: ?d=<payload> (kept in sessionStorage until sent, so a sign-in doesn't lose it)
  useEffect(() => {
    const d = new URLSearchParams(loc.search).get("d");
    if (d) {
      try { sessionStorage.setItem("bigbox_pending", d); } catch { /* storage blocked */ }
      nav("/sealed/bigbox", { replace: true });
      return;
    }
    let pending: string | null = null;
    try { pending = sessionStorage.getItem("bigbox_pending"); } catch { /* storage blocked */ }
    if (!pending || posting.current) { load(); return; }
    posting.current = true;
    (async () => {
      try {
        const p = JSON.parse(pending) as { r: string; s: string; u: string; i: BigBoxItemIn[] };
        setMsg(`Sending ${p.i.length} products…`);
        const r = await postBigBoxSnapshot({ retailer: p.r, store: p.s, page_url: p.u, items: p.i });
        try { sessionStorage.removeItem("bigbox_pending"); } catch { /* storage blocked */ }
        setMsg(`Snapshot saved: ${r.items} products, ${r.tcgplayer_matched ?? 0} matched to TCGplayer, ${r.matched} to the catalog${r.game ? ` (${GAME[r.game] ?? r.game})` : ""}.`);
      } catch (e) {
        setErr(`Couldn't save the snapshot (${String(e)}). Sign in if needed, then press Send again.`);
      } finally {
        posting.current = false;
        load();
      }
    })();
  }, [loc.search, nav, load, retry]);

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 text-sm text-gray-200">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Big-box stock</h1>
        <span className="text-xs text-gray-500">Micro Center · read in your browser</span>
        {loading && <Spinner />}
      </header>
      <div className="max-w-3xl space-y-2 rounded border border-gray-800 bg-gray-900 p-3 text-xs text-gray-300">
        <p>Micro Center blocks automated reads, so this works from your browser:</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Drag this to your bookmarks bar: <a ref={linkRef} className="rounded bg-indigo-600 px-2 py-0.5 font-semibold text-white" onClick={(e) => e.preventDefault()}>Snapshot to tracker</a></li>
          <li>On microcenter.com, pick your store, open a search (Pokémon, Magic or Riftbound trading cards), set it to show the most items per page.</li>
          <li>Click the bookmark. This page opens, saves the snapshot and shows what&apos;s under market. Do each game; repeat any time for a fresh read (prices and stock are compared with the last one).</li>
        </ol>
      </div>
      {snaps.length > 0 && (
        <button className="rounded border border-gray-700 px-2 py-1 text-xs text-gray-300 hover:bg-gray-800" onClick={async () => {
          setMsg("Matching every item again (catalog + TCGplayer)…"); setErr("");
          try { const r = await rematchBigBox(); setMsg(`Re-matched ${r.items} items: ${r.tcgplayer_matched} to TCGplayer, ${r.catalog_matched} to the catalog.`); load(); }
          catch (e) { setErr(String(e)); }
        }} title="Match every stored item again: the catalog and TCGplayer, at today's TCGplayer market">Re-match all</button>
      )}
      {msg && <p className="text-xs text-emerald-300">{msg}</p>}
      {err && <ErrorMsg msg={err} />}
      {err && <button onClick={() => { setErr(""); setRetry((n) => n + 1); }} className="rounded bg-indigo-600 px-2 py-1 text-xs text-white">Send again</button>}
      {method && <p className="max-w-3xl text-[11px] text-gray-500">{method}</p>}
      {!loading && snaps.length === 0 && !err && <p className="text-gray-500">No snapshots yet.</p>}
      {snaps.map((s) => <Snapshot key={s.id} s={s} />)}
    </div>
  );
}
