import { useEffect, useRef, useState } from "react";
import { HashRouter, Navigate, NavLink, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import SetsPage from "./pages/SetsPage";
import SetDetailPage from "./pages/SetDetailPage";
import CardDetailPage from "./pages/CardDetailPage";
import GradedCoveragePage from "./pages/GradedCoveragePage";
import TrackedPage from "./pages/TrackedPage";
import BrowsePage from "./pages/BrowsePage";
import RiftboundPage from "./pages/RiftboundPage";
import RiftboundSetPage from "./pages/RiftboundSetPage";
import RiftboundAnalyticsPage from "./pages/RiftboundAnalyticsPage";
import RiftboundWatchlistPage from "./pages/RiftboundWatchlistPage";
import RiftboundDealsPage from "./pages/RiftboundDealsPage";
import RiftboundTimingPage from "./pages/RiftboundTimingPage";
import RiftboundChampionsPage from "./pages/RiftboundChampionsPage";
import RiftboundAutoWatchPage from "./pages/RiftboundAutoWatchPage";
import PcgPage from "./pages/PcgPage";
import TopLabelPage from "./pages/TopLabelPage";
import SellerPage from "./pages/SellerPage";
import DealsPage from "./pages/DealsPage";
import BuyWindowsPage from "./pages/BuyWindowsPage";
import BuyingPrepPage from "./pages/BuyingPrepPage";
import ForecastSkillPage from "./pages/ForecastSkillPage";
import MTGSealedPage from "./pages/MTGSealedPage";
import TimingPage from "./pages/TimingPage";
import SettingsPage from "./pages/SettingsPage";
import RankingsPage from "./pages/RankingsPage";
import GroupPage from "./pages/GroupPage";
import CardClassesPage from "./pages/CardClassesPage";
import RoadmapPage from "./pages/RoadmapPage";
import ChannelsPage from "./pages/ChannelsPage";
import WatchlistPage from "./pages/WatchlistPage";
import WatchManagerPage from "./pages/WatchManagerPage";
import SellAvenuesPage from "./pages/SellAvenuesPage";
import AutomationPage from "./pages/AutomationPage";
import SealedTodoPage from "./pages/SealedTodoPage";
import SealedTimingPage from "./pages/SealedTimingPage";
import SealedSupplyPage from "./pages/SealedSupplyPage";
import SealedDistributionPage from "./pages/SealedDistributionPage";
import LocalStoresPage from "./pages/LocalStoresPage";
import SealedRejectionPage from "./pages/SealedRejectionPage";
import BigBoxPage from "./pages/BigBoxPage";
import PerfBiddingPage from "./pages/PerfBiddingPage";
import ComcPage from "./pages/ComcPage";
import PerfOutcomesPage from "./pages/PerfOutcomesPage";
import SealedReprintsPage from "./pages/SealedReprintsPage";
import PackEVPage from "./pages/PackEVPage";
import SealedBacktestPage from "./pages/SealedBacktestPage";
import AuctionTimingPage from "./pages/AuctionTimingPage";
import SealedWatchlistPage from "./pages/SealedWatchlistPage";
import SealedPlanPage from "./pages/SealedPlanPage";
import ShopsPage from "./pages/ShopsPage";
import DataChecksPage from "./pages/DataChecksPage";
import { SignIn } from "./components/SignIn";
import { Mark } from "./brand/Mark";
import { COMPANY_NAME, PRODUCT_NAME } from "./brand/brand";

// The nav: a game switch (Pokémon / Riftbound), then a few groups, each a
// dropdown of pages (Sets and Developer stand alone). A group shows as
// active when one of its pages is open. Each game has its own Sets, Buying
// and Analytics pages; Settings are shared.
// section: a heading the dropdown groups items under (Singles & graded / Sealed)
type NavItem = { to: string; label: string; hint: string; section?: string };
type NavEntry = { label: string; to?: string; items?: NavItem[] };
const SINGLES = "Singles & graded";
const SEALED = "Sealed";
const PERFORMANCE = "Performance";
type Game = "pokemon" | "riftbound" | "mtg";

const SHARED: NavEntry[] = [
  {
    label: "Settings",
    items: [
      { to: "/settings", label: "Settings", hint: "Grading costs, fees, value source" },
      { to: "/settings/sell-avenues", label: "Sell avenues", hint: "Every place to sell (consigners, marketplaces, Fanatics) and its fees for raw, graded and sealed" },
      { to: "/automation", label: "Automation", hint: "Scheduled jobs and card priority" },
      { to: "/shops", label: "Shops", hint: "Online shops the sealed watchlist checks; shipping and tax per shop" },
      { to: "/developer", label: "Developer", hint: "APIs, architecture, roadmap" },
    ],
  },
  { label: "Developer", to: "/developer" }, // also under Settings: phones hide this one
];

const NAV_RIFTBOUND: NavEntry[] = [
  { label: "Sets", to: "/rb" },
  {
    label: "Buying",
    items: [
      { to: "/rb/watchlist", label: "Watchlist", hint: "Your Riftbound cards and their live copies" },
      { to: "/rb/deals", label: "Deals", hint: "Raw copies to grade (EV at the listing price), slabs under market" },
      { to: "/rb/auto-watch", label: "Buy-list rules", hint: "Standing rules for which cards are always on the watchlist" },
    ],
  },
  {
    label: "Analytics",
    items: [
      { to: "/rb/timing", label: "Timing", hint: "Buy windows card by card, and when each card type bottoms after release" },
      { to: "/rb/sealed", label: "Sealed", hint: "Booster displays, packs, vault bundles, Pre-Rift kits, box sets and decks by set" },
      { to: "/rb/champions", label: "Champions", hint: "Champion tiers from what their chase cards sell for; editable" },
      { to: "/rb/analytics", label: "Prices & movers", hint: "Price by card type across sets, biggest moves" },
      { to: "/rb/pcg", label: "PCG grading", hint: "PCG grade odds and PCG vs PSA prices for Riftbound" },
    ],
  },
  ...SHARED,
];

const NAV_MTG: NavEntry[] = [
  { label: "Sealed", to: "/mtg" },
  ...SHARED,
];

// Pages that exist in both games, for the switch to land on the same page.
const TWIN: [string, string][] = [["/watchlist", "/rb/watchlist"], ["/deals", "/rb/deals"], ["/timing", "/rb/timing"], ["/pcg", "/rb/pcg"]];
const POKEMON_ANALYTICS = ["/rankings", "/channels", "/channels/comc", "/promos", "/windows"];
const SHARED_PATHS = ["/settings", "/automation", "/developer", "/roadmap", "/cards/"];

function gameOf(path: string, last: Game): Game {
  if (path === "/rb" || path.startsWith("/rb/")) return "riftbound";
  if (path === "/mtg" || path.startsWith("/mtg/") || path.startsWith("/cards/mtg-")) return "mtg";
  if (path.startsWith("/cards/riftbound-")) return "riftbound";
  if (path.startsWith("/cards/")) return "pokemon";
  return SHARED_PATHS.some((p) => path.startsWith(p)) ? last : "pokemon";
}

function switchTo(path: string, to: Game): string | null {
  if (SHARED_PATHS.some((p) => path.startsWith(p)) && !path.startsWith("/cards/")) return null; // stay; the menus change
  if (to === "mtg") return "/mtg";
  if (to === "riftbound") {
    if (POKEMON_ANALYTICS.some((p) => path.startsWith(p))) return "/rb/analytics";
    return TWIN.find(([a]) => path.startsWith(a))?.[1] ?? "/rb";
  }
  return TWIN.find(([, b]) => path.startsWith(b))?.[0] ?? "/";
}

const LAST_GAME = "nav.game";
function readLast(): Game {
  try {
    const g = localStorage.getItem(LAST_GAME);
    return g === "riftbound" || g === "mtg" ? g : "pokemon";
  } catch { return "pokemon"; }
}

function GameSwitch({ game, onPick }: { game: Game; onPick: (g: Game) => void }) {
  return (
    <div className="flex rounded-md border border-gray-800 overflow-hidden text-xs shrink-0" role="tablist" aria-label="Game">
      {(["pokemon", "riftbound", "mtg"] as const).map((g) => (
        <button key={g} role="tab" aria-selected={game === g} onClick={() => onPick(g)}
          className={`px-2 py-1 ${game === g ? ({ pokemon: "bg-yellow-900/60 text-yellow-200", riftbound: "bg-sky-900/60 text-sky-200", mtg: "bg-orange-900/60 text-orange-200" })[g] : "text-gray-400 hover:text-gray-200"}`}>
          {({ pokemon: "Pokémon", riftbound: "Riftbound", mtg: "Magic" })[g]}
        </button>
      ))}
    </div>
  );
}

const NAV: NavEntry[] = [
  { label: "Sets", to: "/" },
  {
    label: "Buying",
    items: [
      { section: SINGLES, to: "/watchlist", label: "Watchlist", hint: "Your cards, their targets and hits; by consigner; hunt list; consigner board" },
      { section: SINGLES, to: "/deals", label: "Deals", hint: "This week's auctions, ending soon, raw sellers" },
      { section: SINGLES, to: "/prep", label: "Buying prep", hint: "Bid plans for the weekly auctions" },
      { section: SEALED, to: "/sealed/watchlist", label: "Sealed watchlist", hint: "What you're watching, the cheapest reliable place to buy each, and deals across every shop" },
      { section: SEALED, to: "/sealed/plan", label: "Sealed plan", hint: "The buying and selling plan by product and set type, why, and what it buys this month" },
      { section: SEALED, to: "/sealed", label: "Sealed TODO", hint: "Sealed products to price or buy" },
    ],
  },
  {
    label: "Analytics",
    items: [
      { section: SINGLES, to: "/timing", label: "Timing", hint: "Release curves and buy timing" },
      { section: SINGLES, to: "/windows", label: "Buy windows", hint: "When each tier usually bottoms" },
      { section: SINGLES, to: "/timing/forecast-skill", label: "Forecast skill", hint: "How well each price-forecasting method would have done on past cards: the backtest behind the blended model" },
      { section: SINGLES, to: "/rankings", label: "Rankings", hint: "Cards ranked by play" },
      { section: SINGLES, to: "/promos", label: "Promos", hint: "Card classes: promos, exotics" },
      { section: SINGLES, to: "/pcg", label: "PCG grading", hint: "PCG grade odds and PCG vs PSA prices: when PCG pays" },
      { section: SINGLES, to: "/top-labels", label: "Top-label centering", hint: "What centering earns BGS Black Labels, CGC / PCG Pristine and PSA 10s: the check on the 48/52 contender cut" },
      { section: SINGLES, to: "/channels", label: "Sell channels", hint: "What cards sell for by platform and consigner" },
      { section: SINGLES, to: "/channels/comc", label: "COMC payouts", hint: "COMC auction results vs market by price band, and what you keep as store credit, cash or Blowout credit" },
      { section: SINGLES, to: "/auction-timing", label: "Auction timing", hint: "When to put graded copies into the Fanatics weekly auction: crowding, surges, our copies scored" },
      { section: SINGLES, to: "/data-checks", label: "Data checks", hint: "English cards from Surging Sparks on: graded prices that look wrong, and whether each set's sales are being collected" },
      { section: PERFORMANCE, to: "/performance/bidding", label: "Bidding", hint: "What wins cost vs raw market, by whether grading was worth it and price band; win rate, your max bids" },
      { section: PERFORMANCE, to: "/performance/outcomes", label: "Gradability & grades", hint: "Won copies on arrival (truly gradable?), what they graded vs the odds and gem rate when you bought" },
      { section: SEALED, to: "/sealed/timing", label: "Sealed timing", hint: "Priority buys, best plays after release and after a reprint, set-by-set data" },
      { section: SEALED, to: "/sealed/reprints", label: "Sealed reprints", hint: "Each set's price drops (reprints / waves) to confirm" },
      { section: SEALED, to: "/sealed/supply", label: "Supply & demand", hint: "TCGplayer units listed, units sold, days of supply, sell-through and relisting per product" },
      { section: SEALED, to: "/sealed/rejection", label: "Rejected vs homerun", hint: "Products the market rejected early (at or under distribution) vs homeruns: reprints and returns since" },
      { section: SEALED, to: "/sealed/distribution", label: "Distribution prices", hint: "Store sheets: resale near market, deep under market (distribution-like), reprint backorders" },
      { section: SEALED, to: "/sealed/bigbox", label: "Big-box stock", hint: "Micro Center shelf (via bookmarklet): what's in stock, how far under market, firesales" },
      { section: SEALED, to: "/sealed/local-stores", label: "Local stores", hint: "Organized-play stores near home: player discounts, preorder terms, which to build a relationship with" },
      { section: SEALED, to: "/sealed/backtest", label: "Sealed backtests", hint: "Mechanical buying rules replayed over every set's chart" },
      { section: SEALED, to: "/sealed/pack-ev", label: "Graded pack EV", hint: "What a pack and each product of a set is worth when hits are graded if it pays" },
    ],
  },
  {
    label: "Tools",
    items: [
      { to: "/tools/watchlist", label: "Watchlist manager", hint: "Rules for the watchlist and hunt list; audits with an AI reviewer; accept or reject each suggestion" },
    ],
  },
  ...SHARED,
];

function NavGroup({ g }: { g: NavEntry }) {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [loc.pathname, loc.search]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const active = g.items?.some((i) => loc.pathname === i.to || loc.pathname.startsWith(i.to + "/")) ?? false;
  return (
    <div ref={ref} className="relative" onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(true)} onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(false)}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu"
        className={`text-sm flex items-center gap-1 py-3 ${active ? "text-white" : "text-gray-400 hover:text-gray-200"}`}>
        {g.label}<span className={`text-[9px] transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-full -mt-1 w-72 max-h-[80vh] overflow-y-auto rounded-lg border border-gray-800 bg-gray-900 shadow-xl py-1 z-40">
          {g.items!.map((i, n) => [
            i.section && i.section !== g.items![n - 1]?.section && (
              <div key={`${i.section}-h`} role="presentation" className={`px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-gray-500 ${n > 0 ? "mt-1 border-t border-gray-800" : ""}`}>{i.section}</div>
            ),
            <NavLink key={i.to} to={i.to} role="menuitem"
              className={({ isActive }) => `block px-3 py-2 ${isActive ? "bg-gray-800/80" : "hover:bg-gray-800/60"}`}>
              {({ isActive }) => (
                <>
                  <div className={`text-sm ${isActive ? "text-white" : "text-gray-200"}`}>{i.label}</div>
                  <div className="text-[11px] text-gray-500">{i.hint}</div>
                </>
              )}
            </NavLink>,
          ])}
        </div>
      )}
    </div>
  );
}

function Nav() {
  const loc = useLocation();
  const navigate = useNavigate();
  const [last, setLast] = useState<Game>(readLast);
  const game = gameOf(loc.pathname, last);
  useEffect(() => {
    if (game === last) return;
    setLast(game);
    try { localStorage.setItem(LAST_GAME, game); } catch { /* ignore */ }
  }, [game, last]);
  const pick = (g: Game) => {
    setLast(g);
    try { localStorage.setItem(LAST_GAME, g); } catch { /* ignore */ }
    const to = switchTo(loc.pathname, g);
    if (to) navigate(to);
  };
  const nav = game === "riftbound" ? NAV_RIFTBOUND : game === "mtg" ? NAV_MTG : NAV;
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    isActive
      ? "text-white text-sm"
      : "text-gray-400 hover:text-gray-200 text-sm transition-colors";

  return (
    <nav className="h-12 border-b border-gray-800 px-3 sm:px-6 flex items-center gap-3 sm:gap-6 sticky top-0 bg-gray-950 z-30 print:hidden">
      <NavLink to={game === "riftbound" ? "/rb" : game === "mtg" ? "/mtg" : "/"} className="flex items-center gap-2 shrink-0" title={`${PRODUCT_NAME} · ${COMPANY_NAME}`}>
        <Mark height={32} />
        <span className="hidden sm:flex flex-col leading-none">
          <span className="font-bold text-white tracking-tight text-sm">{PRODUCT_NAME}</span>
          <span className="mt-0.5 text-[8px] font-semibold tracking-[0.2em] text-gray-400 uppercase">{COMPANY_NAME}</span>
        </span>
      </NavLink>
      <GameSwitch game={game} onPick={pick} />
      {nav.map((g) => g.to
        ? <NavLink key={g.label} to={g.to} end={g.to === "/" || g.to === "/rb"} className={(a) => `${linkCls(a)} ${g.to === "/developer" ? "hidden sm:inline" : ""}`}>{g.label}</NavLink>
        : <NavGroup key={g.label} g={g} />)}
      <div className="ml-auto"><SignIn /></div>
    </nav>
  );
}

export default function App() {
  return (
    <HashRouter>
      <div className="min-h-screen flex flex-col bg-gray-950 print:bg-white">
        <Nav />
        <main className="flex-1 p-4 lg:p-6 w-full min-w-0">
          <Routes>
            <Route path="/" element={<BrowsePage />} />
            <Route path="/browse/:code" element={<TrackedPage />} />
            <Route path="/rb" element={<RiftboundPage />} />
            <Route path="/rb/set/:code" element={<RiftboundSetPage />} />
            <Route path="/rb/analytics" element={<RiftboundAnalyticsPage />} />
            <Route path="/rb/timing" element={<RiftboundTimingPage />} />
            <Route path="/rb/sealed" element={<MTGSealedPage game="riftbound" />} />
            <Route path="/rb/champions" element={<RiftboundChampionsPage />} />
            <Route path="/rb/auto-watch" element={<RiftboundAutoWatchPage />} />
            <Route path="/rb/pcg" element={<PcgPage game="riftbound" />} />
            <Route path="/pcg" element={<PcgPage game="pokemon" />} />
            <Route path="/top-labels" element={<TopLabelPage />} />
            <Route path="/rb/watchlist" element={<RiftboundWatchlistPage />} />
            <Route path="/rb/deals" element={<RiftboundDealsPage />} />
            <Route path="/riftbound" element={<Navigate to="/rb" replace />} />
            <Route path="/mtg" element={<MTGSealedPage />} />
            <Route path="/deals" element={<DealsPage />} />
            <Route path="/deals/seller/:username" element={<SellerPage />} />
            <Route path="/windows" element={<BuyWindowsPage />} />
            <Route path="/data-checks" element={<DataChecksPage />} />
            <Route path="/timing" element={<TimingPage />} />
            <Route path="/timing/group/:category" element={<GroupPage />} />
            <Route path="/timing/forecast-skill" element={<ForecastSkillPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/settings/sell-avenues" element={<SellAvenuesPage />} />
            <Route path="/rankings" element={<RankingsPage />} />
            <Route path="/promos" element={<CardClassesPage />} />
            <Route path="/developer" element={<RoadmapPage />} />
            <Route path="/sealed" element={<SealedTodoPage />} />
            <Route path="/sealed/timing" element={<SealedTimingPage />} />
            <Route path="/sealed/reprints" element={<SealedReprintsPage />} />
            <Route path="/sealed/supply" element={<SealedSupplyPage />} />
            <Route path="/sealed/distribution" element={<SealedDistributionPage />} />
            <Route path="/sealed/local-stores" element={<LocalStoresPage />} />
            <Route path="/sealed/rejection" element={<SealedRejectionPage />} />
            <Route path="/sealed/bigbox" element={<BigBoxPage />} />
            <Route path="/performance/bidding" element={<PerfBiddingPage />} />
            <Route path="/performance/outcomes" element={<PerfOutcomesPage />} />
            <Route path="/sealed/backtest" element={<SealedBacktestPage />} />
            <Route path="/sealed/pack-ev" element={<PackEVPage />} />
            <Route path="/auction-timing" element={<AuctionTimingPage />} />
            <Route path="/sealed/watchlist" element={<SealedWatchlistPage />} />
            <Route path="/sealed/plan" element={<SealedPlanPage />} />
            <Route path="/shops" element={<ShopsPage />} />
            <Route path="/roadmap" element={<RoadmapPage />} />
            <Route path="/watchlist" element={<WatchlistPage />} />
            <Route path="/tools/watchlist" element={<WatchManagerPage />} />
            <Route path="/channels" element={<ChannelsPage />} />
            <Route path="/channels/comc" element={<ComcPage />} />
            <Route path="/prep" element={<BuyingPrepPage />} />
            <Route path="/automation" element={<AutomationPage />} />
            {/* Old catalog list; the home page's "Show untracked sets" replaces it. */}
            <Route path="/sets" element={<SetsPage />} />
            <Route path="/sets/:game/:code" element={<SetDetailPage />} />
            <Route path="/cards/:displayKey" element={<CardDetailPage />} />
            {/* Not in the nav: admin view of scrape links and refresh buttons. */}
            <Route path="/graded" element={<GradedCoveragePage />} />
            <Route path="/tracked" element={<TrackedPage />} />
          </Routes>
        </main>
      </div>
    </HashRouter>
  );
}
