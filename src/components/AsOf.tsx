import type { ReactNode } from "react";
import type { BlockSource } from "../lib/api";
import { FRESH_TEXT, ago, freshness, isStale, shortDate } from "../lib/freshness";
import { staleBlockNote } from "../lib/sourceBlocks";
import { useSourceBlocks } from "../lib/useSourceBlocks";

// Wraps a value with its capture date: a tooltip always, an amber dot once
// it missed a weekly run (> 8 days) and red text past 30 days. With source,
// a value that is no longer fresh while its source is blocked also gets a ⛔
// marker and the block message (in the tooltip, and under the value when
// inline), e.g. "PriceCharting is blocking us since …".
export function AsOf({ at, label, children, source, inline = false }: {
  at: string | null | undefined; label: string; children: ReactNode; source?: BlockSource; inline?: boolean;
}) {
  const blocks = useSourceBlocks();
  if (!at) return <>{children}</>;
  const f = freshness(at);
  const note = source ? staleBlockNote(blocks, source, at) : null;
  return (
    <span
      className={f === "old" ? `${FRESH_TEXT.old} [&_*]:!text-red-400` : undefined}
      title={`${label} · updated ${shortDate(at)} (${ago(at)})${f === "old" ? " — over 30 days old" : ""}${note ? `\n${note}` : ""}`}
    >
      {children}
      {f === "late" && <span className="text-amber-600 ml-0.5">•</span>}
      {note && <span className="ml-0.5 text-[10px] text-amber-400" aria-label={note}>⛔</span>}
      {note && inline && <span className="block text-[10px] text-amber-300/90 font-sans whitespace-normal">{note}</span>}
    </span>
  );
}

// One chip per field with the newest date in view; red when even the newest
// value is stale, so a missed weekly run shows up at a glance.
export function FreshnessChips({ fields }: { fields: { label: string; at: string | null }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-gray-500">Updated:</span>
      {fields.map(({ label, at }) => {
        const stale = !at || isStale(at);
        return (
          <span
            key={label}
            className={`px-2 py-0.5 rounded border ${stale ? "border-red-900/70 bg-red-950/30 text-red-300" : "border-gray-800 bg-gray-900/40 text-gray-300"}`}
            title={at ? `Newest ${label} value: ${new Date(at).toLocaleString()} (${ago(at)})` : `No ${label} data`}
          >
            {label} <span className="text-gray-500">{at ? shortDate(at) : "never"}</span>
          </span>
        );
      })}
    </div>
  );
}

// One line above a table: the block message when the source is blocked and
// any of the values in view (their dates) is no longer fresh.
export function StaleBlockLine({ source, dates }: { source: BlockSource; dates: (string | null | undefined)[] }) {
  const blocks = useSourceBlocks();
  const note = dates.map((d) => staleBlockNote(blocks, source, d)).find((n) => n);
  if (!note) return null;
  return <p className="text-xs text-amber-300 rounded border border-amber-900/60 bg-amber-950/20 px-2 py-1">⛔ {note}</p>;
}
