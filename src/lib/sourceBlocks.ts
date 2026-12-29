// Blocked price sources (collectibles-hq#240): the tracker backs off from
// PriceCharting or Fanatics sales history while they block it or are down.
// These helpers build the messages the pages show, in the viewer's time.

import { ApiError, parseSourceBlocks, type BlockSource, type SourceBlock } from "./api";
import { freshness } from "./freshness";

export { parseSourceBlocks };

const LEAD: Record<BlockSource, string> = {
  pricecharting: "PriceCharting is blocking us",
  fanatics_sales: "Fanatics sales history is down",
};

// when: "Dec 27, 3:05 PM" in timeZone (the viewer's own when not given).
function when(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone });
}

// blockMessage: "PriceCharting is blocking us since Dec 27, 3:05 PM · last
// good read Dec 21, 6:02 AM · next try Dec 29, 9:15 AM" (R9).
export function blockMessage(b: SourceBlock, timeZone?: string): string {
  const lead = LEAD[b.source as BlockSource] ?? `${b.source} is blocked`;
  const parts = [b.since ? `${lead} since ${when(b.since, timeZone)}` : lead];
  parts.push(b.last_good_at ? `last good read ${when(b.last_good_at, timeZone)}` : "no good read recorded");
  if (b.retry_at) parts.push(`next try ${when(b.retry_at, timeZone)}`);
  return parts.join(" · ");
}

// activeBlock: the source's block when it is blocked now.
export function activeBlock(blocks: SourceBlock[], source: BlockSource): SourceBlock | undefined {
  return blocks.find((b) => b.source === source && b.blocked === true);
}

// staleBlockNote: the message for a price from source captured at `at`, but
// only when the price is no longer fresh and its source is blocked (R12).
export function staleBlockNote(
  blocks: SourceBlock[],
  source: BlockSource,
  at: string | null | undefined,
  timeZone?: string,
): string | null {
  if (!at) return null;
  const b = activeBlock(blocks, source);
  if (!b || freshness(at) === "fresh") return null;
  return blockMessage(b, timeZone);
}

// blockFromError: the block a source_blocked answer carries (R11).
export function blockFromError(e: unknown): SourceBlock | undefined {
  if (!(e instanceof ApiError) || e.code !== "source_blocked") return undefined;
  const block = (e.body as { block?: unknown } | undefined)?.block;
  return parseSourceBlocks({ sources: [block] })[0];
}
