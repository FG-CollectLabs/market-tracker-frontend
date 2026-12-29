// The top nav and the Jump to… box read from this one list of pages, so a
// page added here shows in both. Plain data and functions (no React) so the
// highlighting, game switch and search can be tested in node.

export type Game = "pokemon" | "riftbound" | "mtg";

export type NavItem = {
  to: string; // path plus optional query: "/watchlist?view=board&copies=graded"
  label: string; // menu text
  hint: string;
  section?: string; // heading inside a dropdown
  name?: string; // Jump's name when it differs from label
  aliases?: string[]; // extra words Jump matches
  match?: Record<string, string>; // query params for highlight; "" = must be absent. Default: the query in `to`
  end?: boolean; // highlight on the exact path only
};

// link: a direct link (items[0]) instead of a dropdown.
export type NavEntry = { label: string; items: NavItem[]; link?: boolean };

export const GAME_NAMES: Record<Game, string> = { pokemon: "Pokémon", riftbound: "Riftbound", mtg: "Magic" };

const WATCHLISTS = "Watchlists";
const SEALED = "Sealed";
const TIMING = "Timing";
const WATCHLIST = "Watchlist";

const BOUGHT: NavEntry = {
  label: "Bought",
  link: true,
  items: [{ to: "/watchlist?view=bought", label: "Bought", name: "Bought to grade", aliases: ["bought"], hint: "Copies you bought, waiting for grading or graded" }],
};

const SETTINGS: NavEntry = {
  label: "Settings",
  items: [
    { to: "/settings", label: "Settings", hint: "Grading costs, fees, value source" },
    { to: "/automation", label: "Automation", hint: "Scheduled jobs and card priority" },
    { to: "/no-data-days", label: "No-data days", aliases: ["outage", "false zero", "no data"], hint: "Days a source had no data (outages, false zeros): see, set or clear them" },
    { to: "/shops", label: "Shops", hint: "Online shops the sealed watchlist checks; shipping and tax per shop" },
    { to: "/developer", label: "Developer", hint: "APIs, architecture, roadmap" },
  ],
};

const MORE_SHARED: NavItem[] = [
  { to: "/graded", label: "Graded coverage", hint: "Admin view of graded-price scrape links and refresh buttons" },
  { to: "/tracked", label: "Tracked", hint: "Tracked sets and their refresh" },
  { to: "/roadmap", label: "Roadmap", hint: "What's planned and done" },
];

const POKEMON: NavEntry[] = [
  {
    label: "Find",
    items: [
      { to: "/", label: "Sets", end: true, hint: "Set browser and data freshness" },
      { section: WATCHLIST, to: "/watchlist", label: "Cards", match: { view: "" }, aliases: ["watchlist"], hint: "Your cards, their targets and hits" },
      { section: WATCHLIST, to: "/watchlist?view=hunting", label: "Hunting", aliases: ["hunt"], hint: "The hunt list board" },
      { section: WATCHLIST, to: "/watchlist?view=consigners", label: "By consigner", hint: "Watchlist cards or the hunt list, per tracked consigner" },
      { section: WATCHLIST, to: "/watchlist?view=finds", label: "Raw finds", hint: "Raw copies worth grading" },
      { section: WATCHLIST, to: "/watchlist?view=board", label: "Consigner board", hint: "Consigner listings: raw, graded and trusted sellers" },
      { section: WATCHLIST, to: "/watchlist?view=cc", label: "Collector Crypt", hint: "Cheap PSA 10s, crack and regrade" },
    ],
  },
  {
    label: "Buy",
    items: [
      { to: "/deals", label: "Deals", hint: "This week's auctions, ending soon, raw sellers" },
      { to: "/prep", label: "Buying prep", hint: "Bid plans for the weekly auctions" },
      { section: WATCHLISTS, to: "/sealed/watchlist", label: "Sealed watchlist", hint: "What you're watching, the cheapest reliable place to buy each, and deals across every shop" },
      { section: WATCHLISTS, to: "/tools/watchlist", label: "Watchlist manager", hint: "Rules for the watchlist and hunt list; audits with an AI reviewer; accept or reject each suggestion" },
      { section: SEALED, to: "/sealed/plan", label: "Sealed plan", hint: "The buying and selling plan by product and set type, why, and what it buys this month" },
      { section: SEALED, to: "/sealed", label: "Sealed TODO", hint: "Sealed products to price or buy" },
      { section: SEALED, to: "/sealed/supply", label: "Supply & demand", hint: "TCGplayer units listed, units sold, days of supply, sell-through and relisting per product" },
      { section: SEALED, to: "/sealed/distribution", label: "Distribution prices", hint: "Store sheets: resale near market, deep under market (distribution-like), reprint backorders" },
      { section: SEALED, to: "/sealed/local-stores", label: "Local stores", hint: "Organized-play stores near home: player discounts, preorder terms, which to build a relationship with" },
      { section: TIMING, to: "/timing", label: "Timing", hint: "Release curves and buy timing" },
      { section: TIMING, to: "/windows", label: "Buy windows", aliases: ["windows"], hint: "When each tier usually bottoms" },
      { section: TIMING, to: "/sealed/timing", label: "Sealed timing", hint: "Priority buys, best plays after release and after a reprint, set-by-set data" },
    ],
  },
  {
    label: "Grade",
    items: [
      { to: "/watchlist?view=profit", label: "Profit per copy", aliases: ["profit"], hint: "Profit per graded copy" },
      { to: "/watchlist?view=board&copies=graded", label: "Crack & regrade", aliases: ["regrade"], hint: "Graded copies on the consigner board worth cracking and regrading" },
      { to: "/pcg", label: "PCG grading", aliases: ["pcg"], hint: "PCG grade odds and PCG vs PSA prices: when PCG pays" },
      { to: "/top-labels", label: "Top-label centering", hint: "What centering earns BGS Black Labels, CGC / PCG Pristine and PSA 10s: the check on the 48/52 contender cut" },
      { to: "/performance/outcomes", label: "Gradability & grades", hint: "Won copies on arrival (truly gradable?), what they graded vs the odds and gem rate when you bought" },
      { to: "/sealed/pack-ev", label: "Graded pack EV", hint: "What a pack and each product of a set is worth when hits are graded if it pays" },
    ],
  },
  {
    label: "Sell",
    items: [
      { to: "/channels", label: "Sell channels", hint: "What cards sell for by platform and consigner" },
      { to: "/channels/comc", label: "COMC payouts", hint: "COMC auction results vs market by price band, and what you keep as store credit, cash or Blowout credit" },
      { to: "/auction-timing", label: "Auction timing", hint: "When to put graded copies into the Fanatics weekly auction: crowding, surges, our copies scored" },
      { to: "/settings/sell-avenues", label: "Sell avenues", hint: "Every place to sell (consigners, marketplaces, Fanatics) and its fees for raw, graded and sealed" },
    ],
  },
  {
    label: "Look back",
    items: [
      { to: "/watchlist?view=bids", label: "Bids & results", hint: "Your bids and how they ended" },
      { to: "/performance/bidding", label: "Bidding", hint: "What wins cost vs raw market, by whether grading was worth it and price band; win rate, your max bids" },
      { to: "/sealed/rejection", label: "Rejected vs homerun", hint: "Products the market rejected early (at or under distribution) vs homeruns: reprints and returns since" },
    ],
  },
  BOUGHT,
  SETTINGS,
  {
    label: "More",
    items: [
      { to: "/rankings", label: "Rankings", hint: "Cards ranked by play" },
      { to: "/promos", label: "Promos", hint: "Card classes: promos, exotics" },
      { to: "/timing/forecast-skill", label: "Forecast skill", hint: "How well each price-forecasting method would have done on past cards: the backtest behind the blended model" },
      { to: "/sealed/backtest", label: "Sealed backtests", hint: "Mechanical buying rules replayed over every set's chart" },
      { to: "/sealed/reprints", label: "Sealed reprints", hint: "Each set's price drops (reprints / waves) to confirm" },
      { to: "/sealed/bigbox", label: "Big-box stock", hint: "Micro Center shelf (via bookmarklet): what's in stock, how far under market, firesales" },
      { to: "/data-checks", label: "Data checks", hint: "English cards from Surging Sparks on: graded prices that look wrong, and whether each set's sales are being collected" },
      ...MORE_SHARED,
    ],
  },
];

const RIFTBOUND: NavEntry[] = [
  {
    label: "Find",
    items: [
      { to: "/rb", label: "Sets", end: true, hint: "Riftbound sets" },
      { to: "/rb/watchlist", label: "Watchlist", hint: "Your Riftbound cards and their live copies" },
    ],
  },
  {
    label: "Buy",
    items: [
      { to: "/rb/deals", label: "Deals", hint: "Raw copies to grade (EV at the listing price), slabs under market" },
      { to: "/rb/auto-watch", label: "Buy-list rules", hint: "Standing rules for which cards are always on the watchlist" },
      { to: "/rb/timing", label: "Timing", hint: "Buy windows card by card, and when each card type bottoms after release" },
      { to: "/rb/sealed", label: "Sealed", hint: "Booster displays, packs, vault bundles, Pre-Rift kits, box sets and decks by set" },
    ],
  },
  {
    label: "Grade",
    items: [
      { to: "/rb/pcg", label: "PCG grading", aliases: ["pcg"], hint: "PCG grade odds and PCG vs PSA prices for Riftbound" },
    ],
  },
  {
    label: "Look back",
    items: [
      { to: "/rb/analytics", label: "Prices & movers", hint: "Price by card type across sets, biggest moves" },
      { to: "/rb/champions", label: "Champions", hint: "Champion tiers from what their chase cards sell for; editable" },
    ],
  },
  BOUGHT,
  SETTINGS,
  { label: "More", items: [...MORE_SHARED] },
];

const MTG: NavEntry[] = [
  { label: "Find", items: [{ to: "/mtg", label: "Sealed", hint: "Magic sealed products by set" }] },
  SETTINGS,
  { label: "More", items: [...MORE_SHARED] },
];

export const MENUS: Record<Game, NavEntry[]> = { pokemon: POKEMON, riftbound: RIFTBOUND, mtg: MTG };

// ---- Game switch (moved from App.tsx unchanged) ----

// Pages that exist in both games, for the switch to land on the same page.
export const TWIN: [string, string][] = [["/watchlist", "/rb/watchlist"], ["/deals", "/rb/deals"], ["/timing", "/rb/timing"], ["/pcg", "/rb/pcg"]];
export const POKEMON_ANALYTICS = ["/rankings", "/channels", "/channels/comc", "/promos", "/windows"];
export const SHARED_PATHS = ["/settings", "/automation", "/no-data-days", "/developer", "/roadmap", "/cards/"];

export function gameOf(path: string, last: Game): Game {
  if (path === "/rb" || path.startsWith("/rb/")) return "riftbound";
  if (path === "/mtg" || path.startsWith("/mtg/") || path.startsWith("/cards/mtg-")) return "mtg";
  if (path.startsWith("/cards/riftbound-")) return "riftbound";
  if (path.startsWith("/cards/")) return "pokemon";
  return SHARED_PATHS.some((p) => path.startsWith(p)) ? last : "pokemon";
}

export function switchTo(path: string, to: Game): string | null {
  if (SHARED_PATHS.some((p) => path.startsWith(p)) && !path.startsWith("/cards/")) return null; // stay; the menus change
  if (to === "mtg") return "/mtg";
  if (to === "riftbound") {
    if (POKEMON_ANALYTICS.some((p) => path.startsWith(p))) return "/rb/analytics";
    return TWIN.find(([a]) => path.startsWith(a))?.[1] ?? "/rb";
  }
  return TWIN.find(([, b]) => path.startsWith(b))?.[0] ?? "/";
}

// The game a page belongs to, or null for pages shared by every game.
export function pageGame(path: string): Game | null {
  if (SHARED_PATHS.some((p) => path.startsWith(p)) && !path.startsWith("/cards/")) return null;
  return gameOf(path, "pokemon");
}

// ---- Highlighting ----

export function splitTo(to: string): { path: string; params: URLSearchParams } {
  const i = to.indexOf("?");
  return i < 0 ? { path: to, params: new URLSearchParams() } : { path: to.slice(0, i), params: new URLSearchParams(to.slice(i + 1)) };
}

function matchOf(item: NavItem): Record<string, string> {
  if (item.match) return item.match;
  const m: Record<string, string> = {};
  splitTo(item.to).params.forEach((v, k) => { m[k] = v; });
  return m;
}

// [exact path, path length, query keys], or null when the item doesn't match.
function score(item: NavItem, pathname: string, params: URLSearchParams): [number, number, number] | null {
  const { path } = splitTo(item.to);
  const exact = pathname === path;
  if (!exact && (item.end || path === "/" || !pathname.startsWith(path + "/"))) return null;
  const m = matchOf(item);
  const keys = Object.keys(m);
  for (const k of keys) if ((params.get(k) ?? "") !== m[k]) return null;
  return [exact ? 1 : 0, path.length, keys.length];
}

// The `to` of the one item to highlight for this URL, or null.
export function activeItem(entries: NavEntry[], pathname: string, search: string): string | null {
  const params = new URLSearchParams(search);
  let best: { to: string; s: [number, number, number] } | null = null;
  for (const e of entries) for (const i of e.items) {
    const s = score(i, pathname, params);
    if (!s) continue;
    if (!best || s[0] > best.s[0] || (s[0] === best.s[0] && (s[1] > best.s[1] || (s[1] === best.s[1] && s[2] > best.s[2])))) best = { to: i.to, s };
  }
  return best?.to ?? null;
}

export function activeGroup(entries: NavEntry[], pathname: string, search: string): string | null {
  const to = activeItem(entries, pathname, search);
  if (to == null) return null;
  return entries.find((e) => e.items.some((i) => i.to === to))?.label ?? null;
}

// ---- Jump to… ----

export type JumpEntry = { to: string; name: string; group: string; section?: string; hint: string; aliases: string[]; game: Game | null };

export function jumpEntries(): JumpEntry[] {
  const seen = new Set<string>();
  const out: JumpEntry[] = [];
  for (const g of ["pokemon", "riftbound", "mtg"] as const) {
    for (const e of MENUS[g]) for (const i of e.items) {
      if (seen.has(i.to)) continue;
      seen.add(i.to);
      out.push({ to: i.to, name: i.name ?? i.label, group: e.label, section: i.section, hint: i.hint, aliases: i.aliases ?? [], game: pageGame(splitTo(i.to).path) });
    }
  }
  return out;
}

export function normalize(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
}

const words = (s: string) => s.split(" ").filter(Boolean);

function tier(e: JumpEntry, q: string, tokens: string[]): number | null {
  const name = normalize(e.name);
  const aliases = e.aliases.map(normalize);
  const own = [name, ...aliases].join(" ");
  const mid = [own, normalize(e.group), normalize(e.section ?? ""), e.game ? normalize(GAME_NAMES[e.game]) : ""].join(" ");
  const all = mid + " " + normalize(e.hint);
  if (!tokens.every((t) => all.includes(t))) return null;
  if (name === q || aliases.includes(q)) return 0;
  const ownWords = words(own);
  if (tokens.every((t) => ownWords.some((w) => w.startsWith(t)))) return 1;
  if (tokens.every((t) => own.includes(t))) return 2;
  if (tokens.every((t) => mid.includes(t))) return 3;
  return 4;
}

// Pages matching the query, best first; [] for an empty query.
export function searchPages(query: string, current: Game, limit = 12): JumpEntry[] {
  const q = normalize(query);
  const tokens = words(q);
  if (tokens.length === 0) return [];
  return jumpEntries()
    .map((e, n) => ({ e, n, t: tier(e, q, tokens) }))
    .filter((x): x is { e: JumpEntry; n: number; t: number } => x.t != null)
    .sort((a, b) => a.t - b.t
      || Number(a.e.game != null && a.e.game !== current) - Number(b.e.game != null && b.e.game !== current)
      || a.n - b.n)
    .slice(0, limit)
    .map((x) => x.e);
}

// Up/Down through n results, wrapping.
export function nextIndex(i: number, n: number, dir: number): number {
  if (n <= 0) return 0;
  return (((i + dir) % n) + n) % n;
}

type KeyLike = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; target: { tagName?: string; isContentEditable?: boolean } | null };

// True when a key press should focus Jump to…: Ctrl/Cmd+K anywhere, or "/"
// when not typing in a field.
export function jumpShortcut(e: KeyLike): boolean {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") return true;
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return false;
  const t = e.target;
  if (!t) return true;
  if (t.isContentEditable) return false;
  return !["INPUT", "TEXTAREA", "SELECT"].includes((t.tagName ?? "").toUpperCase());
}
