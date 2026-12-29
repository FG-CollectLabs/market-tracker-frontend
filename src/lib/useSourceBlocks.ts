import { useEffect, useState } from "react";
import { fetchSourceBlocks, type SourceBlock } from "./api";

// One shared read of /v1/source-blocks for every component on the page,
// refreshed at most every 5 minutes. [] until loaded, or on an older backend.

const EVERY = 5 * 60_000;
let cached: SourceBlock[] = [];
let at = 0;
let pending: Promise<SourceBlock[]> | null = null;

export function loadSourceBlocks(force = false): Promise<SourceBlock[]> {
  if (!force && Date.now() - at < EVERY) return Promise.resolve(cached);
  if (!pending) {
    pending = fetchSourceBlocks()
      .then((b) => {
        cached = b;
        at = Date.now();
        return b;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

export function useSourceBlocks(): SourceBlock[] {
  const [blocks, setBlocks] = useState<SourceBlock[]>(cached);
  useEffect(() => {
    let live = true;
    loadSourceBlocks().then((b) => live && setBlocks(b));
    return () => {
      live = false;
    };
  }, []);
  return blocks;
}
