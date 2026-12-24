import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { GAME_NAMES, jumpShortcut, nextIndex, searchPages, type Game, type JumpEntry } from "../lib/nav";

// Jump to…: type part of a page's name, group or hint and open it. Pages
// only (no card search). "/" or Ctrl/Cmd+K focuses it. On phones it's a
// button that opens the same box in a panel under the nav.

const TAG: Record<Game, string> = {
  pokemon: "bg-yellow-900/60 text-yellow-200",
  riftbound: "bg-sky-900/60 text-sky-200",
  mtg: "bg-orange-900/60 text-orange-200",
};

const wide = () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;

function Results({ results, sel, game, onPick, onHover }: {
  results: JumpEntry[]; sel: number; game: Game; onPick: (e: JumpEntry) => void; onHover: (n: number) => void;
}) {
  if (results.length === 0) return <div className="px-3 py-2 text-sm text-gray-500">No matching page</div>;
  return (
    <ul id="jump-results" role="listbox" className="py-1">
      {results.map((e, n) => (
        <li key={e.to} role="option" aria-selected={n === sel}
          onMouseDown={(ev) => { ev.preventDefault(); onPick(e); }} onMouseEnter={() => onHover(n)}
          className={`px-3 py-1.5 cursor-pointer ${n === sel ? "bg-gray-800" : "hover:bg-gray-800/60"}`}>
          <div className="flex items-center gap-2 text-sm text-gray-100">
            <span className="truncate">{e.name}</span>
            {e.game && e.game !== game && <span className={`shrink-0 rounded px-1 text-[10px] ${TAG[e.game]}`}>{GAME_NAMES[e.game]}</span>}
          </div>
          <div className="text-[11px] text-gray-500 truncate">{e.group}{e.section ? ` › ${e.section}` : ""}</div>
        </li>
      ))}
    </ul>
  );
}

export function JumpTo({ game }: { game: Game }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [focused, setFocused] = useState(false);
  const [phone, setPhone] = useState(false); // the phone panel is open
  const inline = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLInputElement>(null);
  const results = searchPages(q, game);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // A full-screen review overlay (WatchHits, OutlineCheck, …) has its own keys, some on "k": leave them alone.
      if (document.querySelector(".fixed.inset-0")) return;
      if (!jumpShortcut({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, target: e.target as HTMLElement | null })) return;
      e.preventDefault();
      if (wide()) inline.current?.focus();
      else setPhone(true);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => { if (phone) panel.current?.focus(); }, [phone]);

  const reset = () => { setQ(""); setSel(0); setPhone(false); };
  const open = (e: JumpEntry) => {
    reset();
    inline.current?.blur();
    navigate(e.to);
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => nextIndex(s, results.length, e.key === "ArrowDown" ? 1 : -1));
    } else if (e.key === "Enter") {
      const r = results[sel] ?? results[0];
      if (r) open(r);
    } else if (e.key === "Escape") {
      reset();
      e.currentTarget.blur();
    }
  };
  const input = (ref: React.RefObject<HTMLInputElement>, cls: string) => (
    <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      placeholder="Jump to…" aria-label="Jump to page" role="combobox" aria-expanded={q.trim() !== ""} aria-controls="jump-results" autoComplete="off" spellCheck={false}
      className={`rounded border border-gray-700 bg-gray-900 px-2 py-1 text-sm text-gray-100 placeholder:text-gray-500 focus:border-indigo-500 focus:outline-none ${cls}`} />
  );
  const list = <Results results={results} sel={sel} game={game} onPick={open} onHover={setSel} />;

  return (
    <>
      <div className="relative hidden md:block shrink-0">
        {input(inline, "w-44 pr-6")}
        {!focused && !q && <kbd className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 rounded border border-gray-700 px-1 text-[10px] text-gray-500">/</kbd>}
        {focused && q.trim() && (
          <div className="absolute right-0 top-full mt-1 w-80 max-h-[70vh] overflow-y-auto rounded-lg border border-gray-800 bg-gray-900 shadow-xl z-40">{list}</div>
        )}
      </div>
      <button onClick={() => setPhone(!phone)} aria-label="Jump to page" aria-expanded={phone}
        className="md:hidden shrink-0 rounded p-1 text-gray-400 hover:text-gray-200">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      </button>
      {phone && (
        <div className="md:hidden fixed inset-x-2 top-12 z-40 rounded-lg border border-gray-800 bg-gray-900 p-2 shadow-xl">
          {input(panel, "w-full")}
          {q.trim() && <div className="mt-1 max-h-[70vh] overflow-y-auto">{list}</div>}
        </div>
      )}
    </>
  );
}
