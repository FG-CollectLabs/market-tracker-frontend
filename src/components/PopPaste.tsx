import { useState } from "react";
import { pastePop, type PastePopResult } from "../lib/api";

// Paste a pop table: the automatic PSA / CGC pop readers are blocked, so you
// open the set's pop page in your own browser, copy it and paste it here.
// The whole page is fine (Ctrl+A, Ctrl+C): the copied HTML's tables are read
// straight from the clipboard, so long or odd tables don't need a careful
// drag-select. Preview shows what matched the catalog; Save stores it as the
// set's gem rates (the pricing's grade shares read them).

const slug = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const today = () => new Date().toISOString().slice(0, 10);

// cellText: a cell's text pieces joined with spaces. PSA's pop report
// stacks three counts in each grade cell (Grade, +, Q); textContent would run
// them together ("5300" for 53 / 0 / 0).
function cellText(c: Element): string {
  const parts: string[] = [];
  const walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = (n.textContent ?? "").replace(/\s+/g, " ").trim();
    if (t) parts.push(t);
  }
  return parts.join(" ");
}

// tablesToText: every <table> in copied HTML as tab-separated rows (what the
// backend parses), or "" when there's none.
function tablesToText(html: string): { text: string; tables: number; rows: number } {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const tables = Array.from(doc.querySelectorAll("table"));
  let rows = 0;
  const parts = tables.map((t) =>
    Array.from(t.querySelectorAll("tr")).map((tr) => {
      rows++;
      return Array.from(tr.querySelectorAll("th,td")).map(cellText).join("\t");
    }).join("\n"));
  return { text: parts.join("\n\n"), tables: tables.length, rows };
}

export default function PopPaste({ game, code, setName, psaUrl, cgcUrl, grader: initial = "psa", label = "Paste pop table" }: {
  game: string; code: string; setName?: string | null; psaUrl?: string | null; cgcUrl?: string | null; grader?: "psa" | "cgc"; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [grader, setGrader] = useState<"psa" | "cgc">(initial);
  const [text, setText] = useState("");
  const [asOf, setAsOf] = useState(today());
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [res, setRes] = useState<PastePopResult | null>(null);
  const [note, setNote] = useState("");

  // Pasting a copied page: use its tables (clean rows) over the browser's plain text.
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const html = e.clipboardData.getData("text/html");
    if (!html) { setNote(""); return; }
    const t = tablesToText(html);
    if (t.tables === 0) { setNote(""); return; }
    e.preventDefault();
    setText(t.text);
    setRes(null);
    setNote(`Read ${t.tables} table${t.tables === 1 ? "" : "s"} (${t.rows} rows) from the copied page.`);
  };

  const piUrl = setName ? `https://www.pokeinvest.io/pop-report/${slug(setName)}` : "https://www.pokeinvest.io/pop-report";
  const links = grader === "psa"
    ? [
        { href: psaUrl || "https://www.psacard.com/pop/tcg-cards", text: psaUrl ? "PSA pop report for this set" : "PSA pop report (find the set)" },
        { href: piUrl, text: setName ? `PokeInvest: ${setName} (guessed link; the index is /pop-report)` : "PokeInvest pop reports" },
      ]
    : [{ href: cgcUrl || "https://www.cgccards.com/population-report/", text: cgcUrl ? "CGC pop report for this set" : "CGC pop report (find the set)" }];

  const run = async (save: boolean) => {
    setBusy(true); setErr("");
    try {
      const r = await pastePop({ game, set_code: code, grader, as_of: asOf, source_url: source.trim() || undefined, text, save });
      setRes(r);
      if (save) setText("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const matched = res?.matched ?? [];
  const unmatched = res?.unmatched ?? [];

  return (
    <div className="inline-block">
      <button onClick={() => setOpen((v) => !v)}
        className="text-xs px-2 py-1 rounded border border-gray-700 text-gray-300 hover:border-indigo-500 hover:text-indigo-300 print:hidden"
        title="The automatic pop readers are blocked: open the pop page yourself, copy its table, paste it here">
        {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 overflow-auto print:hidden" onClick={() => setOpen(false)}>
        <div onClick={(e) => e.stopPropagation()}
          className="mt-10 w-[46rem] max-w-full rounded-lg border border-gray-700 bg-gray-950 p-4 text-xs text-gray-300 shadow-xl space-y-2 text-left">
          <div className="text-sm font-semibold text-gray-100">Paste a {grader.toUpperCase()} pop table{setName ? ` · ${setName}` : ""}</div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1 text-gray-400">Grader
              <select value={grader} onChange={(e) => { setGrader(e.target.value as "psa" | "cgc"); setRes(null); }}
                className="rounded border border-gray-700 bg-gray-900 px-1.5 py-0.5 text-gray-200">
                <option value="psa">PSA</option><option value="cgc">CGC</option>
              </select>
            </label>
            <label className="flex items-center gap-1 text-gray-400" title="The date the page says its pop is from (PokeInvest: “refreshed …”)">As of
              <input type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value)}
                className="rounded border border-gray-700 bg-gray-900 px-1 py-0.5 text-gray-200" />
            </label>
            <button onClick={() => setOpen(false)} className="ml-auto text-gray-500 hover:text-gray-300">close</button>
          </div>
          <ol className="list-decimal pl-4 space-y-0.5 text-gray-400">
            <li>Open the set's pop page:{" "}
              {links.map((l, i) => (
                <span key={l.href}>{i > 0 && " · "}<a href={l.href} target="_blank" rel="noreferrer" onClick={() => setSource(l.href)}
                  className="text-indigo-300 hover:text-indigo-200">{l.text}</a></span>
              ))}
            </li>
            <li>On that page press <b>Ctrl+A</b> (⌘A) then <b>Ctrl+C</b> (⌘C): the whole page is fine, its tables are picked out.
              {grader === "psa" && <span className="text-gray-500"> On PSA, first set the table to show all entries, or only the visible page is copied.</span>}</li>
            <li>Click in the box below and paste, then Preview, check the matches, and Save.</li>
          </ol>
          <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Page address (optional; kept as where this pop came from)"
            className="w-full rounded border border-gray-700 bg-gray-900 px-2 py-1 text-gray-200" />
          <textarea value={text} onChange={(e) => { setText(e.target.value); setRes(null); setNote(""); }} onPaste={onPaste} rows={9}
            placeholder="Paste the page (or just its table) here"
            className="w-full rounded border border-gray-700 bg-gray-900 px-2 py-1 font-mono text-[11px] text-gray-200" />
          <div className="flex items-center gap-2">
            <button onClick={() => run(false)} disabled={busy || !text.trim()}
              className="px-2 py-1 rounded border border-indigo-800 text-indigo-200 hover:bg-indigo-950/60 disabled:opacity-40">{busy ? "…" : "Preview"}</button>
            <button onClick={() => run(true)} disabled={busy || !text.trim() || !res || res.saved || matched.length === 0}
              title={!res ? "Preview first" : undefined}
              className="px-2 py-1 rounded border border-emerald-800 text-emerald-200 hover:bg-emerald-950/60 disabled:opacity-40">
              Save {matched.length ? `${matched.length} cards` : ""}
            </button>
            {note && <span className="text-gray-500">{note}</span>}
            {err && <span className="text-red-300">{err}</span>}
          </div>
          {res && (
            <div className="space-y-1.5">
              <div className={res.saved ? "text-emerald-300" : "text-gray-400"}>
                {res.saved ? `Saved: ${matched.length} cards (${res.rows_written} rows), ${res.grader.toUpperCase()} pop as of ${res.as_of}. Reload the page to see the new gem rates.`
                  : `${matched.length} of ${res.catalog_cards} catalog cards matched · ${unmatched.length} rows didn't · ${res.skipped_count ?? res.skipped_lines?.length ?? 0} other lines ignored`}
              </div>
              {res.smaller_than_stored > 0 && (
                <div className="text-amber-300">{res.smaller_than_stored} cards have a smaller pop than what's stored: pops only grow, so this page may be older, or count differently. Check before saving.</div>
              )}
              {matched.length > 0 && (
                <div className="max-h-56 overflow-auto rounded border border-gray-800">
                  <table className="w-full text-[11px]">
                    <thead className="text-gray-500 sticky top-0 bg-gray-950">
                      <tr><th className="text-left px-1.5 py-0.5 font-medium">Pasted</th><th className="text-left px-1.5 font-medium">Card</th>
                        <th className="text-right px-1.5 font-medium">Graded</th><th className="text-right px-1.5 font-medium">10s</th>
                        <th className="text-right px-1.5 font-medium">Gem rate</th><th className="text-right px-1.5 font-medium" title="What's stored now">Stored</th></tr>
                    </thead>
                    <tbody>
                      {matched.map((m) => (
                        <tr key={m.display_key} className="border-t border-gray-900">
                          <td className="px-1.5 py-0.5 text-gray-400">{m.name} #{m.number}</td>
                          <td className="px-1.5 text-gray-300" title={m.display_key}>{m.catalog_name}</td>
                          <td className="px-1.5 text-right tabular-nums">{m.total.toLocaleString()}</td>
                          <td className="px-1.5 text-right tabular-nums">{m.tens.toLocaleString()}</td>
                          <td className="px-1.5 text-right tabular-nums">{((m.tens / m.total) * 100).toFixed(1)}%</td>
                          <td className={`px-1.5 text-right tabular-nums ${m.stored_total != null && m.stored_total > m.total ? "text-amber-300" : "text-gray-500"}`}>
                            {m.stored_total != null ? `${m.stored_total.toLocaleString()} (${m.stored_week})` : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {unmatched.length > 0 && (
                <details className="text-gray-400">
                  <summary className="cursor-pointer text-amber-300/90">{unmatched.length} rows not matched (not saved: often cards from another set the page lumps in, like a reprint collection)</summary>
                  <ul className="mt-1 max-h-40 overflow-auto space-y-0.5">
                    {unmatched.map((u) => (
                      <li key={u.line}>{u.name} #{u.number}: <span className="text-gray-500">{u.why}
                        {u.candidates?.length ? ` (here: ${u.candidates.map((c) => c.name).join(", ")})` : ""}</span></li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
        </div>
      )}
    </div>
  );
}
