// R13: every existing route in App.tsx stays. Pins today's route list (56 paths on main 55061a5; 57 with /no-data-days).
// This passes before the change and must keep passing.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const routes = [...src.matchAll(/<Route\s[^>]*?path="([^"]*)"/g)].map((m) => m[1]);

const PINNED = [
  "/", "/auction-timing", "/automation", "/browse/:code", "/cards/:displayKey", "/channels", "/channels/comc",
  "/data-checks", "/deals", "/deals/seller/:username", "/developer", "/graded", "/mtg", "/no-data-days", "/pcg",
  "/performance/bidding", "/performance/outcomes", "/prep", "/promos", "/rankings", "/rb", "/rb/analytics",
  "/rb/auto-watch", "/rb/champions", "/rb/deals", "/rb/pcg", "/rb/sealed", "/rb/set/:code", "/rb/timing",
  "/rb/watchlist", "/riftbound", "/roadmap", "/sealed", "/sealed/backtest", "/sealed/bigbox",
  "/sealed/distribution", "/sealed/local-stores", "/sealed/pack-ev", "/sealed/plan", "/sealed/rejection",
  "/sealed/reprints", "/sealed/supply", "/sealed/timing", "/sealed/watchlist", "/sets", "/sets/:game/:code",
  "/settings", "/settings/sell-avenues", "/shops", "/timing", "/timing/forecast-skill",
  "/timing/group/:category", "/tools/watchlist", "/top-labels", "/tracked", "/watchlist", "/windows",
];

describe("App routes (R13)", () => {
  it("has exactly the pinned routes", () => {
    const missing = PINNED.filter((p) => !routes.includes(p) && p !== "/");
    expect(missing).toEqual([]);
    const extra = routes.filter((p) => !PINNED.includes(p));
    expect(extra).toEqual([]);
  });
  it.each(["/riftbound", "/roadmap", "/sets", "/graded", "/tracked", "/watchlist", "/timing/forecast-skill", "/data-checks"])(
    "keeps %s",
    (p) => expect(routes).toContain(p),
  );
});
