import { useEffect, useState } from "react";
import { boardAgeText, useBoardMeta } from "../lib/boardMeta";

// How old a board's data is ("Data 6 min old"), and "updating…" while the
// server rebuilds it behind the copy it served. Reload fetches it again.
export default function BoardAge({ path, onReload, className = "" }: { path: string; onReload?: () => void; className?: string }) {
  const meta = useBoardMeta(path);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!meta) return null;
  const built = meta.builtAt;
  return (
    <div className={`text-[11px] text-gray-500 print:hidden ${className}`}
      title={built ? `Built ${new Date(built).toLocaleString()}. Your own changes show at once; others appear after the next update.` : undefined}>
      {built ? <>Data {boardAgeText(built, now)}</> : <>Data just loaded</>}
      {meta.updating && <span className="ml-1 text-indigo-300">· updating…</span>}
      {onReload && (
        <button onClick={onReload} className="ml-2 text-indigo-300 hover:text-indigo-200">Reload</button>
      )}
    </div>
  );
}
