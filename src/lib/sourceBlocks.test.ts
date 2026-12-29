import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type SourceBlock } from "./api";
import {
  activeBlock,
  blockFromError,
  blockMessage,
  parseSourceBlocks,
  staleBlockNote,
} from "./sourceBlocks";

// Acceptance tests for collectibles-hq#240 (frontend half). Numbers in the
// test names are the requirement numbers (R9, R11, R12, R15).

const NY = "America/New_York";

const pc: SourceBlock = {
  source: "pricecharting",
  blocked: true,
  since: "2026-12-27T20:05:00Z",
  retry_at: "2026-12-29T14:15:00Z",
  last_good_at: "2026-12-21T11:02:00Z",
};
const fan: SourceBlock = {
  source: "fanatics_sales",
  blocked: true,
  since: "2026-12-24T21:05:00Z",
  retry_at: "2026-12-29T14:15:00Z",
};

describe("blockMessage (R9)", () => {
  it("PriceCharting wording, last good read and next try", () => {
    const m = blockMessage(pc, NY);
    expect(m.startsWith("PriceCharting is blocking us since ")).toBe(true);
    expect(m).toContain("last good read");
    expect(m).toContain("next try");
    expect(m).toContain("Dec 27");
    expect(m).toContain("Dec 21");
    expect(m).toContain("Dec 29");
  });

  it("Fanatics wording and no good read recorded", () => {
    const m = blockMessage(fan, NY);
    expect(m.startsWith("Fanatics sales history is down since ")).toBe(true);
    expect(m).toContain("no good read recorded");
    expect(m).not.toContain("last good read");
  });

  it("leaves the next try off when retry_at is missing", () => {
    const m = blockMessage({ ...pc, retry_at: undefined }, NY);
    expect(m).not.toContain("next try");
  });

  it("shows times in the given zone, not UTC", () => {
    // 20:05Z on Dec 27 is 3:05 PM in New York.
    expect(blockMessage(pc, NY)).toContain("3:05");
    expect(blockMessage(pc, "UTC")).toContain("8:05");
  });
});

describe("activeBlock", () => {
  it.each([
    ["blocked known source", [pc], "pricecharting", true],
    ["other source blocked", [fan], "pricecharting", false],
    ["not blocked", [{ ...pc, blocked: false }], "pricecharting", false],
    ["empty", [], "pricecharting", false],
  ])("%s", (_n, blocks, src, want) => {
    expect(!!activeBlock(blocks as SourceBlock[], src as "pricecharting")).toBe(want);
  });
});

describe("staleBlockNote (R12)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  const stale = "2026-12-10T12:00:00Z"; // 19 days: past the 8-day stale threshold
  const fresh = "2026-12-28T12:00:00Z";

  it("stale price + blocked source -> the message", () => {
    const n = staleBlockNote([pc], "pricecharting", stale, NY);
    expect(n).not.toBeNull();
    expect(n).toContain("PriceCharting is blocking us since");
  });
  it("Fanatics note uses its own wording", () => {
    expect(staleBlockNote([fan], "fanatics_sales", stale, NY)).toContain("Fanatics sales history is down since");
  });
  it.each([
    ["fresh price, blocked", [pc], "pricecharting", fresh],
    ["stale price, not blocked", [{ ...pc, blocked: false }], "pricecharting", stale],
    ["stale price, other source blocked", [fan], "pricecharting", stale],
    ["missing date", [pc], "pricecharting", null],
    ["no blocks at all (old backend)", [], "pricecharting", stale],
  ])("null: %s", (_n, blocks, src, at) => {
    expect(staleBlockNote(blocks as SourceBlock[], src as "pricecharting", at as string | null, NY)).toBeNull();
  });
});

describe("blockFromError (R11)", () => {
  function apiErr(status: number, code: string | undefined, body: unknown) {
    return Object.assign(new ApiError(`${status}: x`), { status, code, body });
  }
  it("reads the block from a source_blocked 503", () => {
    const b = blockFromError(apiErr(503, "source_blocked", { code: "source_blocked", block: pc }));
    expect(b?.source).toBe("pricecharting");
  });
  it.each([
    ["other api error", apiErr(503, "pricecharting", { code: "pricecharting" })],
    ["plain Error", new Error("Failed to fetch")],
    ["string", "boom"],
    ["undefined", undefined],
  ])("undefined for %s", (_n, e) => {
    expect(blockFromError(e)).toBeUndefined();
  });
});

describe("parseSourceBlocks (R15: old or broken backend shows nothing)", () => {
  it("parses a good body", () => {
    const out = parseSourceBlocks({ sources: [pc, fan], checked_at: "2026-12-29T00:00:00Z" });
    expect(out).toHaveLength(2);
  });
  it.each([[undefined], [null], [{}], [{ sources: "x" }], ["garbled"], [42], [{ sources: [null, 3] }]])(
    "gives [] for %j",
    (j) => {
      expect(parseSourceBlocks(j)).toEqual([]);
    },
  );
});
