import { useEffect, useRef, useState } from "react";
import { HashRouter, Link, Navigate, NavLink, Routes, Route, useLocation, useNavigate } from "react-router-dom";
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
import NoDataDaysPage from "./pages/NoDataDaysPage";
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
import { JumpTo } from "./components/JumpTo";
import { MENUS, activeItem, gameOf, switchTo, type Game, type NavEntry } from "./lib/nav";
import { Mark } from "./brand/Mark";
import { COMPANY_NAME, PRODUCT_NAME } from "./brand/brand";

// The nav: a game switch, then the job groups (Find, Buy, Grade, Sell, Look
// back), the Bought link, Settings and More. The menu data, highlighting and
// game switch live in lib/nav.ts, which Jump to… reads too.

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

function NavGroup({ g, activeTo }: { g: NavEntry; activeTo: string | null }) {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(0);
  const loc = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [loc.pathname, loc.search]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    // The panel is fixed-positioned: close it if the row scrolls or the window resizes under it.
    const shut = () => setOpen(false);
    const row = ref.current?.parentElement;
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", shut);
    row?.addEventListener("scroll", shut);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("resize", shut);
      row?.removeEventListener("scroll", shut);
    };
  }, [open]);
  const show = (v: boolean) => {
    if (v && btn.current) {
      const r = btn.current.getBoundingClientRect();
      setLeft(Math.max(8, Math.min(r.left, window.innerWidth - 288 - 8)));
    }
    setOpen(v);
  };
  const active = activeTo != null && g.items.some((i) => i.to === activeTo);
  return (
    <div ref={ref} className="shrink-0" onPointerEnter={(e) => e.pointerType === "mouse" && show(true)} onPointerLeave={(e) => e.pointerType === "mouse" && show(false)}>
      <button ref={btn} onClick={() => show(!open)} aria-expanded={open} aria-haspopup="menu"
        className={`text-sm flex items-center gap-1 py-3 whitespace-nowrap ${active ? "text-white" : "text-gray-400 hover:text-gray-200"}`}>
        {g.label}<span className={`text-[9px] transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
        <div role="menu" style={{ left }} className="fixed top-12 -mt-1 w-72 max-w-[calc(100vw-1rem)] max-h-[80vh] overflow-y-auto rounded-lg border border-gray-800 bg-gray-900 shadow-xl py-1 z-40">
          {g.items.map((i, n) => {
            const on = i.to === activeTo;
            return [
              i.section && i.section !== g.items[n - 1]?.section && (
                <div key={`${i.section}-h`} role="presentation" className={`px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-gray-500 ${n > 0 ? "mt-1 border-t border-gray-800" : ""}`}>{i.section}</div>
              ),
              <Link key={i.to} to={i.to} role="menuitem" aria-current={on ? "page" : undefined} onClick={() => setOpen(false)}
                className={`block px-3 py-2 ${on ? "bg-gray-800/80" : "hover:bg-gray-800/60"}`}>
                <div className={`text-sm ${on ? "text-white" : "text-gray-200"}`}>{i.label}</div>
                <div className="text-[11px] text-gray-500">{i.hint}</div>
              </Link>,
            ];
          })}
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
  const nav = MENUS[game];
  const activeTo = activeItem(nav, loc.pathname, loc.search);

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
      <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {nav.map((g) => g.link
          ? <Link key={g.label} to={g.items[0].to} aria-current={g.items[0].to === activeTo ? "page" : undefined} title={g.items[0].hint}
              className={`shrink-0 whitespace-nowrap text-sm ${g.items[0].to === activeTo ? "text-white" : "text-gray-400 hover:text-gray-200 transition-colors"}`}>{g.label}</Link>
          : <NavGroup key={g.label} g={g} activeTo={activeTo} />)}
      </div>
      <JumpTo game={game} />
      <div className="shrink-0"><SignIn /></div>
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
            <Route path="/no-data-days" element={<NoDataDaysPage />} />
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
