import GemRateUpload from "../components/GemRateUpload";
import PCRefresh from "../components/PCRefresh";
import PopPaste from "../components/PopPaste";
import HuntTab from "../components/HuntTab";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import GradeProfitPanel from "../components/GradeProfitPanel";
import {
  fetchMarket,
  fetchCards,
  fetchSealed,
  fetchSet,
  fetchSetGraded,
  toggleGradedWatch,
  type CardMarketRow,
  type SealedMarketRow,
  type CardRow,
  type SealedRow,
  type SetRow,
  type ROICard,
  fetchSettings,
} from "../lib/api";
import { Spinner, ErrorMsg } from "../components/Spinner";
import { PriceCell, SourceBadge } from "../components/PriceCell";
import { formatCents, formatPct, evColor, GRADING_FEES } from "../lib/roi";
import { gradeEv, type GradeEvResult, type GraderCfg, type GraderEv } from "../lib/gradeEv";
import { useGamePrefs } from "../lib/prefs";
import { getPokemonSetId, ptcgioCardUrl } from "../lib/ptcgio";
import { AsOf, FreshnessChips, StaleBlockLine } from "../components/AsOf";
import { newest } from "../lib/freshness";

// ---- shared ----------------------------------------------------------------

type Tab = "market" | "cards" | "sealed" | "graded" | "hunt" | "profit";

function TabBar({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  const tabs: { id: Tab; label: string }[] = [
    { id: "market", label: "Market" },
    { id: "cards", label: "Cards" },
    { id: "sealed", label: "Sealed" },
    { id: "graded", label: "Graded ROI" },
    { id: "hunt", label: "Hunt list" },
    { id: "profit", label: "Profit per copy" },
  ];
  return (
    <div className="flex gap-1 border-b border-gray-800 mb-6 overflow-x-auto">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            active === t.id
              ? "border-indigo-500 text-white"
              : "border-transparent text-gray-400 hover:text-gray-200"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ---- Rarity filter chips ---------------------------------------------------

function RarityChips({
  rarities,
  hidden,
  onToggle,
}: {
  rarities: string[];
  hidden: string[];
  onToggle: (r: string) => void;
}) {
  if (rarities.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 items-center">
      <span className="text-xs text-gray-500 shrink-0">Rarities:</span>
      {rarities.map((r) => {
        const active = !hidden.includes(r);
        return (
          <button
            key={r}
            onClick={() => onToggle(r)}
            className={`px-2 py-0.5 rounded text-xs font-medium border transition-colors ${
              active
                ? "border-indigo-600 bg-indigo-900/40 text-indigo-300"
                : "border-gray-700 bg-gray-900 text-gray-600 line-through"
            }`}
          >
            {r}
          </button>
        );
      })}
    </div>
  );
}

// ---- Card thumbnail (Pokemon TCG IO, lazy) ---------------------------------

function CardThumb({
  card,
  ptcgioSetId,
}: {
  card: CardRow;
  ptcgioSetId: string | null;
}) {
  if (card.image_url) {
    return (
      <img
        src={card.image_url}
        alt={card.name}
        className="w-8 h-11 object-cover rounded shadow-sm"
        loading="lazy"
      />
    );
  }
  if (!ptcgioSetId) {
    return <div className="w-8 h-11 rounded bg-gray-800" />;
  }
  const src = ptcgioCardUrl(ptcgioSetId, card.number);
  return (
    <img
      src={src}
      alt={card.name}
      className="w-8 h-11 object-cover rounded shadow-sm"
      loading="lazy"
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).style.display = "none";
      }}
    />
  );
}

// ---- Market tab ------------------------------------------------------------

type MarketSortKey = "number" | "name" | "market_price" | "lowest_price";

function MarketTab({ game, code }: { game: string; code: string }) {
  const [data, setData] = useState<{ cards: CardMarketRow[]; sealed: SealedMarketRow[] } | null>(null);
  const [source, setSource] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [ptcgioSetId, setPtcgioSetId] = useState<string | null>(null);

  const [prefs, updatePrefs] = useGamePrefs(game);

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetchMarket(game, code, source || undefined)
      .then((r) => setData({ cards: r.cards, sealed: r.sealed }))
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [game, code, source]);

  // Resolve Pokemon TCG IO set ID via set name
  useEffect(() => {
    if (game !== "pokemon") return;
    fetchSet(game, code)
      .then((s) => getPokemonSetId(s.name))
      .then((id) => setPtcgioSetId(id))
      .catch(() => {});
  }, [game, code]);

  const allRarities = useMemo(() => {
    if (!data) return [];
    const seen = new Set<string>();
    for (const c of data.cards) {
      if (c.rarity) seen.add(c.rarity);
    }
    return [...seen].sort();
  }, [data]);

  function toggleRarity(r: string) {
    const next = prefs.hiddenRarities.includes(r)
      ? prefs.hiddenRarities.filter((x) => x !== r)
      : [...prefs.hiddenRarities, r];
    updatePrefs({ hiddenRarities: next });
  }

  function toggleSort(key: MarketSortKey) {
    if (prefs.marketSortKey === key) {
      updatePrefs({ marketSortDir: prefs.marketSortDir === "desc" ? "asc" : "desc" });
    } else {
      updatePrefs({ marketSortKey: key, marketSortDir: key === "number" ? "asc" : "desc" });
    }
  }

  const filteredCards = useMemo(() => {
    if (!data) return [];
    const q = search.toLowerCase();
    return data.cards.filter((c) => {
      if (prefs.hiddenRarities.length > 0 && c.rarity && prefs.hiddenRarities.includes(c.rarity)) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.number.includes(q)) return false;
      return true;
    });
  }, [data, search, prefs.hiddenRarities]);

  const sortedCards = useMemo(() => {
    const dir = prefs.marketSortDir === "desc" ? -1 : 1;
    return [...filteredCards].sort((a, b) => {
      const sk = prefs.marketSortKey as MarketSortKey;
      if (sk === "number") {
        const na = parseFloat(a.number) || 0;
        const nb = parseFloat(b.number) || 0;
        return dir * (na - nb);
      }
      if (sk === "name") return dir * a.name.localeCompare(b.name);
      if (sk === "market_price") {
        const pa = a.latest_price?.market_price_cents ?? -1;
        const pb = b.latest_price?.market_price_cents ?? -1;
        return dir * (pa - pb);
      }
      if (sk === "lowest_price") {
        const pa = a.latest_price?.lowest_price_cents ?? -1;
        const pb = b.latest_price?.lowest_price_cents ?? -1;
        return dir * (pa - pb);
      }
      return 0;
    });
  }, [filteredCards, prefs.marketSortKey, prefs.marketSortDir]);

  if (loading) return <Spinner />;
  if (error) return <ErrorMsg msg={error} />;
  if (!data) return null;

  function SortTh({ label, col, right }: { label: string; col: MarketSortKey; right?: boolean }) {
    const active = prefs.marketSortKey === col;
    return (
      <th
        className={`px-3 py-2.5 font-medium cursor-pointer select-none whitespace-nowrap
          ${right ? "text-right" : "text-left"}
          ${active ? "text-white" : "text-gray-400 hover:text-gray-200"}`}
        onClick={() => toggleSort(col)}
      >
        {label} {active ? (prefs.marketSortDir === "desc" ? "↓" : "↑") : ""}
      </th>
    );
  }

  const showImages = game === "pokemon";

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="flex gap-3 flex-wrap">
        <input
          type="search"
          placeholder="Search cards…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="bg-gray-900 border border-gray-700 rounded px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500 w-60"
        />
        <select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className="bg-gray-900 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:border-indigo-500"
        >
          <option value="">Any source</option>
          <option value="tcgplayer">TCGPlayer</option>
          <option value="ebay">eBay</option>
          <option value="manapool">Manapool</option>
          <option value="pricecharting">PriceCharting</option>
        </select>
      </div>
      <RarityChips rarities={allRarities} hidden={prefs.hiddenRarities} onToggle={toggleRarity} />

      {/* Cards table */}
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-widest text-gray-500 mb-2">
          Cards ({sortedCards.length})
        </h2>
        <div className="rounded-lg border border-gray-800 overflow-x-auto">
          <table className="w-full text-sm min-w-[700px]">
            <thead className="bg-gray-900 text-gray-400 text-xs">
              <tr>
                {showImages && <th className="w-10 px-2 py-2.5" />}
                <SortTh label="#" col="number" />
                <SortTh label="Card" col="name" />
                <th className="text-left px-3 py-2.5 font-medium">Rarity</th>
                <SortTh label="Market" col="market_price" right />
                <SortTh label="Lowest" col="lowest_price" right />
                <th className="text-left px-3 py-2.5 font-medium">Source</th>
                <th className="text-left px-3 py-2.5 font-medium">Week</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60">
              {sortedCards.map((c) => (
                <tr key={c.id} className="hover:bg-gray-900/40 transition-colors">
                  {showImages && (
                    <td className="px-2 py-1.5">
                      <CardThumb card={c} ptcgioSetId={ptcgioSetId} />
                    </td>
                  )}
                  <td className="px-3 py-2.5 text-gray-500 tabular-nums text-xs">{c.number}</td>
                  <td className="px-3 py-2.5">
                    <Link
                      to={`/cards/${encodeURIComponent(c.display_key)}`}
                      className="font-medium text-white hover:text-indigo-300 transition-colors"
                    >
                      {c.name}
                      {c.finish && (
                        <span className="ml-1.5 text-xs text-gray-500">{c.finish}</span>
                      )}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-gray-500 text-xs">{c.rarity ?? "—"}</td>
                  <td className="px-3 py-2.5 text-right">
                    <PriceCell cents={c.latest_price?.market_price_cents} className="text-gray-200 text-xs" />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <PriceCell cents={c.latest_price?.lowest_price_cents} className="text-gray-400 text-xs" />
                  </td>
                  <td className="px-3 py-2.5">
                    {c.latest_price ? <SourceBadge source={c.latest_price.source} /> : <span className="text-gray-600 text-xs">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-gray-500 tabular-nums text-xs">
                    {c.latest_price?.week_start_date ?? "—"}
                  </td>
                </tr>
              ))}
              {sortedCards.length === 0 && (
                <tr>
                  <td colSpan={showImages ? 8 : 7} className="px-3 py-8 text-center text-gray-500 text-sm">
                    {search ? "No cards match your search." : "No cards found for this set."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sealed table */}
      {(data.sealed?.length ?? 0) > 0 && (
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-widest text-gray-500 mb-2">
            Sealed ({data.sealed.length})
          </h2>
          <div className="rounded-lg border border-gray-800 overflow-x-auto">
            <table className="w-full text-sm min-w-[600px]">
              <thead className="bg-gray-900 text-gray-400 text-xs">
                <tr>
                  <th className="text-left px-3 py-2.5 font-medium">Product</th>
                  <th className="text-left px-3 py-2.5 font-medium">Type</th>
                  <th className="text-right px-3 py-2.5 font-medium">MSRP</th>
                  <th className="text-right px-3 py-2.5 font-medium">Market</th>
                  <th className="text-right px-3 py-2.5 font-medium">Lowest</th>
                  <th className="text-left px-3 py-2.5 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/60">
                {data.sealed.map((s) => (
                  <tr key={s.id} className="hover:bg-gray-900/40 transition-colors">
                    <td className="px-3 py-2.5 font-medium text-white">
                      {s.name}
                      {s.qualifier && (
                        <span className="ml-1.5 text-xs text-gray-500">{s.qualifier}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-gray-400 text-xs">{s.product_type.replace("_", " ")}</td>
                    <td className="px-3 py-2.5 text-right">
                      <PriceCell cents={s.msrp_cents} className="text-gray-500 text-xs" />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <PriceCell cents={s.latest_price?.market_price_cents} className="text-gray-200 text-xs" />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <PriceCell cents={s.latest_price?.lowest_price_cents} className="text-gray-400 text-xs" />
                    </td>
                    <td className="px-3 py-2.5">
                      {s.latest_price ? <SourceBadge source={s.latest_price.source} /> : <span className="text-gray-600 text-xs">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Cards tab -------------------------------------------------------------

function CardsTab({ game, code }: { game: string; code: string }) {
  const [cards, setCards] = useState<CardRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [ptcgioSetId, setPtcgioSetId] = useState<string | null>(null);

  const [prefs, updatePrefs] = useGamePrefs(game);

  useEffect(() => {
    fetchCards(game, code)
      .then((r) => setCards(r.cards))
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [game, code]);

  useEffect(() => {
    if (game !== "pokemon") return;
    fetchSet(game, code)
      .then((s) => getPokemonSetId(s.name))
      .then((id) => setPtcgioSetId(id))
      .catch(() => {});
  }, [game, code]);

  const allRarities = useMemo(() => {
    const seen = new Set<string>();
    for (const c of cards) {
      if (c.rarity) seen.add(c.rarity);
    }
    return [...seen].sort();
  }, [cards]);

  function toggleRarity(r: string) {
    const next = prefs.hiddenRarities.includes(r)
      ? prefs.hiddenRarities.filter((x) => x !== r)
      : [...prefs.hiddenRarities, r];
    updatePrefs({ hiddenRarities: next });
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return cards.filter((c) => {
      if (prefs.hiddenRarities.length > 0 && c.rarity && prefs.hiddenRarities.includes(c.rarity)) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.number.includes(q)) return false;
      return true;
    });
  }, [cards, search, prefs.hiddenRarities]);

  if (loading) return <Spinner />;
  if (error) return <ErrorMsg msg={error} />;

  const showImages = game === "pokemon";

  return (
    <div className="space-y-4">
      <div className="flex gap-3 flex-wrap">
        <input
          type="search"
          placeholder="Search by name or number…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="bg-gray-900 border border-gray-700 rounded px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500 w-72"
        />
        <span className="text-xs text-gray-500 self-center">{filtered.length} cards</span>
      </div>
      <RarityChips rarities={allRarities} hidden={prefs.hiddenRarities} onToggle={toggleRarity} />
      <div className="rounded-lg border border-gray-800 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-900 text-gray-400 text-xs">
            <tr>
              {showImages && <th className="w-10 px-2 py-2.5" />}
              <th className="text-left px-3 py-2.5 font-medium">#</th>
              <th className="text-left px-3 py-2.5 font-medium">Card</th>
              <th className="text-left px-3 py-2.5 font-medium">Rarity</th>
              <th className="text-left px-3 py-2.5 font-medium">Finish</th>
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800/60">
            {filtered.map((c) => (
              <tr key={c.id} className="hover:bg-gray-900/40 transition-colors">
                {showImages && (
                  <td className="px-2 py-1.5">
                    <CardThumb card={c} ptcgioSetId={ptcgioSetId} />
                  </td>
                )}
                <td className="px-3 py-2.5 text-gray-500 tabular-nums text-xs">{c.number}</td>
                <td className="px-3 py-2.5 font-medium text-white">
                  <Link
                    to={`/cards/${encodeURIComponent(c.display_key)}`}
                    className="hover:text-indigo-300 transition-colors"
                  >
                    {c.name}
                  </Link>
                </td>
                <td className="px-3 py-2.5 text-gray-500 text-xs">{c.rarity ?? "—"}</td>
                <td className="px-3 py-2.5 text-gray-500 text-xs">{c.finish ?? "—"}</td>
                <td className="px-3 py-2.5 text-right">
                  <Link
                    to={`/cards/${encodeURIComponent(c.display_key)}`}
                    className="text-indigo-400 hover:text-indigo-300 text-xs"
                  >
                    Detail →
                  </Link>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={showImages ? 6 : 5} className="px-3 py-8 text-center text-gray-500 text-sm">
                  {search ? "No cards match." : "No cards in this set."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---- Sealed tab ------------------------------------------------------------

function SealedTab({ game, code }: { game: string; code: string }) {
  const [products, setProducts] = useState<SealedRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchSealed(game, code)
      .then((r) => setProducts(r.sealed))
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [game, code]);

  if (loading) return <Spinner />;
  if (error) return <ErrorMsg msg={error} />;

  return (
    <div className="rounded-lg border border-gray-800 overflow-x-auto">
      <table className="w-full text-sm min-w-[500px]">
        <thead className="bg-gray-900 text-gray-400 text-xs">
          <tr>
            <th className="text-left px-3 py-2.5 font-medium">Product</th>
            <th className="text-left px-3 py-2.5 font-medium">Type</th>
            <th className="text-right px-3 py-2.5 font-medium">MSRP</th>
            <th className="text-left px-3 py-2.5 font-medium">In print</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-800/60">
          {products.map((s) => (
            <tr key={s.id} className="hover:bg-gray-900/40 transition-colors">
              <td className="px-3 py-2.5 font-medium text-white">
                {s.name}
                {s.qualifier && (
                  <span className="ml-1.5 text-xs text-gray-500">{s.qualifier}</span>
                )}
              </td>
              <td className="px-3 py-2.5 text-gray-400 text-xs">{s.product_type.replace(/_/g, " ")}</td>
              <td className="px-3 py-2.5 text-right">
                <PriceCell cents={s.msrp_cents} className="text-gray-300 text-xs" />
              </td>
              <td className="px-3 py-2.5 text-xs">
                {s.in_print == null ? (
                  <span className="text-gray-600">—</span>
                ) : s.in_print ? (
                  <span className="text-green-400">Yes</span>
                ) : (
                  <span className="text-red-400">No</span>
                )}
              </td>
            </tr>
          ))}
          {products.length === 0 && (
            <tr>
              <td colSpan={4} className="px-3 py-8 text-center text-gray-500 text-sm">
                No sealed products for this set.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

// ---- Watch toggle ----------------------------------------------------------

function WatchToggle({ displayKey, watched, onChange }: {
  displayKey: string;
  watched: boolean;
  onChange: (next: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const next = !watched;
  return (
    <button
      title={err ?? (watched ? "Stop watching" : "Watch (scrapes graded prices when you run console-prices)")}
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        setBusy(true);
        setErr(null);
        toggleGradedWatch(displayKey, next)
          .then(() => onChange(next))
          .catch((e) => setErr(String(e)))
          .finally(() => setBusy(false));
      }}
      className={`text-base leading-none transition-opacity ${busy ? "opacity-40" : "opacity-80 hover:opacity-100"}`}
    >
      {err ? <span className="text-red-400 text-xs">!</span> : watched ? "👁" : "○"}
    </button>
  );
}

// ---- Fetch prices panel ----------------------------------------------------

const ADMIN_API_KEY = import.meta.env.VITE_ADMIN_API_KEY ?? "<your-admin-api-key>";

function FetchPricesPanel({ game, code, set }: { game: string; code: string; set: SetRow | null }) {
  const [open, setOpen] = useState(false);
  const [consoleUrl, setConsoleUrl] = useState(
    () => (set?.external_ids?.pricecharting_console_url as string | undefined) ?? ""
  );
  const [cgcPopUrl, setCgcPopUrl] = useState("");

  const apiArgs = [
    "--output api",
    "--api-url https://market.futuregadgetlabs.com",
    `--api-key ${ADMIN_API_KEY}`,
  ].join(" \\\n  ");

  const consoleCmd = consoleUrl
    ? [
        "sellthrough graded console-prices",
        `"${consoleUrl}"`,
        `--game ${game}`,
        `--set-code ${code}`,
        apiArgs,
      ].join(" \\\n  ")
    : "";

  const cgcPopCmd = cgcPopUrl
    ? [
        "sellthrough graded cgc-pop",
        `"${cgcPopUrl}"`,
        `--game ${game}`,
        `--set-code ${code}`,
        apiArgs,
      ].join(" \\\n  ")
    : "";

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-xs px-2 py-1 rounded border border-gray-700 text-gray-300 hover:border-indigo-500 hover:text-indigo-300 transition-colors"
      >
        Fetch prices
      </button>
      {open && (
        <div className="absolute left-0 top-8 z-20 w-[560px] bg-gray-900 border border-gray-700 rounded-lg shadow-xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-gray-400 font-medium">CLI commands to fetch price data</p>
            <button onClick={() => setOpen(false)} className="text-gray-600 hover:text-gray-300 text-lg leading-none ml-2">×</button>
          </div>

          {/* console-prices */}
          <div className="space-y-2">
            <p className="text-xs text-indigo-400 font-medium">Raw + PSA prices (all cards) · CGC 10 (watched 👁)</p>
            <input
              type="url"
              value={consoleUrl}
              onChange={(e) => setConsoleUrl(e.target.value)}
              placeholder="https://www.pricecharting.com/console/pokemon-journey-together"
              className="w-full bg-gray-950 border border-gray-700 rounded px-2 py-1.5 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-indigo-500"
            />
            {consoleCmd ? (
              <pre className="text-xs bg-gray-950 rounded p-3 overflow-x-auto text-green-400 select-all whitespace-pre-wrap">
                {consoleCmd}
              </pre>
            ) : (
              <p className="text-xs text-gray-600 italic">Enter the PriceCharting console URL above.</p>
            )}
          </div>

          <div className="border-t border-gray-800" />

          {/* cgc-pop */}
          <div className="space-y-2">
            <p className="text-xs text-purple-400 font-medium">CGC gem rates (on-demand)</p>
            <input
              type="url"
              value={cgcPopUrl}
              onChange={(e) => setCgcPopUrl(e.target.value)}
              placeholder="https://www.cgccards.com/population-report/tcg/pok%C3%A9mon/2/..."
              className="w-full bg-gray-950 border border-gray-700 rounded px-2 py-1.5 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-indigo-500"
            />
            {cgcPopCmd ? (
              <pre className="text-xs bg-gray-950 rounded p-3 overflow-x-auto text-purple-300 select-all whitespace-pre-wrap">
                {cgcPopCmd}
              </pre>
            ) : (
              <p className="text-xs text-gray-600 italic">Enter the CGC population report URL above.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Graded ROI tab --------------------------------------------------------

type SortKey = "number" | "raw_price" | "psa_9_price" | "psa_10_price" | "psa_gem" | "cgc_gem" | "pristine_gem" | "psa_total_pop" | "psa_10_uplift"
  | "psa_ev" | "psa_roi" | "psa_ann" | "cgc_ev" | "cgc_roi" | "cgc_ann" | "best_ev";
type SortDir = "asc" | "desc";

type ColId = "raw" | "psa9" | "psa10" | "cgc10" | "pristine" | "psa_gem" | "cgc_gem" | "pop" | "uplift10"
  | "psa_ev" | "psa_roi" | "psa_ann" | "cgc_ev" | "cgc_roi" | "cgc_ann" | "best";

const ALL_COLS: { id: ColId; label: string }[] = [
  { id: "raw",      label: "Raw" },
  { id: "psa9",     label: "PSA 9" },
  { id: "psa10",    label: "PSA 10" },
  { id: "cgc10",    label: "CGC 10" },
  { id: "pristine", label: "Pristine" },
  { id: "psa_gem",  label: "PSA gem%" },
  { id: "cgc_gem",  label: "CGC gem% (Pristine)" },
  { id: "pop",      label: "Pop" },
  { id: "uplift10", label: "10↑raw" },
  { id: "psa_ev",   label: "PSA EV $" },
  { id: "psa_roi",  label: "PSA ROI" },
  { id: "psa_ann",  label: "PSA /yr" },
  { id: "cgc_ev",   label: "CGC EV $" },
  { id: "cgc_roi",  label: "CGC ROI" },
  { id: "cgc_ann",  label: "CGC /yr" },
  { id: "best",     label: "Best" },
];
const DEFAULT_HIDDEN = new Set<ColId>(["psa9", "cgc10", "pristine", "uplift10"]);

interface CardWithROI {
  card: ROICard;
  ev: GradeEvResult;
}

function EvCell({ ev }: { ev: number | null }) {
  return (
    <span className={`tabular-nums font-mono text-xs ${evColor(ev)}`}>
      {ev != null ? (ev > 0 ? "+" : "") : ""}
      {formatCents(ev)}
    </span>
  );
}

function PctCell({ v }: { v: number | null | undefined }) {
  if (v == null) return <span className="text-gray-600">—</span>;
  const txt = v > 9.99 ? ">999%" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(0)}%`;
  return <span className={`tabular-nums font-mono text-[11px] ${v > 0 ? "text-green-400" : "text-red-400"}`}>{txt}</span>;
}

// Compounded yearly return assumes the money goes round again every
// turnaround; the simple rate (ROI × 365 / days) doesn't.
const annTitle = (g: GraderEv | null) =>
  g ? `~${g.days} days to get it back · compounded ${g.annualized > 9.99 ? ">999" : (g.annualized * 100).toFixed(0)}%/yr · simple ${(g.roi * 365 / g.days * 100).toFixed(0)}%/yr` : undefined;

function GradeEvCell({ g }: { g: GraderEv | null }) {
  if (!g) return <span className="text-gray-600">—</span>;
  return <span title={g.note}><EvCell ev={g.evCents} /></span>;
}

function GemBadge({ rate }: { rate: number | null }) {
  if (rate == null) return <span className="text-gray-600">—</span>;
  const pct = rate * 100;
  const color = pct >= 15 ? "text-green-400" : pct >= 7 ? "text-yellow-400" : "text-red-400";
  return <span className={`tabular-nums font-mono text-xs ${color}`}>{pct.toFixed(1)}%</span>;
}



// ---- Gem-rate sensitivity chart --------------------------------------------

function GemSensitivityChart({ card, marketGemRate, psa9CostOverrideCents }: {
  card: ROICard;
  marketGemRate: number | null;
  psa9CostOverrideCents?: number;
}) {
  const psa10 = card.psa_10_cents;
  const psa9 = card.psa_9_cents;
  const raw = card.raw_price_cents;
  const [yourGr, setYourGr] = useState(() => Math.min(marketGemRate ?? 0.15, 0.8));
  const [mode, setMode] = useState<"raw" | "psa9">(psa9CostOverrideCents != null ? "psa9" : "raw");

  if (psa10 == null || psa9 == null) {
    return <p className="text-xs text-gray-500 py-3">Insufficient price data to chart ROI curve.</p>;
  }
  if (mode === "raw" && raw == null) {
    return <p className="text-xs text-gray-500 py-3">No raw price — switch to "Regrade from PSA 9" mode.</p>;
  }

  const fee = GRADING_FEES.psa;
  const psa9Cost = psa9CostOverrideCents ?? psa9;
  const ev = (gr: number) =>
    mode === "raw"
      ? gr * psa10 + (1 - gr) * psa9 - (raw as number) - fee
      : gr * (psa10 - psa9Cost) - fee;
  const yourEv = ev(yourGr);
  const marketEv = marketGemRate != null ? ev(Math.min(marketGemRate, 0.8)) : null;

  // Break-even: ev(gr) = 0
  //   raw mode:  gr = (raw + fee − psa9) / (psa10 − psa9)
  //   psa9 mode: gr = fee / (psa10 − psa9Cost)
  const breakEvenGr = mode === "raw"
    ? (Math.abs(psa10 - psa9) < 1 ? null : ((raw as number) + fee - psa9) / (psa10 - psa9))
    : (Math.abs(psa10 - psa9Cost) < 1 ? null : fee / (psa10 - psa9Cost));
  const showBreakEven = breakEvenGr != null && breakEvenGr >= 0 && breakEvenGr <= 0.8;

  // Curve: 0% → 80% in 161 steps
  const pts = Array.from({ length: 161 }, (_, i) => {
    const gr = (i / 160) * 0.8;
    return { gr, ev: ev(gr) };
  });

  // Nice Y-axis ticks
  const evMin = Math.min(...pts.map(p => p.ev));
  const evMax = Math.max(...pts.map(p => p.ev));
  const rawRange = Math.max(evMax - evMin, 1);
  const stepCents = [500, 1000, 2500, 5000, 10000, 25000, 50000].find(s => rawRange / s <= 8) ?? 50000;
  const yMin = Math.floor(evMin / stepCents) * stepCents - stepCents;
  const yMax = Math.ceil(evMax / stepCents) * stepCents + stepCents;
  const yRange = Math.max(yMax - yMin, 1);
  const yTicks: number[] = [];
  for (let v = yMin; v <= yMax; v += stepCents) yTicks.push(v);

  // SVG layout
  const W = 620, H = 220, L = 66, R = 20, T = 16, B = 40;
  const pw = W - L - R, ph = H - T - B;
  const sx = (gr: number) => L + (gr / 0.8) * pw;
  const sy = (v: number) => T + ph - ((v - yMin) / yRange) * ph;
  const polyline = pts.map(p => `${sx(p.gr).toFixed(1)},${sy(p.ev).toFixed(1)}`).join(" ");
  const fmtY = (c: number) => `${c >= 0 ? "+" : ""}$${Math.round(Math.abs(c) / 100)}`;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 flex-wrap text-xs text-gray-400">
        <span className="font-medium text-white text-sm flex items-center gap-1.5">
          {card.name}{card.finish ? ` · ${card.finish}` : ""}
          {card.pc_url && (
            <a
              href={card.pc_url}
              target="_blank"
              rel="noopener noreferrer"
              title="View on PriceCharting"
              className="text-gray-500 hover:text-indigo-400 transition-colors"
            >
              ↗
            </a>
          )}
        </span>
        <span>PSA 10 <span className="text-gray-200">{formatCents(psa10)}</span></span>
        <span>PSA 9 <span className="text-gray-200">{formatCents(psa9)}</span></span>
        <span>Raw <span className="text-gray-200">{formatCents(raw)}</span></span>
        {psa9CostOverrideCents != null && (
          <span>My PSA 9 cost <span className="text-amber-300">{formatCents(psa9CostOverrideCents)}</span></span>
        )}
        {marketGemRate != null && (
          <span>Market gem <span className="text-green-400">{formatPct(marketGemRate)}</span></span>
        )}
        <div className="ml-auto flex items-center gap-1 rounded border border-gray-700 overflow-hidden">
          <button
            onClick={() => setMode("raw")}
            disabled={raw == null}
            className={`px-2 py-0.5 text-xs transition-colors ${mode === "raw" ? "bg-indigo-700 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700 disabled:opacity-40"}`}
          >
            Grade from raw
          </button>
          <button
            onClick={() => setMode("psa9")}
            className={`px-2 py-0.5 text-xs transition-colors ${mode === "psa9" ? "bg-indigo-700 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}
          >
            Regrade from PSA 9
          </button>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {/* Y grid + labels */}
        {yTicks.map(v => (
          <g key={v}>
            <line x1={L} y1={sy(v)} x2={W - R} y2={sy(v)} stroke="#1f2937" strokeWidth="1" />
            <text x={L - 4} y={sy(v) + 4} textAnchor="end" fill="#6b7280" fontSize="11">{fmtY(v)}</text>
          </g>
        ))}
        {/* Zero (break-even) horizontal */}
        {sy(0) >= T && sy(0) <= H - B && (
          <line x1={L} y1={sy(0)} x2={W - R} y2={sy(0)} stroke="#4b5563" strokeWidth="1" strokeDasharray="3 3" />
        )}
        {/* EV curve */}
        <polyline points={polyline} fill="none" stroke="#6366f1" strokeWidth="2" />
        {/* Break-even gem rate */}
        {showBreakEven && (
          <line x1={sx(breakEvenGr!)} y1={T} x2={sx(breakEvenGr!)} y2={H - B}
            stroke="#f59e0b" strokeWidth="1" strokeDasharray="4 3" />
        )}
        {/* Market gem rate */}
        {marketGemRate != null && marketEv != null && (
          <>
            <line x1={sx(Math.min(marketGemRate, 0.8))} y1={T}
              x2={sx(Math.min(marketGemRate, 0.8))} y2={H - B}
              stroke="#34d399" strokeWidth="1.5" strokeDasharray="4 3" />
            <circle cx={sx(Math.min(marketGemRate, 0.8))} cy={sy(marketEv)}
              r="4" fill="#34d399" stroke="#030712" strokeWidth="1" />
          </>
        )}
        {/* Your gem rate */}
        <line x1={sx(yourGr)} y1={T} x2={sx(yourGr)} y2={H - B}
          stroke="#f9fafb" strokeWidth="1.5" opacity="0.55" />
        <circle cx={sx(yourGr)} cy={sy(yourEv)} r="5"
          fill={yourEv >= 0 ? "#4ade80" : "#f87171"} stroke="#030712" strokeWidth="1.5" />
        {/* X ticks */}
        {[0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map(v => (
          <g key={v}>
            <line x1={sx(v)} y1={H - B} x2={sx(v)} y2={H - B + 3} stroke="#4b5563" strokeWidth="1" />
            <text x={sx(v)} y={H - B + 14} textAnchor="middle" fill="#6b7280" fontSize="11">
              {(v * 100).toFixed(0)}%
            </text>
          </g>
        ))}
        {/* Axes */}
        <line x1={L} y1={T} x2={L} y2={H - B} stroke="#374151" />
        <line x1={L} y1={H - B} x2={W - R} y2={H - B} stroke="#374151" />
        <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle" fill="#4b5563" fontSize="11">
          Gem rate (% of graded population that scores PSA 10)
        </text>
      </svg>

      {/* Slider */}
      <div className="flex items-center gap-3">
        <span className="text-xs text-gray-500 shrink-0 w-24">Your gem rate</span>
        <input
          type="range" min="0" max="80" step="1"
          value={Math.round(yourGr * 100)}
          onChange={e => setYourGr(Number(e.target.value) / 100)}
          className="flex-1 accent-indigo-500"
        />
        <span className="text-xs font-mono text-white w-9 text-right">{Math.round(yourGr * 100)}%</span>
        <span className={`text-xs font-mono w-20 text-right font-semibold ${yourEv >= 0 ? "text-green-400" : "text-red-400"}`}>
          {yourEv >= 0 ? "+" : ""}{formatCents(Math.round(yourEv))}
        </span>
      </div>

      {/* Legend row */}
      <div className="flex flex-wrap gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1.5">
          <svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" stroke="#6366f1" strokeWidth="2" /></svg>
          {mode === "raw"
            ? "EV curve (PSA, grade from raw · $25 fee)"
            : `EV curve (PSA, regrade from PSA 9 @ ${formatCents(psa9Cost)} · $25 fee)`}
        </span>
        {marketGemRate != null && marketEv != null && (
          <span className="flex items-center gap-1.5">
            <svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" stroke="#34d399" strokeWidth="1.5" strokeDasharray="4 3" /></svg>
            Market {formatPct(marketGemRate)}
            {" → "}
            <span className={marketEv >= 0 ? "text-green-400" : "text-red-400"}>
              {marketEv >= 0 ? "+" : ""}{formatCents(Math.round(marketEv))}
            </span>
          </span>
        )}
        {showBreakEven ? (
          <span className="flex items-center gap-1.5">
            <svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="4 3" /></svg>
            Break-even {formatPct(breakEvenGr)}
          </span>
        ) : (
          <span className="text-gray-600">
            {ev(0) >= 0 ? "Profitable at any gem rate" : "No break-even below 80%"}
          </span>
        )}
      </div>
    </div>
  );
}

// ---- Graded ROI tab --------------------------------------------------------

function GradedTab({ game, code }: { game: string; code: string }) {
  const [cards, setCards] = useState<ROICard[]>([]);
  const [set, setSet] = useState<SetRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>("best_ev");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [filterPositive, setFilterPositive] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [watchOverrides, setWatchOverrides] = useState<Record<string, boolean>>({});
  const [gemMultiplier, setGemMultiplier] = useState(1);
  const [customMultiplierInput, setCustomMultiplierInput] = useState("1");
  // Grading tiers and the selling fee come from Settings.
  const [graders, setGraders] = useState<Record<string, GraderCfg> | null>(null);
  const [sellingFeePct, setSellingFeePct] = useState<number | null>(null);
  const [defaultFeePct, setDefaultFeePct] = useState(0);
  const [businessDays, setBusinessDays] = useState(true);
  const [minPopFilter, setMinPopFilter] = useState(0);
  const [hiddenCols, setHiddenCols] = useState<Set<ColId>>(DEFAULT_HIDDEN);
  const [selectedRarities, setSelectedRarities] = useState<Set<string>>(new Set());
  const [includeAllRarities, setIncludeAllRarities] = useState(false);
  // Default to the graded tracker's list (tracking.yaml rules + pins). Sets
  // with no tracked cards fall back to every grading-worthy card.
  const [trackedOnly, setTrackedOnly] = useState(true);
  const [noTrackedCards, setNoTrackedCards] = useState(false);

  useEffect(() => {
    fetchSettings()
      .then(({ settings }) => {
        setGraders(settings.graders as unknown as Record<string, GraderCfg>);
        const fee = Math.round((settings.sell_fee_pct ?? 0) * 1000) / 10;
        setDefaultFeePct(fee);
        setSellingFeePct((v) => (v == null ? fee : v));
      })
      .catch(() => setGraders({}));
  }, []);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchSetGraded(game, code, trackedOnly ? { tracked: true } : { all: includeAllRarities }),
      fetchSet(game, code).catch(() => null),
    ])
      .then(([graded, setRow]) => {
        if (trackedOnly && graded.cards.length === 0) {
          setNoTrackedCards(true);
          setTrackedOnly(false);
          return;
        }
        setCards(graded.cards);
        setSet(setRow);
      })
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [game, code, includeAllRarities, trackedOnly]);

  const freshness = useMemo(() => [
    { label: "Raw", at: newest(cards.map((c) => c.raw_price_at)) },
    { label: "PSA 9", at: newest(cards.map((c) => c.psa_9_at)) },
    { label: "PSA 10", at: newest(cards.map((c) => c.psa_10_at)) },
    { label: "CGC 10", at: newest(cards.map((c) => c.cgc_10_at)) },
    { label: "PSA gem rate", at: newest(cards.map((c) => c.psa_pop_at)) },
    { label: "CGC gem rate", at: newest(cards.map((c) => c.cgc_pop_at)) },
  ], [cards]);

  const evOpts = useMemo(() => ({
    graders: graders ?? {},
    sellFee: (sellingFeePct ?? defaultFeePct) / 100,
    gemMultiplier,
    businessDays,
    buffer: 0.1,
  }), [graders, sellingFeePct, defaultFeePct, gemMultiplier, businessDays]);

  const availableRarities = useMemo(() => {
    const seen = new Set<string>();
    for (const c of cards) if (c.rarity && c.rarity !== "Unknown") seen.add(c.rarity);
    return [...seen].sort();
  }, [cards]);

  const rows = useMemo<CardWithROI[]>(() => {
    const enriched = cards.map((c) => ({ card: c, ev: gradeEv(c, evOpts) }));
    return enriched.filter(({ card, ev }) => {
      if (filterPositive && !((ev.psa?.evCents ?? -1) > 0 || (ev.cgc?.evCents ?? -1) > 0)) return false;
      if (minPopFilter > 0) {
        const psaTotal = card.psa_total_pop;
        const cgcTotal = card.cgc_total_pop;
        const hasEnoughPop =
          (psaTotal != null && psaTotal >= minPopFilter) ||
          (cgcTotal != null && cgcTotal >= minPopFilter);
        if (!hasEnoughPop) return false;
      }
      if (selectedRarities.size > 0) {
        const r = card.rarity ?? "Unknown";
        if (!selectedRarities.has(r)) return false;
      }
      return true;
    });
  }, [cards, filterPositive, minPopFilter, selectedRarities, evOpts]);

  const sorted = useMemo(() => {
    return [...rows].sort((a, b) => {
      const getVal = ({ card, ev }: CardWithROI): number => {
        const n = (v: number | null | undefined) => (v == null ? -Infinity : v);
        switch (sortKey) {
          case "number": return parseFloat(card.number) || 0;
          case "raw_price": return n(card.raw_price_cents);
          case "psa_9_price": return n(card.psa_9_cents);
          case "psa_10_price": return n(card.psa_10_cents);
          case "psa_gem": return n(ev.psaGem);
          case "cgc_gem": return n(ev.cgcGem);
          case "pristine_gem": return n(ev.pristineGem);
          case "psa_total_pop": return n(card.psa_total_pop);
          case "psa_10_uplift": return card.psa_10_cents != null && card.raw_price_cents != null ? card.psa_10_cents - card.raw_price_cents : -Infinity;
          case "psa_ev": return n(ev.psa?.evCents);
          case "psa_roi": return n(ev.psa?.roi);
          case "psa_ann": return n(ev.psa?.annualized);
          case "cgc_ev": return n(ev.cgc?.evCents);
          case "cgc_roi": return n(ev.cgc?.roi);
          case "cgc_ann": return n(ev.cgc?.annualized);
          case "best_ev": return Math.max(n(ev.psa?.evCents), n(ev.cgc?.evCents));
        }
        return -Infinity;
      };
      return sortDir === "desc" ? getVal(b) - getVal(a) : getVal(a) - getVal(b);
    });
  }, [rows, sortKey, sortDir]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortKey(key); setSortDir("desc"); }
  }

  function SortTh({ label, col, right }: { label: string; col: SortKey; right?: boolean }) {
    const active = sortKey === col;
    return (
      <th
        className={`px-3 py-2.5 font-medium cursor-pointer select-none whitespace-nowrap
          ${right ? "text-right" : "text-left"}
          ${active ? "text-white" : "text-gray-400 hover:text-gray-200"}`}
        onClick={() => toggleSort(col)}
      >
        {label} {active ? (sortDir === "desc" ? "↓" : "↑") : ""}
      </th>
    );
  }

  if (loading) return <Spinner />;
  if (error) return <ErrorMsg msg={error} />;

  const isAdjusted = gemMultiplier !== 1 || (sellingFeePct != null && sellingFeePct !== defaultFeePct) || !businessDays || minPopFilter > 0;
  const tierText = (g: string) => {
    const c = graders?.[g];
    if (!c || c.tiers.length === 0) return `${g.toUpperCase()}: no tier in Settings`;
    return `${g.toUpperCase()} ${c.tiers.map((t) => `${t.name} $${(t.fee_cents / 100).toFixed(2)} (≤$${(t.max_value_cents / 100).toFixed(0)}, ${t.turnaround_days}d)`).join(" / ")} + $${(c.ship_cents / 100).toFixed(2)} ship`;
  };

  const show = (col: ColId) => !hiddenCols.has(col);
  const toggleCol = (col: ColId) =>
    setHiddenCols((prev) => { const next = new Set(prev); next.has(col) ? next.delete(col) : next.add(col); return next; });
  const toggleRarity = (r: string) =>
    setSelectedRarities((prev) => { const next = new Set(prev); next.has(r) ? next.delete(r) : next.add(r); return next; });

  // Total visible columns: 3 fixed (watch, #, card) + visible optional cols
  const visibleColCount = 3 + ALL_COLS.filter(c => show(c.id)).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 flex-wrap">
        <p className="text-xs text-gray-400">
          Buy raw at market, grade, sell at the grade it gets, at the public gem rate (population split for misses). Fees from Settings: {tierText("psa")} · {tierText("cgc")}. /yr: annualized over the quoted turnaround + 10%{businessDays ? " (business days → calendar)" : ""}.
        </p>
        {isAdjusted && (
          <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-amber-900/60 text-amber-300">adjusted</span>
        )}
        <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer ml-auto">
          <input
            type="checkbox"
            className="accent-indigo-500"
            checked={filterPositive}
            onChange={(e) => setFilterPositive(e.target.checked)}
          />
          Positive EV only
        </label>
        <FetchPricesPanel game={game} code={code} set={set} />
        <GemRateUpload game={game} code={code} psaUrl={set?.external_ids?.psa_pop_url} cgcUrl={set?.external_ids?.cgc_pop_url} />
        <PopPaste game={game} code={code} setName={set?.name} psaUrl={set?.external_ids?.psa_pop_url} cgcUrl={set?.external_ids?.cgc_pop_url} />
        <PCRefresh game={game} code={code} pageUrl={set?.external_ids?.pricecharting_console_url as string | undefined} />
      </div>
      {/* Personal assumptions controls */}
      <div className="rounded border border-gray-800 bg-gray-900/50 px-4 py-3 flex flex-wrap gap-x-8 gap-y-3 text-xs text-gray-300">
        <div className="flex items-center gap-2">
          <span className="text-gray-500">Gem rate:</span>
          {[1, 1.5, 2].map((p) => (
            <button
              key={p}
              onClick={() => { setGemMultiplier(p); setCustomMultiplierInput(String(p)); }}
              className={`px-2 py-0.5 rounded text-xs font-mono transition-colors ${gemMultiplier === p ? "bg-indigo-700 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}
            >
              {p === 1 ? "1× market" : `${p}×`}
            </button>
          ))}
          <span className="text-gray-500">Custom:</span>
          <input
            type="number"
            min="0.1"
            max="10"
            step="0.1"
            value={customMultiplierInput}
            onChange={(e) => setCustomMultiplierInput(e.target.value)}
            onBlur={() => {
              const v = parseFloat(customMultiplierInput);
              if (!isNaN(v) && v > 0) setGemMultiplier(v);
              else setCustomMultiplierInput(String(gemMultiplier));
            }}
            className="w-14 bg-gray-800 border border-gray-700 rounded px-1.5 py-0.5 font-mono text-center text-xs text-white"
          />
          <span className="text-gray-500">×</span>
        </div>
        <div className="flex items-center gap-2 border-l border-gray-700 pl-6">
          <span className="text-gray-500">Selling fee</span>
          <input
            type="number"
            min="0"
            max="50"
            step="0.5"
            value={sellingFeePct ?? defaultFeePct}
            onChange={(e) => { const v = parseFloat(e.target.value); if (!isNaN(v) && v >= 0 && v <= 50) setSellingFeePct(v); }}
            className="w-14 bg-gray-800 border border-gray-700 rounded px-1.5 py-0.5 font-mono text-center text-xs text-white"
          />
          <span className="text-gray-500" title="Settings' selling fee (0% = the FanCash route)">% (Settings: {defaultFeePct}%)</span>
        </div>
        <label className="flex items-center gap-1.5 text-gray-400 border-l border-gray-700 pl-6" title="Settings' turnaround is the grader's quoted business days: ×7/5 to calendar days (after the 10% buffer)">
          <input type="checkbox" className="accent-indigo-500" checked={businessDays} onChange={(e) => setBusinessDays(e.target.checked)} />
          Turnaround is business days
        </label>
        <div className="flex items-center gap-2 border-l border-gray-700 pl-6">
          <span className="text-gray-500">Min pop:</span>
          <input
            type="number"
            min="0"
            step="1"
            value={minPopFilter}
            onChange={(e) => setMinPopFilter(Math.max(0, parseInt(e.target.value) || 0))}
            className="w-16 bg-gray-800 border border-gray-700 rounded px-1.5 py-0.5 font-mono text-center text-xs text-white"
          />
          <span className="text-gray-500">graded (0 = all)</span>
        </div>
      </div>
      {/* Card scope — controls what the server returns */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-1">
        <label className="flex items-center gap-2 text-xs text-gray-300 select-none" title={noTrackedCards ? "No cards in this set are on the graded tracker" : "Only cards picked by the graded tracker's rules (Tracked Cards page)"}>
          <input
            type="checkbox"
            className="accent-indigo-500"
            checked={trackedOnly}
            disabled={noTrackedCards}
            onChange={(e) => setTrackedOnly(e.target.checked)}
          />
          Tracked cards only{noTrackedCards && <span className="text-gray-500"> — none tracked in this set</span>}
        </label>
        {!trackedOnly && (
          <label className="flex items-center gap-2 text-xs text-gray-400 select-none">
            <input
              type="checkbox"
              className="accent-blue-500"
              checked={includeAllRarities}
              onChange={(e) => setIncludeAllRarities(e.target.checked)}
            />
            Include bulk rarities (Common / Uncommon / non-holo Rare)
          </label>
        )}
      </div>
      <FreshnessChips fields={freshness} />
      {/* Rarity filter */}
      {availableRarities.length > 0 && (
        <div className="rounded border border-gray-800 bg-gray-900/50 px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
          <span className="text-gray-500 font-medium shrink-0">Rarity:</span>
          <button
            onClick={() => setSelectedRarities(new Set())}
            className={`px-2 py-0.5 rounded transition-colors ${selectedRarities.size === 0 ? "bg-indigo-700 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}
          >all</button>
          {availableRarities.map((r) => (
            <button
              key={r}
              onClick={() => toggleRarity(r)}
              className={`px-2 py-0.5 rounded transition-colors ${selectedRarities.has(r) ? "bg-indigo-700 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}
            >{r}</button>
          ))}
        </div>
      )}
      {/* Column visibility */}
      <div className="rounded border border-gray-800 bg-gray-900/50 px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
        <span className="text-gray-500 font-medium shrink-0">Columns:</span>
        <button
          onClick={() => setHiddenCols(new Set())}
          className={`px-2 py-0.5 rounded transition-colors ${hiddenCols.size === 0 ? "bg-indigo-700 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}
        >all</button>
        {ALL_COLS.map(({ id, label }) => (
          <button
            key={id}
            onClick={() => toggleCol(id)}
            className={`px-2 py-0.5 rounded transition-colors ${show(id) ? "bg-gray-700 text-gray-200" : "bg-gray-900 text-gray-600 line-through"}`}
          >{label}</button>
        ))}
      </div>
      <StaleBlockLine source="pricecharting" dates={rows.flatMap(({ card }) => [card.raw_price_at, card.psa_9_at, card.psa_10_at, card.cgc_10_at])} />
      <div className="rounded-lg border border-gray-800 overflow-x-auto">
        <table className="w-full text-xs min-w-[1280px]">
          <thead className="bg-gray-900 text-gray-400">
            <tr>
              <th className="px-2 py-2.5 w-6" title="Watch — include in graded price scrape">👁</th>
              <SortTh label="#" col="number" />
              <th className="text-left px-3 py-2.5 font-medium">Card</th>
              {show("raw")      && <SortTh label="Raw" col="raw_price" right />}
              {show("psa9")     && <SortTh label="PSA 9" col="psa_9_price" right />}
              {show("psa10")    && <SortTh label="PSA 10" col="psa_10_price" right />}
              {show("cgc10")    && <th className="text-right px-3 py-2.5 font-medium">CGC 10</th>}
              {show("pristine") && <th className="text-right px-3 py-2.5 font-medium" title="CGC Pristine 10: 90-day sales median">Pristine</th>}
              {show("psa_gem")  && <SortTh label="PSA gem%" col="psa_gem" right />}
              {show("cgc_gem")  && <SortTh label="CGC gem% (P)" col="cgc_gem" right />}
              {show("pop")      && <SortTh label="Pop" col="psa_total_pop" right />}
              {show("uplift10") && <SortTh label="10↑raw" col="psa_10_uplift" right />}
              {show("psa_ev")   && <SortTh label="PSA EV $" col="psa_ev" right />}
              {show("psa_roi")  && <SortTh label="PSA ROI" col="psa_roi" right />}
              {show("psa_ann")  && <SortTh label="PSA /yr" col="psa_ann" right />}
              {show("cgc_ev")   && <SortTh label="CGC EV $" col="cgc_ev" right />}
              {show("cgc_roi")  && <SortTh label="CGC ROI" col="cgc_roi" right />}
              {show("cgc_ann")  && <SortTh label="CGC /yr" col="cgc_ann" right />}
              {show("best")     && <SortTh label="Best" col="best_ev" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800/60">
            {sorted.map(({ card, ev }) => {
              const isExpanded = selectedKey === card.card_id;
              const isWatched = watchOverrides[card.display_key] ?? card.graded_watch;
              const psa10Uplift = card.psa_10_cents != null && card.raw_price_cents != null
                ? card.psa_10_cents - card.raw_price_cents : null;
              return (
                <Fragment key={card.card_id}>
                  <tr
                    className={`transition-colors cursor-pointer select-none ${isExpanded ? "bg-gray-900/70" : "hover:bg-gray-900/40"}`}
                    onClick={() => setSelectedKey(isExpanded ? null : card.card_id)}
                  >
                    <td className="px-2 py-2.5 text-center">
                      <WatchToggle
                        displayKey={card.display_key}
                        watched={isWatched}
                        onChange={(next) => setWatchOverrides((prev) => ({ ...prev, [card.display_key]: next }))}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-gray-500 tabular-nums">{card.number}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Link
                          to={`/cards/${encodeURIComponent(card.display_key)}`}
                          className="font-medium text-white hover:text-indigo-300"
                          onClick={e => e.stopPropagation()}
                        >
                          {card.name}
                          {card.finish && <span className="ml-1 text-gray-500">{card.finish}</span>}
                        </Link>
                        {!trackedOnly && card.tracked && (
                          <span className="text-[10px] px-1 rounded bg-indigo-900/60 text-indigo-300" title={card.tracked_reason ?? "tracked"}>
                            tracked
                          </span>
                        )}
                        {card.pc_url && (
                          <a
                            href={card.pc_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="View on PriceCharting"
                            onClick={e => e.stopPropagation()}
                            className="text-gray-600 hover:text-indigo-400 transition-colors shrink-0"
                          >
                            ↗
                          </a>
                        )}
                      </div>
                    </td>
                    {show("raw")         && <td className="px-3 py-2.5 text-right text-gray-400 tabular-nums font-mono"><AsOf at={card.raw_price_at} label="Raw (PriceCharting)" source="pricecharting">{formatCents(card.raw_price_cents)}</AsOf></td>}
                    {show("psa9")        && <td className="px-3 py-2.5 text-right text-gray-300 tabular-nums font-mono"><AsOf at={card.psa_9_at} label="PSA 9 (PriceCharting)" source="pricecharting">{formatCents(card.psa_9_cents)}</AsOf></td>}
                    {show("psa10")       && <td className="px-3 py-2.5 text-right text-gray-300 tabular-nums font-mono"><AsOf at={card.psa_10_at} label="PSA 10 (PriceCharting)" source="pricecharting">{formatCents(card.psa_10_cents)}</AsOf></td>}
                    {show("cgc10")       && <td className="px-3 py-2.5 text-right text-gray-300 tabular-nums font-mono"><AsOf at={card.cgc_10_at} label="CGC 10 (PriceCharting)" source="pricecharting">{formatCents(card.cgc_10_cents)}</AsOf></td>}
                    {show("pristine")    && <td className="px-3 py-2.5 text-right text-gray-300 tabular-nums font-mono" title="CGC Pristine 10: 90-day sales median (2+ sales)">{formatCents(card.cgc_pristine_cents ?? null)}</td>}
                    {show("psa_gem")     && <td className="px-3 py-2.5 text-right">
                      <AsOf at={card.psa_pop_at} label={`PSA ${card.psa_gem_pop ?? "—"} gem of ${card.psa_total_pop ?? "—"} graded`}><GemBadge rate={ev.psaGem} /></AsOf>
                      {gemMultiplier !== 1 && ev.psa && <div className="text-[10px] text-gray-500">me <GemBadge rate={ev.psa.pTop} /></div>}
                    </td>}
                    {show("cgc_gem")     && <td className="px-3 py-2.5 text-right">
                      <AsOf at={card.cgc_pop_at} label={`CGC ${card.cgc_gem_pop ?? "—"} 10s (${card.cgc_pristine_pop ?? "—"} Pristine) of ${card.cgc_total_pop ?? "—"} graded`}><GemBadge rate={ev.cgcGem} /></AsOf>
                      {ev.pristineGem != null && <div className="text-[10px] text-gray-500" title="CGC Pristine 10 share of all CGC graded">P <span className="font-mono">{(ev.pristineGem * 100).toFixed(1)}%</span></div>}
                    </td>}
                    {show("pop")         && <td className="px-3 py-2.5 text-right text-gray-500 tabular-nums font-mono text-[10px]" title={`PSA: ${card.psa_total_pop ?? "—"} total · CGC: ${card.cgc_total_pop ?? "—"} total`}>
                      {card.psa_total_pop != null ? <AsOf at={card.psa_pop_at} label="PSA pop">{card.psa_total_pop}</AsOf> : <span className="text-gray-700">—</span>}
                    </td>}
                    {show("uplift10")    && <td className="px-3 py-2.5 text-right tabular-nums font-mono">
                      {psa10Uplift != null
                        ? <span className={psa10Uplift > 0 ? "text-green-400" : "text-gray-500"}>{formatCents(psa10Uplift)}</span>
                        : <span className="text-gray-600">—</span>}
                    </td>}
                    {show("psa_ev")      && <td className="px-3 py-2.5 text-right"><GradeEvCell g={ev.psa} /></td>}
                    {show("psa_roi")     && <td className="px-3 py-2.5 text-right" title={ev.psa ? `cost ${formatCents(ev.psa.costCents)}` : undefined}><PctCell v={ev.psa?.roi} /></td>}
                    {show("psa_ann")     && <td className="px-3 py-2.5 text-right" title={annTitle(ev.psa)}><PctCell v={ev.psa?.annualized} /></td>}
                    {show("cgc_ev")      && <td className="px-3 py-2.5 text-right"><GradeEvCell g={ev.cgc} /></td>}
                    {show("cgc_roi")     && <td className="px-3 py-2.5 text-right" title={ev.cgc ? `cost ${formatCents(ev.cgc.costCents)}` : undefined}><PctCell v={ev.cgc?.roi} /></td>}
                    {show("cgc_ann")     && <td className="px-3 py-2.5 text-right" title={annTitle(ev.cgc)}><PctCell v={ev.cgc?.annualized} /></td>}
                    {show("best")        && <td className="px-3 py-2.5 whitespace-nowrap">
                      {ev.best == null ? <span className="text-gray-600">—</span>
                        : (ev[ev.best]?.evCents ?? 0) <= 0 ? <span className="text-gray-500">don't grade</span>
                        : <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${ev.best === "psa" ? "bg-blue-900 text-blue-300" : "bg-purple-900 text-purple-300"}`}>{ev.best.toUpperCase()}</span>}
                    </td>}
                  </tr>
                  {isExpanded && (
                    <tr>
                      <td colSpan={visibleColCount} className="px-6 py-5 bg-gray-950 border-b border-gray-800">
                        <GemSensitivityChart
                          card={card}
                          marketGemRate={ev.psaGem}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {sorted.length === 0 && (
              <tr>
                <td colSpan={19} className="px-3 py-8 text-center text-gray-500">
                  No graded data. Run the graded scraper to populate.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---- Page ------------------------------------------------------------------

export default function SetDetailPage() {
  const { game, code } = useParams<{ game: string; code: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get("tab") as Tab) ?? "market";

  function setTab(t: Tab) {
    setSearchParams({ tab: t }, { replace: true });
  }

  if (!game || !code) return null;

  return (
    <div className="space-y-4">
      <div>
        <Link to={code.startsWith("jp-") ? "/?lang=ja" : "/"} className="text-xs text-gray-500 hover:text-gray-300">
          ← Sets
        </Link>
        <h1 className="text-xl font-semibold text-white mt-1">
          {code.toUpperCase()}
          <span className="ml-2 text-sm text-gray-400 font-normal">{game}</span>
        </h1>
      </div>
      <TabBar active={tab} onChange={setTab} />
      {tab === "market" && <MarketTab game={game} code={code} />}
      {tab === "cards" && <CardsTab game={game} code={code} />}
      {tab === "sealed" && <SealedTab game={game} code={code} />}
      {tab === "graded" && <GradedTab game={game} code={code} />}
      {tab === "hunt" && <HuntTab game={game} code={code} />}
      {tab === "profit" && (game === "pokemon" ? <GradeProfitPanel set={code} /> : <p className="text-sm text-gray-400">Pokémon sets only.</p>)}
    </div>
  );
}
