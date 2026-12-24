import { describe, expect, it } from "vitest";
import { mergeRows } from "./rowRefresh";

// R4/R5/R12: a refreshed row replaces the one on screen, as a whole, by key.
type Row = { listing_id: string; p10: number; bid: number; ev: number };
const key = (r: Row) => r.listing_id;
const list: Row[] = [
  { listing_id: "a", p10: 0.5, bid: 100, ev: 10 },
  { listing_id: "b", p10: 0.6, bid: 200, ev: 20 },
  { listing_id: "c", p10: 0.7, bid: 300, ev: 30 },
];

describe("mergeRows", () => {
  it("swaps the whole row (odds, EV and bid together) and keeps the order", () => {
    const out = mergeRows(list, [{ listing_id: "b", p10: 0.9, bid: 250, ev: 40 }], key);
    expect(out.map(key)).toEqual(["a", "b", "c"]);
    expect(out[1]).toEqual({ listing_id: "b", p10: 0.9, bid: 250, ev: 40 });
    expect(out[0]).toBe(list[0]);
    expect(out[2]).toBe(list[2]);
  });

  it("never adds a row the page does not have", () => {
    const out = mergeRows(list, [{ listing_id: "zzz", p10: 1, bid: 1, ev: 1 }], key);
    expect(out.map(key)).toEqual(["a", "b", "c"]);
  });

  it("does not change the input list", () => {
    const copy = JSON.parse(JSON.stringify(list));
    mergeRows(list, [{ listing_id: "a", p10: 0.1, bid: 1, ev: 1 }], key);
    expect(list).toEqual(copy);
  });

  it("applies several rows at once and ignores an empty answer", () => {
    const out = mergeRows(list, [{ listing_id: "a", p10: 0.2, bid: 2, ev: 2 }, { listing_id: "c", p10: 0.3, bid: 3, ev: 3 }], key);
    expect(out.map((r) => r.bid)).toEqual([2, 200, 3]);
    expect(mergeRows(list, [], key)).toEqual(list);
  });
});
