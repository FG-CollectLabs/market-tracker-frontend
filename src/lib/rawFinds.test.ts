import { describe, expect, it } from "vitest";
import {
  DOUBT_FLAGS,
  TIER_CHOICES,
  aiRunOrder,
  cleanPhotos,
  copiesMatch,
  countClick,
  countLine,
  couldBeBetter,
  doubtFlags,
  flagCounts,
  huntMatch,
  linesTag,
  oddsBucket,
  personConfirmed,
  readFindsParams,
  tierMatch,
  underMax,
  wasNow,
  writeFindsParams,
} from "./rawFinds";

// Acceptance tests for collectibles-hq#301 (Raw finds: see and fix copies hidden by bad centering lines).
// Pure helpers only: no DOM, no network. R-numbers refer to the request's requirements.md.

type Hit = Parameters<typeof oddsBucket>[0];
type Odds = NonNullable<Hit["grade_odds"]>;
const asHit = (x: unknown) => x as Hit;

interface Opts {
  status?: string; // grade_odds status; undefined = no grade_odds at all
  outline?: string;
  p10?: number; // adjusted PSA 10 odds (measured)
  gem?: number;
  doubts?: { front?: string[]; back?: string[] };
  allIn?: number;
  max?: number;
  reasons?: string[];
  listing?: string;
}
function hit(o: Opts = {}): Hit {
  const odds =
    o.status === undefined
      ? undefined
      : {
          id: 1, source: "ebay", status: o.status, created_at: "2026-12-30T00:00:00Z", copy_id: 1,
          outline: o.outline,
          doubts: o.doubts,
          centering_check: o.status === "needs_manual_centering" ? { status: "needs_manual_centering", reasons: o.reasons ?? [] } : undefined,
        };
  const adj =
    o.p10 != null && o.status === "ready"
      ? { ev_source: "measured", p10: o.p10, population_p10: o.gem ?? 0.3, ev_cents: 1000 }
      : undefined;
  return asHit({
    source: "ebay", listing_id: o.listing ?? "x", kind: "buy_now", all_in_cents: o.allIn ?? 1000, max_cents: o.max ?? 2000,
    grade_odds: odds, adj_ev: adj,
  });
}
const row = (h: Hit, item: { tier?: string | null; hunting?: boolean } = {}) => ({ item: item as never, h });

describe("R1/R2 tier and hunting filters", () => {
  it("offers S, A, B, C, D and none", () => {
    expect([...TIER_CHOICES]).toEqual(["S", "A", "B", "C", "D", "none"]);
  });
  it("S + none keeps only those tiers; empty keeps all", () => {
    const items = [{ tier: "S" }, { tier: "B" }, { tier: null }, {}];
    const keep = (set: string[]) => items.filter((i) => tierMatch(i as never, new Set(set) as never)).length;
    expect(keep(["S", "none"])).toBe(3); // S, null, missing
    expect(keep(["S"])).toBe(1);
    expect(keep([])).toBe(4);
  });
  it("Hunting only keeps hunted cards; combined with a tier both apply", () => {
    const items = [{ tier: "S", hunting: true }, { tier: "S", hunting: false }, { tier: "A", hunting: true }];
    expect(items.filter((i) => huntMatch(i as never, true)).length).toBe(2);
    expect(items.filter((i) => huntMatch(i as never, false)).length).toBe(3);
    const both = items.filter((i) => huntMatch(i as never, true) && tierMatch(i as never, new Set(["S"]) as never));
    expect(both).toHaveLength(1);
  });
});

describe("R3 address state", () => {
  it("round-trips tiers, hunting and copies", () => {
    const state = { tiers: new Set(["S", "A"]), hunting: true, copies: "held", max: false } as never;
    const p = new URLSearchParams();
    writeFindsParams(p, state);
    const back = readFindsParams(new URLSearchParams(p.toString())) as unknown as { tiers: Set<string>; hunting: boolean; copies: string };
    expect([...back.tiers].sort()).toEqual(["A", "S"]);
    expect(back.hunting).toBe(true);
    expect(back.copies).toBe("held");
  });
  it("uses the prefixed keys", () => {
    const p = new URLSearchParams();
    writeFindsParams(p, { tiers: new Set(["S"]), hunting: true, copies: "held", max: true } as never);
    expect(p.get("finds_tier")).toBe("S");
    expect(p.get("finds_hunting")).toBe("1");
    expect(p.get("finds_copies")).toBe("held");
    expect(p.get("finds_max")).toBe("1");
  });
  it("drops garbage tiers and falls back to the default Copies value", () => {
    const s = readFindsParams(new URLSearchParams("finds_tier=S,zzz,Q&finds_copies=nonsense&finds_hunting=maybe")) as unknown as {
      tiers: Set<string>; hunting: boolean; copies: string;
    };
    expect([...s.tiers]).toEqual(["S"]);
    expect(s.copies).toBe("above15");
    expect(s.hunting).toBe(false);
    const all = readFindsParams(new URLSearchParams("finds_tier=zzz")) as unknown as { tiers: Set<string> };
    expect(all.tiers.size).toBe(0);
  });
  it("an empty address gives the defaults", () => {
    const s = readFindsParams(new URLSearchParams("")) as unknown as { tiers: Set<string>; hunting: boolean; copies: string };
    expect(s.tiers.size).toBe(0);
    expect(s.hunting).toBe(false);
    expect(s.copies).toBe("above15");
  });
});

describe("R4/R5 counts line", () => {
  const rows = [
    ...[1, 2, 3, 4, 5].map((i) => row(hit({ status: "ready", p10: 0.5, listing: `s${i}` }), { tier: i === 1 ? "S" : "B" })),
    ...[1, 2, 3].map((i) => row(hit({ status: "needs_manual_centering", listing: `h${i}` }), { tier: "B" })),
    ...[1, 2].map((i) => row(hit({ listing: `n${i}` }), { tier: "B" })), // no grade_odds
    row(hit({ status: "pending", listing: "n3" }), { tier: "B" }),
    row(hit({ status: "failed", listing: "n4" }), { tier: "B" }),
    ...[1, 2, 3, 4, 5, 6].map((i) => row(hit({ status: "ready", p10: 0.5, allIn: 5000, max: 2000, listing: `o${i}` }), { tier: "B" })), // over max
  ];
  it("buckets by odds status", () => {
    expect(oddsBucket(hit({ status: "ready" }))).toBe("scored");
    expect(oddsBucket(hit({ status: "needs_manual_centering" }))).toBe("held");
    for (const s of ["pending", "failed", "unmeasurable", "sending"]) expect(oddsBucket(hit({ status: s }))).toBe("unmeasured");
    expect(oddsBucket(hit())).toBe("unmeasured");
  });
  it("underMax is at or under the max", () => {
    expect(underMax(hit({ allIn: 2000, max: 2000 }))).toBe(true);
    expect(underMax(hit({ allIn: 2001, max: 2000 }))).toBe(false);
  });
  it("counts 5 scored, 3 held back, 4 not measured; over-max copies in none", () => {
    expect(countLine(rows as never, new Set() as never, false)).toEqual({ scored: 5, held: 3, unmeasured: 4 });
  });
  it("tier S counts only S cards", () => {
    expect(countLine(rows as never, new Set(["S"]) as never, false)).toEqual({ scored: 1, held: 0, unmeasured: 0 });
  });
  it("hunting only counts only hunted cards", () => {
    const r = [row(hit({ status: "needs_manual_centering" }), { hunting: true }), row(hit({ status: "needs_manual_centering", listing: "y" }), { hunting: false })];
    expect(countLine(r as never, new Set() as never, true).held).toBe(1);
  });
  it("R5: the numbers don't move with the odds/EV filters (they are not inputs)", () => {
    const before = countLine(rows as never, new Set() as never, false);
    // The page filters with copiesMatch; applying any Copies choice to the rows must not change the line.
    for (const c of ["above30", "above5", "measured", "held", "unmeasured", "unconfirmed", "better", ""]) {
      rows.filter((r) => copiesMatch(r.h, c as never));
      expect(countLine(rows as never, new Set() as never, false)).toEqual(before);
    }
    expect(countLine.length).toBeLessThanOrEqual(3);
  });
});

describe("R6 count click", () => {
  const rows = [
    ...[1, 2, 3, 4, 5].map((i) => row(hit({ status: "ready", p10: i < 3 ? 0.9 : 0.1, listing: `s${i}` }))),
    ...[1, 2, 3].map((i) => row(hit({ status: "needs_manual_centering", listing: `h${i}` }))),
    ...[1, 2, 3, 4].map((i) => row(hit({ listing: `n${i}` }))),
    row(hit({ status: "needs_manual_centering", allIn: 9000, max: 2000, listing: "hx" })),
  ];
  it.each([["scored", 5], ["held", 3], ["unmeasured", 4]] as const)("clicking %s shows exactly %i copies, EV filter cleared", (bucket, n) => {
    const st = countClick(bucket) as unknown as { copies: string; max: boolean; evPos: boolean; show: string };
    expect(st.max).toBe(true);
    expect(st.evPos).toBe(false);
    expect(st.show).toBe("all");
    const shown = rows.filter((r) => (!st.max || underMax(r.h)) && copiesMatch(r.h, st.copies as never));
    expect(shown).toHaveLength(n);
    expect(countLine(rows as never, new Set() as never, false)[bucket === "scored" ? "scored" : bucket === "held" ? "held" : "unmeasured"]).toBe(n);
  });
});

describe("R7 Copies choices", () => {
  const held = hit({ status: "needs_manual_centering", outline: "open" });
  const unconf = hit({ status: "ready", outline: "partial", p10: 0.5 });
  const aiUnrev = hit({ status: "ready", outline: "ai_adjusted", p10: 0.5 });
  const conf = hit({ status: "ready", outline: "confirmed", p10: 0.5 });
  const none = hit({ status: "pending" });
  it("held back is in held and not in unmeasured", () => {
    expect(copiesMatch(held, "held" as never)).toBe(true);
    expect(copiesMatch(held, "unmeasured" as never)).toBe(false);
    expect(copiesMatch(none, "unmeasured" as never)).toBe(true);
    expect(copiesMatch(none, "held" as never)).toBe(false);
  });
  it("unconfirmed: a side not confirmed by a person, incl. AI-adjusted unreviewed and held copies with lines", () => {
    expect(copiesMatch(unconf, "unconfirmed" as never)).toBe(true);
    expect(copiesMatch(aiUnrev, "unconfirmed" as never)).toBe(true);
    expect(copiesMatch(held, "unconfirmed" as never)).toBe(true);
    expect(copiesMatch(conf, "unconfirmed" as never)).toBe(false);
    expect(copiesMatch(none, "unconfirmed" as never)).toBe(false);
  });
  it("measured = scored", () => {
    expect(copiesMatch(conf, "measured" as never)).toBe(true);
    expect(copiesMatch(held, "measured" as never)).toBe(false);
  });
  it("existing gem-rate choices keep their maths", () => {
    const at = (p: number) => hit({ status: "ready", p10: p, gem: 0.3 });
    expect(copiesMatch(at(0.45), "above15" as never)).toBe(true);
    expect(copiesMatch(at(0.44), "above15" as never)).toBe(false);
    expect(copiesMatch(at(0.6), "above30" as never)).toBe(true);
    expect(copiesMatch(at(0.59), "above30" as never)).toBe(false);
    expect(copiesMatch(at(0.35), "above5" as never)).toBe(true);
    expect(copiesMatch(at(0.34), "above5" as never)).toBe(false);
    expect(copiesMatch(held, "above5" as never)).toBe(false);
    expect(copiesMatch(held, "" as never)).toBe(true);
    expect(copiesMatch(none, "" as never)).toBe(true);
  });
  it("personConfirmed only for outline confirmed", () => {
    expect(personConfirmed(conf.grade_odds as Odds)).toBe(true);
    for (const h of [unconf, aiUnrev, held, none]) expect(personConfirmed(h.grade_odds as Odds)).toBe(false);
    expect(personConfirmed(undefined)).toBe(false);
  });
});

describe("R8/R9 lines tag", () => {
  const o = (x: Partial<Odds> & { status: string }) => ({ id: 1, source: "ebay", created_at: "", ...x }) as unknown as Odds;
  it("confirmed", () => expect(linesTag(o({ status: "ready", outline: "confirmed" })).tag).toBe("confirmed"));
  it("AI proposed", () => expect(linesTag(o({ status: "ready", outline: "ai_adjusted" })).tag).toBe("ai"));
  it("script only (open and partial)", () => {
    expect(linesTag(o({ status: "ready", outline: "open" })).tag).toBe("script");
    expect(linesTag(o({ status: "ready", outline: "partial" })).tag).toBe("script");
  });
  it("doubtful for held back, with reasons", () => {
    const t = linesTag(
      o({
        status: "needs_manual_centering", outline: "open",
        centering_check: { status: "needs_manual_centering", reasons: ["the photo didn't match the card's template"] },
      }),
    );
    expect(t.tag).toBe("doubtful");
    expect(t.reasons.join(" ")).toContain("didn't match");
  });
  it("doubtful wins even when lines are confirmed on one side", () => {
    expect(linesTag(o({ status: "needs_manual_centering", outline: "partial" })).tag).toBe("doubtful");
  });
  it("no tag when nothing is measured", () => {
    expect(linesTag(undefined).tag).toBeNull();
    expect(linesTag(o({ status: "pending" })).tag).toBeNull();
  });
});

describe("R10 could be better than it looks", () => {
  const flagged = (flags: string[], over: Opts = {}) =>
    hit({ status: "ready", outline: "open", p10: 0.2, gem: 0.3, doubts: { front: flags }, ...over });
  it("11 flags, as the tracker knows them", () => {
    expect(Object.keys(DOUBT_FLAGS).sort()).toEqual(
      [
        "ai_fix_failed", "ai_outline_off", "check_outer_edge_lr", "check_outer_edge_tb", "cut_not_card_shaped", "cut_unconfirmed",
        "flatbed_cut_disagrees", "full_art_unmeasured", "off_size", "template_frame_outside_cut", "template_no_match",
      ].sort(),
    );
  });
  it("in: scored, under the gem rate, unconfirmed, with a listed flag", () => {
    expect(couldBeBetter(flagged(["template_no_match"]))).toBe(true);
  });
  it.each([
    ["lines confirmed", flagged(["template_no_match"], { outline: "confirmed" })],
    ["no flag", flagged([])],
    ["at the gem rate", flagged(["template_no_match"], { p10: 0.3 })],
    ["over the gem rate", flagged(["template_no_match"], { p10: 0.5 })],
    ["a flag outside the 11", flagged(["something_else"])],
    ["held back", hit({ status: "needs_manual_centering", doubts: { front: ["template_no_match"] } })],
    ["no doubts field (older backend)", hit({ status: "ready", outline: "open", p10: 0.2, gem: 0.3 })],
  ])("out: %s", (_n, h) => {
    expect(couldBeBetter(h as Hit)).toBe(false);
  });
  it("a flag on the back side counts, and copiesMatch better follows couldBeBetter", () => {
    const h = hit({ status: "ready", outline: "partial", p10: 0.2, gem: 0.3, doubts: { back: ["off_size"] } });
    expect(doubtFlags(h.grade_odds as Odds)).toEqual(["off_size"]);
    expect(copiesMatch(h, "better" as never)).toBe(true);
    expect(copiesMatch(flagged([]), "better" as never)).toBe(false);
  });
  it("flagCounts counts copies per flag", () => {
    const rows = [row(flagged(["template_no_match", "off_size"])), row(flagged(["template_no_match"])), row(flagged([]))];
    const c = flagCounts(rows as never) as Record<string, number>;
    expect(c.template_no_match).toBe(2);
    expect(c.off_size).toBe(1);
  });
});

describe("R11 clean photos", () => {
  it.each([
    [{ result: "good", pairing: "both_sides", reasons: [] }, true],
    [{ result: "usable", pairing: "both_sides", reasons: [] }, true],
    [{ result: "good", pairing: "without_both_sides", reasons: ["1 photo"] }, false],
    [{ result: "poor", pairing: "both_sides", reasons: ["blurry"] }, false],
    [{ result: "not_checked", reasons: [] }, false],
    [undefined, false],
  ])("%j -> %s", (pc, want) => {
    expect(cleanPhotos(pc as never)).toBe(want);
  });
});

describe("R12/R13 AI run order", () => {
  const T = (h: number) => new Date(Date.now() + h * 3.6e6).toISOString();
  type K = { auction: boolean; endsAt?: string | null; hunting?: boolean; tier?: string | null; copyId?: number; listingId: string };
  const rows: K[] = [
    { auction: false, tier: "S", listingId: "S-buynow" },
    { auction: true, endsAt: T(2), tier: null, listingId: "auction-2h" },
    { auction: true, endsAt: T(1), tier: null, listingId: "auction-1h" },
    { auction: false, hunting: true, tier: "C", listingId: "hunted-C" },
    { auction: false, tier: "A", listingId: "A-buynow" },
    { auction: false, tier: null, listingId: "none-buynow" },
  ];
  const order = (r: K[]) => aiRunOrder(r, (x) => x).map((x) => x.listingId);
  it("auctions soonest first, hunted, tier S..D, then the rest", () => {
    expect(order(rows)).toEqual(["auction-1h", "auction-2h", "hunted-C", "S-buynow", "A-buynow", "none-buynow"]);
  });
  it("does not depend on the input order", () => {
    expect(order([...rows].reverse())).toEqual(order(rows));
  });
  it("ties: equal ends by hunted, then tier, then copy id (missing last), then listing id", () => {
    const e = T(5);
    const tie: K[] = [
      { auction: true, endsAt: e, tier: "B", copyId: 9, listingId: "e" },
      { auction: true, endsAt: e, tier: "B", copyId: 3, listingId: "d" },
      { auction: true, endsAt: e, tier: "S", copyId: 7, listingId: "c" },
      { auction: true, endsAt: e, hunting: true, tier: "D", copyId: 8, listingId: "b" },
      { auction: true, endsAt: e, tier: "B", listingId: "f" },
      { auction: true, endsAt: e, tier: "B", listingId: "a" },
    ];
    expect(order(tie)).toEqual(["b", "c", "d", "e", "a", "f"]);
  });
  it("tiers run S, A, B, C, D, then none", () => {
    const t: K[] = ["none", "D", "C", "B", "A", "S"].map((x) => ({ auction: false, tier: x === "none" ? null : x, listingId: x }));
    expect(order(t)).toEqual(["S", "A", "B", "C", "D", "none"]);
  });
  it("does not mutate its input", () => {
    const copy = [...rows];
    order(rows);
    expect(rows).toEqual(copy);
  });
});

describe("R17 was -> now", () => {
  it("held back to scored", () => {
    expect(wasNow({ at: "2026-12-30T00:00:00Z", was_held: true, now_held: false, now_p10: 0.62 } as never)).toBe("was held back → now 62%");
  });
  it("scored to scored", () => {
    expect(wasNow({ at: "2026-12-30T00:00:00Z", was_held: false, was_p10: 0.31, now_held: false, now_p10: 0.62 } as never)).toBe("was 31% → now 62%");
  });
  it("nothing without a fix", () => {
    expect(wasNow(undefined)).toBeNull();
  });
});
