import { beforeEach, describe, expect, it } from "vitest";
import { CLOCK_SLACK_MS, EDIT_TTL_MS, applyBoardEdits, bidFields, liveEdits, recordEdit, resetEdits, type BoardEdit } from "./boardEdits";

const T0 = Date.parse("2026-12-21T12:00:00Z");
const items = () => ({
  count: 3,
  items: [
    { display_key: "pokemon-30th-149", tier: null, hunting: false, targets_detail: [{ target: "raw_grade", rule_kind: "fixed", rule_value: 500, max_cents: 500, hits: [{ source: "ebay", listing_id: "1" }] }] },
    { display_key: "pokemon-30th-150", tier: "S", hunting: true },
    { display_key: "pokemon-30th-151" },
  ],
});

describe("liveEdits", () => {
  beforeEach(() => resetEdits());

  it("keeps edits saved after the copy was built and drops older ones", () => {
    const list: BoardEdit[] = [
      { at: T0, kind: "remove", key: "a" },
      { at: T0 + 60_000, kind: "remove", key: "b" },
    ];
    const built = T0 + 30_000 + CLOCK_SLACK_MS; // after a, before b
    expect(liveEdits(built, T0 + 120_000, list).map((e) => e.kind === "remove" && e.key)).toEqual(["b"]);
    // A copy built a little before the edit (clock slack) still gets it.
    expect(liveEdits(T0 + 1_000, T0 + 120_000, list)).toHaveLength(2);
  });

  it("drops everything after two hours, and applies nothing to an uncached answer", () => {
    const list: BoardEdit[] = [{ at: T0, kind: "remove", key: "a" }];
    expect(liveEdits(T0 - 1, T0 + EDIT_TTL_MS + 1, list)).toEqual([]);
    expect(liveEdits(null, T0 + 1, list)).toEqual([]);
  });

  it("records only through recordEdit (a failed save records nothing)", () => {
    expect(liveEdits(0, T0)).toEqual([]);
    recordEdit({ kind: "tier", key: "k", tier: "B" }, T0);
    expect(liveEdits(0, T0 + 1)).toHaveLength(1);
  });
});

describe("applyBoardEdits", () => {
  it("shows a tier change, removal and hunt on a copy built before them (R3)", () => {
    const edits: BoardEdit[] = [
      { at: T0, kind: "tier", key: "pokemon-30th-149", tier: "B" },
      { at: T0, kind: "remove", key: "pokemon-30th-151" },
      { at: T0, kind: "hunt", key: "pokemon-30th-150", on: false },
    ];
    const src = items();
    const out = applyBoardEdits("/v1/admin/watchlist?show_passed=1", src, edits);
    expect(out.items.map((i) => i.display_key)).toEqual(["pokemon-30th-149", "pokemon-30th-150"]);
    expect(out.items[0].tier).toBe("B");
    expect(out.items[1].hunting).toBe(false);
    expect(out.count).toBe(2);
    expect(src.items).toHaveLength(3); // the input is untouched
    // Applying twice changes nothing more.
    expect(applyBoardEdits("/v1/admin/watchlist", out, edits)).toEqual(out);
  });

  it("clearing a tier gives none, and tiers survive a targets edit", () => {
    const out = applyBoardEdits("/v1/admin/watchlist", items(), [
      { at: T0, kind: "tier", key: "pokemon-30th-150", tier: null },
      { at: T0, kind: "targets", key: "pokemon-30th-149", targets: [{ target: "raw_grade", rule_kind: "fixed", rule_value: 500, buy_all: false, channels: "any" }] },
    ]);
    expect(out.items[1].tier).toBeNull();
    const it0 = out.items[0] as { tier: unknown; targets_detail: { max_cents?: number }[] };
    expect(it0.tier).toBeNull();
    expect(it0.targets_detail[0].max_cents).toBe(500); // same rule keeps its price until the rebuild
  });

  it("marks a passed listing on any board, and undo clears it", () => {
    const board = { listings: [{ listing_id: "9", source: "ebay", review: undefined as unknown }, { listing_id: "10" }] };
    const passed = applyBoardEdits("/v1/admin/watchlist/board?years=5", board, [
      { at: T0, kind: "review", source: "ebay", listing_id: "9", review: { status: "pass" } },
    ]);
    expect((passed.listings[0].review as { status: string }).status).toBe("pass");
    expect(passed.listings[1]).toEqual({ listing_id: "10" });
    const undone = applyBoardEdits("/v1/admin/watchlist/board", passed, [
      { at: T0 + 1, kind: "review", source: "ebay", listing_id: "9", review: null },
    ]);
    expect(undone.listings[0].review).toBeUndefined();
  });

  it("puts a bid result on its Bids & results row", () => {
    const bids = { bids: [{ source: "ebay", listing_id: "5", stage: "report", reviewed_at: "x" }] };
    const out = applyBoardEdits("/v1/admin/watch-hits/bids?days=365", bids, [
      { at: T0, kind: "bid", source: "ebay", listing_id: "5", fields: bidFields("result", { result: "won", cents: 1200 }) },
    ]);
    expect(out.bids[0]).toMatchObject({ result: "won", result_cents: 1200 });
  });

  it("drops cards un-hunted or removed from the Hunting board", () => {
    const board = { cards: [{ display_key: "a", copies: [] }, { display_key: "b", copies: [] }] };
    const out = applyBoardEdits("/v1/admin/watchlist/hunting", board, [{ at: T0, kind: "hunt", key: "a", on: false }]);
    expect(out.cards.map((c) => c.display_key)).toEqual(["b"]);
  });

  it("adds a starred card to its own game's key list only", () => {
    const keys = { count: 0, items: [] as { display_key: string }[] };
    const e: BoardEdit[] = [{ at: T0, kind: "star", key: "pokemon-30th-1", on: true }];
    expect(applyBoardEdits("/v1/admin/watchlist?keys_only=1", keys, e).items).toHaveLength(1);
    expect(applyBoardEdits("/v1/admin/watchlist?game=riftbound&keys_only=1", keys, e).items).toHaveLength(0);
    expect(applyBoardEdits("/v1/admin/watchlist", keys, e).items).toHaveLength(0); // full rows come with the rebuild
  });
});
