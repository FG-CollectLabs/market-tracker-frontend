// Acceptance tests for the job-based menu and Jump to… (issue #82). Fail until src/lib/nav.ts exists.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MENUS, activeGroup, activeItem, gameOf, jumpEntries, jumpShortcut, nextIndex, searchPages, splitTo, switchTo,
  type Game, type NavItem,
} from "./nav";

const GAMES: Game[] = ["pokemon", "riftbound", "mtg"];
const labels = (g: Game) => MENUS[g].map((e) => e.label);
const items = (g: Game): NavItem[] => MENUS[g].flatMap((e) => e.items);
const find = (g: Game, group: string) => MENUS[g].find((e) => e.label === group)!;
const itemTo = (g: Game, group: string, label: string) => find(g, group).items.find((i) => i.label === label)?.to;

const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const routes = [...appSrc.matchAll(/<Route\s[^>]*?path="([^"]*)"/g)].map((m) => m[1]);
const routeRe = routes.map((p) => new RegExp("^" + p.replace(/:[^/]+/g, "[^/]+") + "$"));

describe("menu shape (R1, R4, R5, R6)", () => {
  it("R1 pokemon groups", () => {
    expect(labels("pokemon")).toEqual(["Find", "Buy", "Grade", "Sell", "Look back", "Bought", "Settings", "More"]);
    for (const old of ["Buying", "Analytics", "Tools", "Developer"]) expect(labels("pokemon")).not.toContain(old);
  });
  it("R4 riftbound has no Sell; magic has only Find, Settings, More", () => {
    expect(labels("riftbound")).not.toContain("Sell");
    expect(labels("riftbound")).toEqual(expect.arrayContaining(["Find", "Buy", "Grade", "Look back", "Bought", "Settings", "More"]));
    expect(labels("mtg")).toEqual(["Find", "Settings", "More"]);
    for (const g of GAMES) for (const e of MENUS[g]) expect(e.items.length).toBeGreaterThan(0);
  });
  it("R4 riftbound pages", () => {
    expect(find("riftbound", "Find").items.map((i) => i.to)).toEqual(["/rb", "/rb/watchlist"]);
    expect(find("riftbound", "Buy").items.map((i) => i.to)).toEqual(["/rb/deals", "/rb/auto-watch", "/rb/timing", "/rb/sealed"]);
    expect(find("riftbound", "Grade").items.map((i) => i.to)).toEqual(["/rb/pcg"]);
    expect(find("riftbound", "Look back").items.map((i) => i.to)).toEqual(["/rb/analytics", "/rb/champions"]);
    expect(find("mtg", "Find").items.map((i) => i.to)).toEqual(["/mtg"]);
  });
  it("R5 Buy has Watchlists and Timing sections", () => {
    const buy = find("pokemon", "Buy").items;
    const sections = new Set(buy.map((i) => i.section));
    expect(sections.has("Watchlists")).toBe(true);
    expect(sections.has("Timing")).toBe(true);
    const timing = buy.filter((i) => i.section === "Timing").map((i) => i.label).sort();
    expect(timing).toEqual(["Buy windows", "Sealed timing", "Timing"]);
    for (const i of items("pokemon")) expect(i.hint.length).toBeGreaterThan(0);
  });
  it("R6 More holds graded, tracked, roadmap in every game", () => {
    for (const g of GAMES) {
      const tos = find(g, "More").items.map((i) => i.to);
      expect(tos).toEqual(expect.arrayContaining(["/graded", "/tracked", "/roadmap"]));
    }
  });
  it("R6 Pokemon More holds the listed pages", () => {
    const tos = find("pokemon", "More").items.map((i) => i.to);
    expect(tos).toEqual(expect.arrayContaining(["/rankings", "/promos", "/timing/forecast-skill", "/sealed/backtest", "/sealed/reprints", "/sealed/bigbox"]));
  });
});

describe("watchlist views and Bought (R2, R3)", () => {
  it("R2 Bought is a direct link", () => {
    const b = find("pokemon", "Bought");
    expect(b.link).toBe(true);
    expect(b.items[0].to).toBe("/watchlist?view=bought");
    expect(find("riftbound", "Bought").items[0].to).toBe("/watchlist?view=bought");
  });
  it("R3 all nine views have a pokemon item", () => {
    const tos = items("pokemon").map((i) => i.to);
    expect(tos).toContain("/watchlist");
    for (const v of ["hunting", "consigners", "finds", "board", "cc", "bids", "bought", "profit"]) {
      expect(tos.some((t) => t.startsWith("/watchlist?") && splitTo(t).params.get("view") === v)).toBe(true);
    }
    expect(itemTo("pokemon", "Find", "Hunting")).toBe("/watchlist?view=hunting");
    expect(itemTo("pokemon", "Find", "Consigner board")).toBe("/watchlist?view=board");
    expect(itemTo("pokemon", "Grade", "Crack & regrade")).toBe("/watchlist?view=board&copies=graded");
  });
});

describe("shared list and routes (R12, R13)", () => {
  it("every menu item path matches an App route", () => {
    for (const g of GAMES) for (const i of items(g)) {
      const { path } = splitTo(i.to);
      expect(routeRe.some((r) => r.test(path)), `${g} ${i.to}`).toBe(true);
    }
  });
  it("menu `to`s are unique within a game", () => {
    for (const g of GAMES) {
      const tos = items(g).map((i) => i.to);
      expect(new Set(tos).size).toBe(tos.length);
    }
  });
  it("jump entries are exactly the menu items, once each", () => {
    const menuTos = new Set(GAMES.flatMap((g) => items(g).map((i) => i.to)));
    const jump = jumpEntries().map((e) => e.to);
    expect(new Set(jump)).toEqual(menuTos);
    expect(jump.length).toBe(menuTos.size);
  });
  it("splitTo", () => {
    const s = splitTo("/watchlist?view=board&copies=graded");
    expect(s.path).toBe("/watchlist");
    expect(s.params.get("copies")).toBe("graded");
    expect(splitTo("/deals").params.toString()).toBe("");
  });
});

describe("highlighting (R2, R15)", () => {
  const P = MENUS.pokemon;
  it.each([
    ["/watchlist", "", "/watchlist"],
    ["/watchlist", "?view=bought", "/watchlist?view=bought"],
    ["/watchlist", "?view=board&copies=graded", "/watchlist?view=board&copies=graded"],
    ["/watchlist", "?view=board&copies=trusted", "/watchlist?view=board"],
    ["/watchlist", "?view=cc&sub=regrade&lang=ja", "/watchlist?view=cc"],
    ["/watchlist", "?view=consigners&sub=hunt", "/watchlist?view=consigners"],
    ["/timing/forecast-skill", "", "/timing/forecast-skill"],
    ["/timing/group/x", "", "/timing"],
    ["/timing", "", "/timing"],
    ["/settings/sell-avenues", "", "/settings/sell-avenues"],
    ["/settings", "", "/settings"],
    ["/deals/seller/x", "", "/deals"],
    ["/", "", "/"],
    ["/browse/x", "", null],
    ["/cards/x", "", null],
  ])("%s%s -> %s", (path, search, to) => {
    expect(activeItem(P, path, search)).toBe(to);
  });
  it("group follows the winner", () => {
    expect(activeGroup(P, "/settings/sell-avenues", "")).toBe("Sell");
    expect(activeGroup(P, "/watchlist", "?view=bought")).toBe("Bought");
    expect(activeGroup(P, "/watchlist", "")).toBe("Find");
    expect(activeGroup(P, "/browse/x", "")).toBeNull();
  });
  it("riftbound menu", () => {
    expect(activeItem(MENUS.riftbound, "/rb/watchlist", "")).toBe("/rb/watchlist");
    expect(activeItem(MENUS.riftbound, "/rb/set/x", "")).toBeNull();
  });
});

describe("Jump search (R8, R10)", () => {
  const top = (q: string, g: Game = "pokemon") => searchPages(q, g)[0];
  it("bought", () => {
    expect(top("bought").to).toBe("/watchlist?view=bought");
    expect(top("bought").name).toBe("Bought to grade");
  });
  it("tolerates case, spaces, partial words", () => {
    const r = searchPages("  Buy   WIN ", "pokemon");
    expect(r[0].to).toBe("/windows");
    expect(searchPages("buy win", "pokemon").map((e) => e.to)).toContain("/windows");
  });
  it.each([
    ["profit", "/watchlist?view=profit"],
    ["hunt", "/watchlist?view=hunting"],
    ["windows", "/windows"],
  ])("alias %s", (q, to) => expect(top(q).to).toBe(to));
  it("pcg prefers current game", () => {
    expect(top("pcg", "pokemon").to).toBe("/pcg");
    expect(top("pcg", "riftbound").to).toBe("/rb/pcg");
  });
  it("accent stripping", () => {
    expect(searchPages("pokemon", "pokemon").length).toBeGreaterThan(0);
  });
  it("no match / empty", () => {
    expect(searchPages("zzzz", "pokemon")).toEqual([]);
    expect(searchPages("", "pokemon")).toEqual([]);
    expect(searchPages("   ", "pokemon")).toEqual([]);
  });
  it("limit", () => {
    expect(searchPages("a", "pokemon", 3).length).toBeLessThanOrEqual(3);
  });
  it("game tags", () => {
    const rb = jumpEntries().find((e) => e.to === "/rb/watchlist")!;
    expect(rb.game).toBe("riftbound");
    for (const to of ["/settings", "/roadmap"]) expect(jumpEntries().find((e) => e.to === to)!.game).toBeNull();
    expect(jumpEntries().find((e) => e.to === "/deals")!.game).toBe("pokemon");
    expect(jumpEntries().find((e) => e.to === "/rb/watchlist")!.group).toBe("Find");
  });
});

describe("game switch (R4, R10), pinned to today's behaviour", () => {
  it.each([
    ["/rb/deals", "pokemon", "riftbound"],
    ["/mtg", "pokemon", "mtg"],
    ["/cards/mtg-x", "pokemon", "mtg"],
    ["/cards/riftbound-x", "pokemon", "riftbound"],
    ["/cards/abc", "mtg", "pokemon"],
    ["/watchlist", "riftbound", "pokemon"],
    ["/settings", "mtg", "mtg"],
    ["/graded", "riftbound", "pokemon"],
  ])("gameOf %s last=%s -> %s", (p, last, want) => expect(gameOf(p, last as Game)).toBe(want));
  it.each([
    ["/watchlist", "riftbound", "/rb/watchlist"],
    ["/windows", "riftbound", "/rb/analytics"],
    ["/rankings", "riftbound", "/rb/analytics"],
    ["/rb/pcg", "pokemon", "/pcg"],
    ["/settings", "riftbound", null],
    ["/deals", "mtg", "/mtg"],
    ["/sealed/plan", "riftbound", "/rb"],
    ["/rb/analytics", "pokemon", "/"],
  ])("switchTo %s -> %s = %s", (p, to, want) => expect(switchTo(p, to as Game)).toBe(want));
});

describe("keys (R7, R9)", () => {
  const ev = (o: Partial<{ key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; target: { tagName?: string; isContentEditable?: boolean } | null }>) =>
    ({ key: "", ctrlKey: false, metaKey: false, altKey: false, target: { tagName: "BODY" }, ...o });
  it("slash", () => {
    expect(jumpShortcut(ev({ key: "/" }))).toBe(true);
    expect(jumpShortcut(ev({ key: "/", target: null }))).toBe(true);
    for (const t of ["INPUT", "TEXTAREA", "SELECT"]) expect(jumpShortcut(ev({ key: "/", target: { tagName: t } }))).toBe(false);
    expect(jumpShortcut(ev({ key: "/", target: { tagName: "DIV", isContentEditable: true } }))).toBe(false);
    expect(jumpShortcut(ev({ key: "/", altKey: true }))).toBe(false);
  });
  it("ctrl/cmd+k", () => {
    expect(jumpShortcut(ev({ key: "k", ctrlKey: true, target: { tagName: "INPUT" } }))).toBe(true);
    expect(jumpShortcut(ev({ key: "k", metaKey: true, target: { tagName: "INPUT" } }))).toBe(true);
    expect(jumpShortcut(ev({ key: "k" }))).toBe(false);
  });
  it("nextIndex wraps", () => {
    expect(nextIndex(0, 3, 1)).toBe(1);
    expect(nextIndex(2, 3, 1)).toBe(0);
    expect(nextIndex(0, 3, -1)).toBe(2);
    expect(nextIndex(0, 0, 1)).toBe(0);
    expect(nextIndex(0, 0, -1)).toBe(0);
  });
});
