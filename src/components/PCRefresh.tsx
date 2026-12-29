import { useEffect, useState } from "react";
import { refreshPriceCharting, type PCRefreshResult, type PCRefreshRow, type SourceBlock } from "../lib/api";
import { activeBlock, blockFromError, blockMessage } from "../lib/sourceBlocks";
import { loadSourceBlocks } from "../lib/useSourceBlocks";

// Refresh a set's PriceCharting prices now (raw, PSA 9, PSA 10), for a set
// that moves faster than the weekly read: read its PriceCharting page in
// one click, or paste the page's table. Preview old vs new, then save as
// this week's PriceCharting prices; grading EV and the watchlist use them
// at once.

const usd = (c?: number) => (c == null ? "—" : c >= 10000 ? `$${Math.round(c / 100).toLocaleString()}` : `$${(c / 100).toFixed(2)}`);

function tablesToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out: string[] = [];
  doc.querySelectorAll("table tr").forEach((tr) => {
    const cells = Array.from(tr.querySelectorAll("th,td")).map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim());
    if (cells.some(Boolean)) out.push(cells.join("\t"));
  });
  return out.join("\n");
}

function Change({ now, old }: { now?: number; old?: number }) {
  if (now == null) return <span className="text-gray-600">—</span>;
  const d = old ? now / old - 1 : undefined;
  return (
    <span className="tabular-nums">
      {usd(now)}
      {d != null && Math.abs(d) >= 0.01 && (
        <span className={`ml-1 text-[10px] ${d > 0 ? "text-green-400" : "text-red-400"}`} title={`was ${usd(old)}`}>
          {d > 0 ? "+" : ""}{Math.round(d * 100)}%
        </span>
      )}
      {old == null && <span className="ml-1 text-[10px] text-sky-400">new</span>}
    </span>
  );
}

export default function PCRefresh({ game, code, pageUrl, label = "Refresh prices" }: { game: string; code: string; pageUrl?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [res, setRes] = useState<PCRefreshResult | null>(null);
  // PriceCharting backed off (it blocks us): shown when the dialog opens, and
  // when "Read from PriceCharting" comes back blocked.
  const [block, setBlock] = useState<SourceBlock | undefined>();

  useEffect(() => {
    if (!open) return;
    let live = true;
    loadSourceBlocks(true).then((bs) => live && setBlock(activeBlock(bs, "pricecharting")));
    return () => { live = false; };
  }, [open]);

  const run = async (save: boolean, fromText: boolean) => {
    setBusy(save ? "save" : fromText ? "paste" : "read"); setErr("");
    try {
      setRes(await refreshPriceCharting(code, { game, text: fromText ? text : "", save }));
      if (!fromText) setBlock(undefined); // read fine: not blocked any more
    }
    catch (e) {
      const b = blockFromError(e);
      if (b) setBlock(b);
      else setErr(e instanceof Error ? e.message : String(e));
    }
    finally { setBusy(""); }
  };
  const moved = (r: PCRefreshRow) => {
    const d = (n?: number, o?: number) => (n != null && o ? Math.abs(n / o - 1) : 0);
    return Math.max(d(r.raw_cents, r.old_raw_cents), d(r.psa10_cents, r.old_psa10_cents), d(r.psa9_cents, r.old_psa9_cents));
  };
  const rows = res ? [...res.matched].sort((a, b) => moved(b) - moved(a)) : [];
  const fromPaste = res?.source === "paste";

  return (
    <>
      <button onClick={() => setOpen(true)} title="Raw, PSA 9 and PSA 10 for the whole set from PriceCharting now"
        className="text-xs px-2 py-1 rounded border border-gray-700 text-gray-300 hover:border-indigo-500 hover:text-indigo-300 transition-colors">
        {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 overflow-auto print:hidden" onClick={() => setOpen(false)}>
          <div className="w-full max-w-4xl rounded border border-gray-700 bg-gray-950 p-4 text-xs text-gray-300 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm text-gray-100">Refresh PriceCharting prices · {code}</h3>
              <button onClick={() => setOpen(false)} className="text-gray-500 hover:text-gray-200">✕</button>
            </div>
            <p className="text-gray-400">
              Raw (Ungraded), PSA 9 (Grade 9) and PSA 10 for every card, stored as this week&apos;s PriceCharting prices so grading EV,
              the set&apos;s analytics and the watchlist use them right away. Preview first, then save.
            </p>
            {block && (
              <div className="rounded border border-amber-800 bg-amber-950/30 p-2 text-amber-200">
                <p>{blockMessage(block)}</p>
                <p className="text-amber-300/80">Reading the page is paused until then. Pasting the table below still works.</p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => run(false, false)} disabled={!!busy}
                className="px-2 py-1 rounded border border-indigo-800 text-indigo-200 hover:bg-indigo-950/60 disabled:opacity-40">
                {busy === "read" ? "Reading PriceCharting…" : "Read from PriceCharting"}
              </button>
              {pageUrl && <a href={pageUrl} target="_blank" rel="noreferrer" className="text-indigo-300 hover:text-indigo-200">open the page ↗</a>}
            </div>
            <details open={block ? true : undefined}>
              <summary className="cursor-pointer text-gray-400">Or paste the page (if reading fails)</summary>
              <p className="mt-1 text-gray-500">
                On the PriceCharting set page, scroll to the bottom so every card has loaded, then Ctrl+A, Ctrl+C and paste here.
              </p>
              <textarea value={text} rows={5} placeholder="Card · Ungraded · Grade 9 · PSA 10"
                onChange={(e) => setText(e.target.value)}
                onPaste={(e) => {
                  const html = e.clipboardData.getData("text/html");
                  if (html && html.includes("<table")) { e.preventDefault(); setText(tablesToText(html)); }
                }}
                className="mt-1 w-full rounded border border-gray-700 bg-gray-900 p-2 font-mono text-[11px] text-gray-200" />
              <button onClick={() => run(false, true)} disabled={!!busy || !text.trim()}
                className="mt-1 px-2 py-1 rounded border border-indigo-800 text-indigo-200 hover:bg-indigo-950/60 disabled:opacity-40">
                {busy === "paste" ? "…" : "Preview pasted table"}
              </button>
            </details>
            {err && <p className="text-red-400">{err}</p>}
            {res && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    {res.matched.length} of {res.cards} cards priced from {res.products} PriceCharting rows
                    {res.variants_skipped > 0 && <span className="text-gray-500"> · {res.variants_skipped} variants skipped</span>}
                  </span>
                  {res.saved
                    ? <span className="text-emerald-300">Saved {res.written} prices for the week of {res.week}</span>
                    : <button onClick={() => run(true, fromPaste)} disabled={!!busy || res.matched.length === 0}
                        className="px-2 py-1 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/60 disabled:opacity-40">
                        {busy === "save" ? "Saving…" : `Save ${res.matched.length} cards`}
                      </button>}
                </div>
                <div className="max-h-96 overflow-auto">
                  <table className="w-full">
                    <thead className="text-gray-500 text-left sticky top-0 bg-gray-950">
                      <tr>
                        <th className="py-1 pr-2 font-medium">Card</th>
                        <th className="py-1 px-2 font-medium">PriceCharting row</th>
                        <th className="py-1 px-2 font-medium text-right">Raw</th>
                        <th className="py-1 px-2 font-medium text-right">PSA 9</th>
                        <th className="py-1 px-2 font-medium text-right">PSA 10</th>
                        <th className="py-1 pl-2 font-medium">Stored</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.display_key} className="border-t border-gray-800">
                          <td className="py-1 pr-2 text-gray-200">{r.name} <span className="text-gray-500">{r.number}</span></td>
                          <td className="py-1 px-2 text-gray-500">{r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="hover:text-indigo-300">{r.pc_name}</a> : r.pc_name}</td>
                          <td className="py-1 px-2 text-right"><Change now={r.raw_cents} old={r.old_raw_cents} /></td>
                          <td className="py-1 px-2 text-right"><Change now={r.psa9_cents} old={r.old_psa9_cents} /></td>
                          <td className="py-1 px-2 text-right"><Change now={r.psa10_cents} old={r.old_psa10_cents} /></td>
                          <td className="py-1 pl-2 text-gray-500">{r.old_as_of ?? "never"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {res.missing.length > 0 && (
                  <p className="text-gray-500">No PriceCharting row for {res.missing.length} cards: {res.missing.slice(0, 12).join(", ")}{res.missing.length > 12 ? " …" : ""}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
