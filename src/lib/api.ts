import { authHeaders } from "./auth";
import { applyBoardEdits, bidFields, liveEdits, recordEdit, type WatchTier } from "./boardEdits";
import { parseBuiltAt, setBoardMeta } from "./boardMeta";
import type { PSAPopRules } from "./psaPop";

export type { WatchTier };

const BASE = import.meta.env.VITE_API_URL ?? "";

// ApiError: a non-2xx answer from an admin or board call. The message is the
// same "<status>: <message>" as before; status, code and body let a page read
// a structured error (e.g. a source_blocked 503 with its block).
export class ApiError extends Error {
  status: number;
  code?: string;
  body?: unknown;
  constructor(message: string, status = 0, code?: string, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

// errorFrom reads a failed response into an ApiError.
async function errorFrom(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => "");
  let msg = text;
  let body: unknown;
  let code: string | undefined;
  try {
    body = JSON.parse(text);
    if (body && typeof body === "object") {
      const b = body as { message?: unknown; code?: unknown };
      if (typeof b.message === "string") msg = b.message;
      if (typeof b.code === "string") code = b.code;
    }
  } catch {
    /* not JSON */
  }
  return new ApiError(res.status === 401 ? "Sign in with Google to do this" : `${res.status}: ${msg}`, res.status, code, body);
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`${res.status} ${path}: ${body}`);
  }
  return res.json() as Promise<T>;
}

// ---- Sets ------------------------------------------------------------------

export interface SetRow {
  id: string;
  game: string;
  code: string;
  name: string;
  release_date: string | null;
  card_count: number | null;
  image_url: string | null;
  external_ids: Record<string, string>;
}

export function fetchSets(game?: string): Promise<{ sets: SetRow[] }> {
  const qs = game ? `?game=${encodeURIComponent(game)}` : "";
  return get(`/v1/sets${qs}`);
}

export function fetchSet(game: string, code: string): Promise<SetRow> {
  return get(`/v1/sets/${game}/${code}`);
}

// ---- Cards -----------------------------------------------------------------

export interface CardRow {
  id: string;
  set_id: string;
  number: string;
  finish: string | null;
  name: string;
  rarity: string | null;
  image_url: string | null;
  display_key: string;
  details: Record<string, unknown>;
}

export function fetchCards(game: string, code: string): Promise<{ cards: CardRow[] }> {
  return get(`/v1/sets/${game}/${code}/cards`);
}

export function fetchCard(displayKey: string): Promise<CardRow> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}`);
}

// ---- Sealed products -------------------------------------------------------

export interface SealedRow {
  id: string;
  set_id: string | null;
  game: string;
  product_type: string;
  qualifier: string | null;
  name: string;
  image_url: string | null;
  display_key: string;
  msrp_cents: number | null;
  in_print: boolean | null;
  metadata: Record<string, unknown>;
}

export function fetchSealed(game: string, code: string): Promise<{ sealed: SealedRow[] }> {
  return get(`/v1/sets/${game}/${code}/sealed`);
}

// ---- Market view -----------------------------------------------------------

export interface LatestPrice {
  source: string;
  market_price_cents: number | null;
  lowest_price_cents: number | null;
  week_start_date: string | null;
}

export interface CardMarketRow extends CardRow {
  latest_price: LatestPrice | null;
}

export interface SealedMarketRow extends SealedRow {
  latest_price: LatestPrice | null;
}

export interface MarketResponse {
  game: string;
  code: string;
  source: string;
  cards: CardMarketRow[];
  sealed: SealedMarketRow[];
}

export function fetchMarket(game: string, code: string, source?: string): Promise<MarketResponse> {
  const qs = source ? `?source=${encodeURIComponent(source)}` : "";
  return get(`/v1/sets/${game}/${code}/market${qs}`);
}

// ---- Snapshots -------------------------------------------------------------

export interface SnapshotRow {
  id: string;
  product_id: string;
  source: string;
  week_start_date: string;
  captured_at: string;
  market_price_cents: number | null;
  lowest_price_cents: number | null;
  lowest_legit_cents: number | null;
  median_price_cents: number | null;
  qty_weighted_avg_cents: number | null;
  listing_count: number | null;
  inventory_units: number | null;
  units_sold_week: number | null;
  net_listings_delta: number | null;
  sellthrough_ratio: number | null;
  refill_rate: number | null;
  days_of_supply: number | null;
  depth_to_plus_10_units: number | null;
  depth_to_plus_25_units: number | null;
  depth_to_plus_50_units: number | null;
  price_percentile_52w: number | null;
  dispersion_vs_ebay_pct: number | null;
  dispersion_vs_manapool_pct: number | null;
  extra: Record<string, unknown>;
}

export function fetchCardSnapshots(
  displayKey: string,
  params?: { source?: string; from?: string; to?: string },
): Promise<{ snapshots: SnapshotRow[] }> {
  const qs = new URLSearchParams();
  if (params?.source) qs.set("source", params.source);
  if (params?.from) qs.set("from", params.from);
  if (params?.to) qs.set("to", params.to);
  const q = qs.toString() ? `?${qs}` : "";
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/snapshots${q}`);
}

export function fetchSealedSnapshots(
  displayKey: string,
  params?: { source?: string; from?: string; to?: string },
): Promise<{ snapshots: SnapshotRow[] }> {
  const qs = new URLSearchParams();
  if (params?.source) qs.set("source", params.source);
  if (params?.from) qs.set("from", params.from);
  if (params?.to) qs.set("to", params.to);
  const q = qs.toString() ? `?${qs}` : "";
  return get(`/v1/sealed/${encodeURIComponent(displayKey)}/snapshots${q}`);
}

// ---- Listings --------------------------------------------------------------

export interface ListingRow {
  id: string;
  source: string;
  captured_at: string;
  listing_id: string | null;
  seller_id: string | null;
  seller_name: string | null;
  seller_feedback_count: number | null;
  seller_feedback_pct: number | null;
  price_cents: number;
  shipping_cents: number | null;
  quantity: number;
  condition: string | null;
  is_direct: boolean | null;
  phantom_score: number | null;
  fake_score: number | null;
}

export function fetchCardListings(
  displayKey: string,
  params?: { source?: string },
): Promise<{ listings: ListingRow[]; captured_at: string | null }> {
  const qs = new URLSearchParams();
  if (params?.source) qs.set("source", params.source);
  const q = qs.toString() ? `?${qs}` : "";
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/listings${q}`);
}

// ---- Graded ----------------------------------------------------------------

export interface CoverageSet {
  game: string;
  set_code: string;
  set_name: string;
  release_date: string | null;
  total_cards: number;
  cards_with_graded_data: number;

  cards_with_raw_prices: number;
  raw_prices_updated: string | null;

  cards_with_psa_prices: number;
  psa_prices_updated: string | null;

  cards_with_cgc_prices: number;
  cgc_prices_updated: string | null;

  cards_with_psa_gem_rate: number;
  psa_gem_rate_updated: string | null;

  cards_with_cgc_gem_rate: number;
  cgc_gem_rate_updated: string | null;

  psa_pop_url: string | null;
  cgc_pop_url: string | null;
  pricecharting_console_url: string | null;
}

// By default the coverage endpoint counts only cards worth grading (holo Rare
// and up). Pass { all: true } to include Common / Uncommon / non-holo Rare.
export function fetchGradedCoverage(
  game = "pokemon",
  opts?: { all?: boolean },
): Promise<{ sets: CoverageSet[] }> {
  const qs = new URLSearchParams();
  if (game) qs.set("game", game);
  if (opts?.all) qs.set("all", "true");
  const q = qs.toString() ? `?${qs}` : "";
  return get(`/v1/graded/coverage${q}`);
}

export interface ROICard {
  card_id: string;
  display_key: string;
  name: string;
  number: string;
  rarity: string | null;
  finish: string | null;
  image_url: string | null;
  price_week: string | null;
  graded_watch: boolean;
  pc_url: string | null;
  raw_price_cents: number | null;
  psa_9_cents: number | null;
  psa_10_cents: number | null;
  cgc_10_cents: number | null;
  psa_gem_pop: number | null;
  psa_total_pop: number | null;
  cgc_gem_pop: number | null;
  cgc_total_pop: number | null;
  psa_9_pop?: number | null;
  cgc_pristine_pop?: number | null; // Pristine + Perfect 10, inside cgc_gem_pop
  cgc_9_5_pop?: number | null;
  cgc_pristine_cents?: number | null; // 90-day sales median
  cgc_9_5_cents?: number | null;
  // PriceCharting full price guide (Riftbound): BGS 9.5 / 10 / Black Label, SGC 10.
  bgs_9_5_cents?: number | null;
  bgs_10_cents?: number | null;
  bgs_10_black_cents?: number | null;
  sgc_10_cents?: number | null;
  bgs_gem_pop?: number | null;
  bgs_total_pop?: number | null;
  bgs_9_5_pop?: number | null;
  // PCG: population by grade ("9", "9.5", "10" = Gem Mint, "Pristine 10", "Flawless 10"),
  // its total, and the median of its sales by grade key (pcg-10, pcg-10-pristine, ...).
  pcg_pop?: Record<string, number> | null;
  pcg_total_pop?: number | null;
  pcg_cents?: Record<string, number> | null;
  // When each value above was captured.
  raw_price_at?: string | null;
  psa_9_at?: string | null;
  psa_10_at?: string | null;
  cgc_10_at?: string | null;
  psa_pop_at?: string | null;
  cgc_pop_at?: string | null;
  tracked?: boolean;
  tracked_reason?: string | null;
}

// Defaults to grading-worthy rarities only; pass { all: true } for every card,
// or { tracked: true } for just the graded tracker's cards.
export function fetchSetGraded(
  game: string,
  setCode: string,
  opts?: { all?: boolean; tracked?: boolean },
): Promise<{ game: string; set_code: string; cards: ROICard[] }> {
  const qs = new URLSearchParams();
  if (opts?.all) qs.set("all", "true");
  if (opts?.tracked) qs.set("tracked", "true");
  const q = qs.toString() ? `?${qs}` : "";
  return get(`/v1/sets/${game}/${setCode}/graded${q}`);
}

export async function updateSetExternalIds(
  game: string,
  code: string,
  name: string,
  patch: Record<string, string | null>,
): Promise<unknown> {
  const BASE = import.meta.env.VITE_API_URL ?? "";
  const auth = await authHeaders();
  return fetch(`${BASE}/v1/admin/sets`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...auth,
    },
    body: JSON.stringify({ game, code, name, external_ids: patch }),
  }).then((r) => {
    if (!r.ok) throw new Error(`${r.status} updateSetExternalIds`);
    return r.json();
  });
}

// ---- Graded refresh (proxied to Python worker) -----------------------------

export type RefreshSource = "psa-pop" | "cgc-pop" | "console-prices";

export interface RefreshJob {
  id: string;
  game: string;
  set_code: string;
  source: RefreshSource;
  url: string;
  status: "pending" | "running" | "succeeded" | "failed";
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  log_tail: string;
}

export async function triggerGradedRefresh(
  game: string,
  setCode: string,
  source: RefreshSource,
  url: string,
): Promise<{ job_id: string; status: string }> {
  const BASE = import.meta.env.VITE_API_URL ?? "";
  const auth = await authHeaders();
  return fetch(`${BASE}/v1/admin/graded/refresh`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...auth,
    },
    body: JSON.stringify({ game, set_code: setCode, source, url }),
  }).then((r) => {
    if (!r.ok) throw new Error(`${r.status} triggerGradedRefresh`);
    return r.json();
  });
}

// A GemRate set page saved from a browser (GemRate's Cloudflare check blocks
// the worker), sent to the worker as a pop refresh.
// The answer to an upload: a CSV export is stored at once (kind "csv"); a
// saved HTML page becomes a worker job to poll.
export type GemRateUploadResult =
  | { kind: "csv"; grader: string; cards: number; rows_written: number; unknown_cards?: string[]; dropped_variants?: string[]; week: string; warnings?: string[] }
  | { kind?: undefined; job_id: string; status: string };

export async function uploadGemRatePage(game: string, setCode: string, source: "psa-pop" | "cgc-pop", file: File): Promise<GemRateUploadResult> {
  const BASE = import.meta.env.VITE_API_URL ?? "";
  const auth = await authHeaders();
  const form = new FormData();
  form.set("game", game);
  form.set("set_code", setCode);
  form.set("source", source);
  form.set("file", file);
  const r = await fetch(`${BASE}/v1/admin/graded/upload-page`, { method: "POST", headers: auth, body: form });
  if (!r.ok) {
    const body = await r.json().catch(() => null);
    throw new Error(body?.message ?? body?.detail ?? `${r.status} upload-page`);
  }
  return r.json();
}

export async function fetchGradedJob(jobId: string): Promise<RefreshJob> {
  const BASE = import.meta.env.VITE_API_URL ?? "";
  const auth = await authHeaders();
  return fetch(`${BASE}/v1/admin/graded/jobs/${encodeURIComponent(jobId)}`, {
    headers: auth,
  }).then((r) => {
    if (!r.ok) throw new Error(`${r.status} fetchGradedJob`);
    return r.json();
  });
}

export async function toggleGradedWatch(displayKey: string, watch: boolean): Promise<{ watch: boolean }> {
  const BASE = import.meta.env.VITE_API_URL ?? "";
  const auth = await authHeaders();
  return fetch(`${BASE}/v1/admin/cards/${encodeURIComponent(displayKey)}/graded-watch`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...auth,
    },
    body: JSON.stringify({ watch }),
  }).then((r) => {
    if (!r.ok) throw new Error(`${r.status} toggle-watch`);
    return r.json() as Promise<{ watch: boolean }>;
  });
}

export interface GradedSnapshot {
  company: string;
  grade: string;
  data_source: string;
  week_start_date: string;
  market_price_cents: number | null;
  last_sale_cents: number | null;
  pop_count: number | null;
  pop_total: number | null;
  gem_rate_pct: number | null;
}

export function fetchCardGraded(displayKey: string): Promise<{
  card_id: string;
  display_key: string;
  snapshots: GradedSnapshot[];
}> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/graded`);
}

// ---- Graded tracker ----------------------------------------------------------
// Curated cards with one column group per source; see
// .github/projects/graded-tracker/ARCHITECTURE.md. Read-only here: sales and
// supply are entered through the MCP server (market-tracker-backend/cmd/mcp).

export interface PcPrice {
  cents: number;
  week_start_date: string;
  captured_at: string;
}

// A grader's latest population: copies at the top grade (PSA 10 / any CGC 10)
// and at 9, out of all graded copies.
export interface PopSummary {
  gem: number;
  nine: number | null; // copies graded a plain 9; null until stored
  nine_five?: number | null; // CGC 9.5s (null for PSA / until stored)
  pristine?: number | null; // CGC Pristine + Perfect 10s, inside gem (null for PSA / until stored)
  total: number;
  week_start_date: string;
  captured_at: string;
}

export interface SalesSummary {
  median_all_in_cents: number | null;
  min_all_in_cents: number | null;
  sold_7d: number;
  sold_window: number;
  sold_total: number;
  last_sold_at: string | null;
  last_all_in_cents: number | null;
  last_recorded_at: string | null;
}

export interface SupplySummary {
  active_count: number;
  observed_at: string;
  closes_at?: string;
}

// Collectibility rank (backend internal/collectibility/collectibility.yaml):
// tier "s", "top" (with position), "a", "b", "c", or none; score 0-100.
export interface CollectRank {
  tier?: "s" | "top" | "a" | "b" | "c";
  position?: number;
  score: number;
}

export interface TrackedPokemon extends CollectRank {
  slug: string;
  name: string;
  dex: number;
}

export interface TrackedCard {
  play?: PlaySummary; // where capital should go (strategy summary)
  card_id: string;
  display_key: string;
  set_code: string;
  name: string;
  number: string;
  finish?: string;
  rarity?: string;
  artist?: string;
  image_url?: string;
  reason: string;
  pinned: boolean;
  excluded: boolean;
  note?: string;
  pricecharting: Record<string, PcPrice>; // grade key -> price
  pop?: Record<string, PopSummary>; // grader ("psa" | "cgc") -> latest pop
  pokemon?: TrackedPokemon; // species on the card; absent for Trainers / items / energy
  artist_rank?: CollectRank;
  sales: Record<string, Record<string, SalesSummary>>; // source -> grade key -> summary
  sales_groups?: Record<string, Record<string, SalesSummary>>; // source -> grade group -> summary
  set_release_date?: string;
  supply: Record<string, Record<string, SupplySummary>>;
}

export interface SourceFreshness {
  latest_data_at: string | null;
  last_run_at: string | null;
  last_run_status: string | null;
  stale: boolean;
  stale_after_days: number; // gem rates: by the set's age (8 / 30 / 90 days)
  recheckable: boolean; // "recheck now" exists (one set's page; not eBay)
  recheck?: RecheckStatus; // the latest one, last 3 days
}

export interface RecheckStatus {
  job_id: number;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  queued_at: string;
  finished_at?: string;
  error?: string;
}

// Queue one source of one set ahead of its schedule (an open recheck is
// returned instead of a second).
export function recheckSetSource(code: string, source: string): Promise<{ recheck: RecheckStatus; already: boolean }> {
  return adminFetch(`/v1/admin/sets/${encodeURIComponent(code)}/recheck`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source }),
  });
}

export interface TrackedResponse {
  game: string;
  sets: string[];
  window_days: number;
  grades: string[];
  sources: Record<string, SourceFreshness>;
  sales_groups?: SalesGroup[];
  cards: TrackedCard[];
}

// One tile in the set browser (language -> era -> set).
export interface BrowseSet {
  code: string;
  name: string;
  lang: "en" | "ja" | string;
  era: string | null; // "me" | "sv" | "swsh" ...
  era_name: string | null;
  release_date: string | null;
  logo_url: string | null;
  cover_url: string | null; // priciest tracked card's art; used when there's no logo
  tracked: number;
  pricecharting_at: string | null;
  fanatics_at: string | null;
  psa_pop_at: string | null;
  cgc_pop_at?: string | null;
  psa_gem_rate_week?: string | null; // week of the newest gem-rate row (YYYY-MM-DD)
  cgc_gem_rate_week?: string | null;
}

// Each set's latest recheck per freshness source (last 3 days).
export function fetchRechecks(): Promise<{ rechecks: Record<string, Partial<Record<string, RecheckStatus>>> }> {
  return adminFetch(`/v1/admin/sets/rechecks`);
}

// Sets with tracked cards; { all: true } adds every other Pokémon set too.
export function fetchTrackedSets(opts?: { all?: boolean }): Promise<{ sets: BrowseSet[] }> {
  return get(`/v1/tracked/sets${opts?.all ? "?all=true" : ""}`);
}

export function fetchTracked(params?: { set?: string; windowDays?: number }): Promise<TrackedResponse> {
  const qs = new URLSearchParams();
  if (params?.set) qs.set("set", params.set);
  if (params?.windowDays) qs.set("window_days", String(params.windowDays));
  const s = qs.toString();
  return get(`/v1/tracked${s ? `?${s}` : ""}`);
}

export interface CardSale {
  id: string;
  grade_key: string;
  source: string;
  sold_at: string;
  price_cents: number;
  buyers_premium_pct?: number;
  shipping_cents?: number;
  all_in_cents: number;
  sale_type?: string;
  external_id?: string;
  cert_number?: string;
  url?: string;
  title_raw?: string;
  note?: string;
  entry_method: string;
  recorded_at: string;
}

export interface CardSalesWeek {
  grade_key: string;
  source: string;
  week_start_date: string;
  sold_count: number;
  median_all_in_cents: number;
  min_all_in_cents: number;
  max_all_in_cents: number;
}

export interface CardSupplySnapshot {
  id: string;
  grade_key: string;
  source: string;
  observed_at: string;
  active_count: number;
  closes_at?: string;
  url?: string;
  note?: string;
  entry_method: string;
}

export function fetchCardSales(displayKey: string): Promise<{
  display_key: string;
  name: string;
  sales: CardSale[];
  weekly: CardSalesWeek[];
  supply: CardSupplySnapshot[];
}> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/sales`);
}

// ---- card history (GET /v1/cards/{key}/history) ----------------------------

export interface SalesGroup {
  key: string; // "psa-10" | "psa-9" | "cgc-10-pristine" | "cgc-10" | "cgc-7-9"
  label: string;
  grades: string[];
}

export interface PcHistoryWeek {
  week_start_date: string;
  raw: number | null;
  psa_9: number | null;
  psa_10: number | null;
  cgc_10: number | null;
  cgc_10_pristine: number | null;
}

// One grade group's Fanatics week. Prices are all-in cents; listed is the
// most copies up for sale at once that week (null = not counted). Sold,
// auctions, Buy Now and prices are null when all 7 days of the week had no
// Fanatics sales data (collectibles-hq#154): show "no data", never 0.
export interface FanaticsHistoryWeek {
  week_start_date: string;
  group: string;
  sold: number | null;
  auctions: number | null;
  buy_now: number | null;
  avg_cents: number | null;
  median_cents: number | null;
  min_cents: number | null;
  max_cents: number | null;
  listed: number | null;
  auction_median_cents: number | null;
  buy_now_median_cents: number | null;
  no_data_days?: number; // days of this week with no Fanatics sales data (1-7; absent = 0)
}

export interface PopHistoryWeek {
  week_start_date: string;
  company: string;
  gem: number;
  nine: number | null;
  pristine: number | null; // CGC Pristine 10 + Perfect 10
  total: number;
}

export interface CardHistory {
  display_key: string;
  name: string;
  weeks: number;
  groups: SalesGroup[];
  pricecharting: PcHistoryWeek[];
  fanatics: FanaticsHistoryWeek[];
  pop: PopHistoryWeek[];
  live: Record<string, LiveGroup>; // grade group -> what's listed on Fanatics now
  live_by_source?: Record<string, Record<string, LiveGroup>>; // source ("fanatics", "ebay") -> grade group -> listed now
}

// What's listed on Fanatics right now in one grade group.
export interface LiveGroup {
  auctions: number;
  auction_bids: number;
  auction_high_cents: number | null;
  auction_low_cents: number | null;
  buy_now: number;
  buy_now_low_cents: number | null; // cheapest Buy Now: the current ceiling
  buy_now_median_cents: number | null;
  checked_at: string | null;
}

export function fetchCardHistory(displayKey: string, weeks = 26): Promise<CardHistory> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/history?weeks=${weeks}`);
}

// ---- history imports (screenshot drop box; admin) ---------------------------

export type ImportSource = "pricecharting" | "fanatics" | "ebay" | "130point" | "other";

export interface HistoryImport {
  id: string;
  display_key: string | null;
  card_name: string | null;
  source: ImportSource;
  grade_hint?: string;
  note?: string;
  content_type: string;
  size_bytes: number;
  status: "pending" | "processing" | "done" | "failed" | "rejected";
  result?: Record<string, unknown>;
  error?: string;
  uploaded_by?: string;
  created_at: string;
  processed_at?: string;
}

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { ...init, headers: { ...(await authHeaders()), ...(init?.headers ?? {}) } });
  if (!res.ok) throw await errorFrom(res);
  return res.json() as Promise<T>;
}

// ---- no-data days (admin; collectibles-hq#154) ------------------------------

export type NoDataScope = "supply" | "sales";
export type NoDataReason = "outage" | "false_zero" | "manual";

// One day of a source: marked no data, or cleared by hand.
export interface NoDataMark {
  source: string;
  scope: NoDataScope;
  day: string; // YYYY-MM-DD, UTC
  no_data: boolean; // true = no data, false = cleared by hand
  reason: NoDataReason | null; // null on a clear
  origin: "auto" | "manual";
  note?: string | null;
  set_by?: string | null;
  updated_at: string;
  detail?: unknown; // the check's figures on automatic marks
}

// available is false until the backend's no-data table is set up.
export interface NoDataList {
  marks: NoDataMark[];
  available: boolean;
}

export interface NoDataSetBody {
  source: string;
  scope: NoDataScope;
  day: string;
  no_data: boolean;
  reason?: NoDataReason; // only on a set
  note: string;
}

// Marks and clears of a source in [from, to] (at most 366 days); no scope = both kinds.
export function fetchNoDataDays(o: { source: string; scope?: NoDataScope; from: string; to: string }): Promise<NoDataList> {
  const q = new URLSearchParams({ source: o.source, from: o.from, to: o.to });
  if (o.scope) q.set("scope", o.scope);
  return adminFetch(`/v1/admin/no-data-days?${q}`);
}

// Set a day as no data or clear it. A 409 means the table isn't set up yet.
export function setNoDataDay(body: NoDataSetBody): Promise<NoDataMark> {
  return adminFetch("/v1/admin/no-data-days", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// boardFetch: a buying board. The server may answer with a saved copy built
// before Phil's latest changes (X-Cache-Built-At); those changes are put back
// on top (boardEdits.ts), and the copy's age and whether it is rebuilding go
// to boardMeta for the page to show. Admin boards send the sign-in token.
async function boardFetch<T>(path: string, admin = true): Promise<T> {
  const res = await fetch(`${BASE}${path}`, admin ? { headers: await authHeaders() } : undefined);
  if (!res.ok) throw await errorFrom(res);
  const data = (await res.json()) as T;
  const builtAt = parseBuiltAt(res.headers.get("X-Cache-Built-At"));
  setBoardMeta(path, { builtAt, updating: res.headers.get("X-Cache-Updating") === "1", fetchedAt: Date.now() });
  return applyBoardEdits(path, data, liveEdits(builtAt));
}

export function uploadHistoryImport(f: {
  displayKey: string;
  source: ImportSource;
  gradeHint?: string;
  note?: string;
  image: Blob;
}): Promise<HistoryImport> {
  const form = new FormData();
  form.set("display_key", f.displayKey);
  form.set("source", f.source);
  if (f.gradeHint) form.set("grade_hint", f.gradeHint);
  if (f.note) form.set("note", f.note);
  form.set("image", f.image, "screenshot");
  return adminFetch("/v1/admin/imports", { method: "POST", body: form });
}

export function fetchHistoryImports(displayKey: string): Promise<{ imports: HistoryImport[] }> {
  return adminFetch(`/v1/admin/imports?display_key=${encodeURIComponent(displayKey)}&limit=50`);
}


// ---- buying analysis (GET /v1/cards/{key}/analysis, /v1/analysis/deals) ------

export interface MarketValue {
  cents: number;
  source: "pricecharting" | "ebay_sold_90d" | "sold_90d" | string;
  as_of?: string;
  basis?: {
    method: string; // pricecharting, median_sold, median_sold_ebay
    window_days: number;
    sales_count: number;
    median_cents?: number;
    pricecharting_cents?: number;
    overrode_pricecharting: boolean;
    note: string;
  };
  check?: PriceCheck; // English cards from Surging Sparks on: suspect / estimate (kept out of EV)
}

// ---- data checks (suspect / estimated prices, confidence, sales collection) ----

export interface PriceCheck {
  suspect: boolean;
  rules?: string[]; // over_raw, nine_over_raw, above_next_grade
  reason?: string;
  against_grade?: string;
  against_cents?: number;
  ratio?: number;
  limit?: number;
  severity?: number;
  estimate: boolean;
  estimate_method?: string;
  estimate_reason?: string;
  sales_90d?: number;
  median_90d_cents?: number;
  sales_180d?: number;
}

export type ConfidenceLevel = "High" | "Medium" | "Low";
export interface Confidence {
  level: ConfidenceLevel;
  reasons: string[];
}

export interface GemRateInfo {
  graded?: number;
  small_sample?: boolean;
  used?: "card" | "set" | "era" | "none" | string;
  scope?: string;
  p10?: number;
  p9?: number;
  week?: string;
  age_days?: number;
}

export interface NetFigures {
  sell_fee_pct?: number;
  ev_cents?: number;
  roi?: number;
  break_even_cents?: number;
}
export interface FeeNets {
  cash: NetFigures;
  fancash: NetFigures;
}

export interface CheckPriceRow {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  set_name: string;
  grade: string;
  price_cents: number;
  source?: string;
  rules: string[];
  reason: string;
  against_grade: string;
  against_cents: number;
  ratio: number;
  limit: number;
  severity: number;
  sales_90d: number;
  median_90d_cents: number | null;
}

export interface CheckPriceReport {
  built_at: string;
  scope_from: string;
  limits: Record<string, number>;
  counts: Record<string, number>;
  sets: { code: string; name: string }[];
  rows: CheckPriceRow[];
}

export function fetchCheckPrices(set?: string): Promise<CheckPriceReport> {
  return get(`/v1/analysis/check-prices${set ? `?set=${encodeURIComponent(set)}` : ""}`);
}

export interface SalesSourceRow {
  source: string;
  last_sale_at?: string;
  last_recorded_at?: string;
  days_since_last_sale?: number;
  sales_30d: number;
  sales_90d: number;
  cards_with_sale_90d: number;
  status: "collecting" | "not_collecting" | "never" | string;
}

export interface SalesCollectionSet {
  code: string;
  name: string;
  release_date?: string;
  cards: number;
  psa100_no_psa10_90d: number;
  sources: SalesSourceRow[];
}

export interface SalesCollectionReport {
  built_at: string;
  scope_from: string;
  collecting_within_days: number;
  psa_copies_min: number;
  sets: SalesCollectionSet[];
}

export function fetchSalesCollection(set?: string): Promise<SalesCollectionReport> {
  return get(`/v1/analysis/sales-collection${set ? `?set=${encodeURIComponent(set)}` : ""}`);
}

export interface GradeAnalysis {
  grade: string; // raw, psa-10, psa-9, cgc-10, cgc-10-pristine
  market?: MarketValue;
  expected_ratio?: number;
  expected_all_in_cents?: number;
  expected_hammer_cents?: number;
  max_bid_cents?: number;
  max_all_in_cents?: number;
  flip_margin?: number;
  supply?: "quiet" | "usual" | "heavy" | "dump";
  live_auctions: number;
  usual_auctions_per_week: number;
  card_auction_weeks: number;
  card_ratio?: number;
  baseline_ratio?: number;
  ceiling_cents?: number;
  ceiling_source?: string;
  ceiling_as_of?: string;
  sales_per_week: number;
  spread?: number;
  sales_90d: number;
  buy_now_listings: number;
  bin_sales_per_week: number;
  weeks_of_supply?: number;
  next_week_auctions: number;
}

export interface BuyAction {
  kind: "buy_raw_to_grade" | "buy_raw_to_grade_cgc" | "buy_psa10" | "bid_auction" | "buy_now" | "watch";
  grade?: string;
  headline: string;
  why: string;
  max_cents?: number;
  metrics?: ActionMetrics;
}

export interface ActionMetrics {
  market_cents?: number;
  bottom_cents?: number;
  bottom_month?: number;
  months_to_bottom: number;
  buy_under_cents?: number;
  card_change?: number;
  curve_bottom?: number;
  phase?: string;
  break_even_cents?: number;
  target_cents?: number;
  release_cents?: number;
  release_estimated?: boolean;
  now_vs_release?: number;
  now_vs_bottom?: number;
  low_range?: [number, number];
}

export interface ServiceTier {
  name: string;
  fee_cents: number;
  max_value_cents: number; // 0 = no cap
  turnaround_days: number;
  monthly_cap?: number; // cards per account per month (PSA Bulk: 50); 0 / absent = none
  min_cards?: number; // smallest submission (PSA Bulk: 15)
}

export interface Grader {
  name: string;
  ship_cents: number; // per card, both ways
  return_ship_cents?: number; // part of ship_cents that is the trip back (Pricing API 1.41); 0/absent = not set
  tiers: ServiceTier[];
}

// The selling-fee keys of sell_venues (Pricing API 1.27). The rest of
// sell_venues (COMC, TCGplayer, consignment tiers) is kept as saved.
export interface SellFees {
  ebay_fee_tax_pct: number; // eBay's final value fee is also charged on this sales tax
  fanatics_bin_fee_pct: number; // Buy Now cash fee under the threshold
  fanatics_bin_high_fee_pct: number; // Buy Now cash fee at or over it (FanCash at face is taken instead)
  fanatics_bin_high_at_pct: number; // the threshold, × the guide
  fanatics_auction_bonus_pct: number; // seller bonus tier on an auction cash payout (0-0.15)
  cgc_fanatics_grading_cents: number; // CGC through Fanatics, per card (0 = off)
  cgc_fanatics_inbound_cents: number;
  cgc_fanatics_turnaround_days: number; // 0 = CGC's cheapest tier's
}

export interface AnalysisSettings {
  graders: Record<string, Grader>;
  sell_venues?: Partial<SellFees> & Record<string, unknown>;
  sourcing_pct: number;
  capital_rate: number;
  use_timing: boolean;
  // cards of these sets join the watchlist (with these presets' targets) the first time a copy is up for auction
  auto_watch?: { sets: string[]; presets: string[] };
  value_source?: "pricecharting" | "comps" | "ebay"; // where a grade's market value comes from
  sell_fee_pct: number;
  exit_fee_pct: number;
  pcg_flawless_vs_pristine?: number;
  sealed_assume_free_ship?: boolean; // sealed buying: a shop's free-shipping minimum counts as met // PCG Flawless as a multiple of Pristine (0: leave its upside out)
  premium_pct: number;
  target_margin: number;
  min_roi: number;
  min_profit_cents: number;
  buy_ten_below_ev: number;
  benchmark_rate: number;
  miss_floor_cgc_cents: number;
  miss_floor_psa_cents: number;
  auto_prep?: AutoPrepRules;
  snipe?: SnipeRules;
  collector_crypt?: CCRules;
  no_data?: NoDataRules; // no-data days: when the daily check marks a source day (collectibles-hq#154)
  sales_drop?: SalesDropRules; // weekly sales alert on the Developer status page (optional until the backend ships it)
  grade_profit?: GradeProfitRules; // profit per graded copy and suggested tiers (optional until the backend ships it)
  out_of_print_months: number;
  crack_psa9_to_cgc10_rate: number;
  crack_cgc10_to_psa10_rate: number;
  regrade_rates?: RegradeRate[]; // regrade board: per slab grade and target, the share back at the target's top grade
  crack_damage_pct?: number;
  bid_win_share?: number; // suggested max bid: the share of a consigner's raw finals it beats
  gemrate_auto_refresh?: boolean; // weekly pop jobs fetch GemRate pages (off: blocked by GemRate; upload CSV exports instead)
  psa_pop?: PSAPopRules; // PSA populations for owned slabs, read by fg-collect-core's daily job (optional until the backend ships it)
  ebay_ship_cents: number;
  ebay_envelope_cents?: number; // raw cards under ebay_envelope_max_cents ship as an eBay Standard Envelope
  ebay_envelope_max_cents?: number;
  sealed_ship_cents?: Record<string, number>; // sealed timing: shipping per sealed product type, for returns after selling costs
  vault_inbound_cents: number;
  vault_withdraw_cents: number;
  list_markup_pct: number;
  accept_offer_pct: number;
  min_offer_pct: number;
  updated_at?: string;
  updated_by?: string;
}

export interface GradingEV {
  grader: string;
  tier?: string;
  fee_cents: number;
  ship_cents: number;
  turnaround_days: number;
  sourcing_pct: number;
  capital_rate: number;
  sell_fee_pct: number;
  ten_drift: number;
  p10: number;
  p9?: number;
  p_top?: number; // CGC Pristine share
  cost_cents: number;
  time_cost_cents: number;
  ev_cents: number;
  roi: number;
  cost_per_10_cents?: number;
  break_even_cents?: number;
  ten_value?: number;
  max_raw_cents?: number;
  break_even_raw_cents?: number;
  nine_cents?: number;
  nine_source?: string;
  working?: EVWorking;
  break_even_working?: BreakEvenWorking;
  fancash_fee_pct?: number;
  tier_note?: string; // over every tier's value cap: the highest tier was used
  nets?: FeeNets; // cash (headline, sorts) and FanCash
  gem_source?: string; // card, set, era
  gem_scope?: string;
  excluded?: string[]; // prices left out (suspect, estimate)
}

// The cost to make a 10, figure by figure (GradingEV.break_even_working).
export interface BreakEvenWorking {
  raw_cents: number;
  cost_cents: number; // per graded copy
  salvage_cents: number; // what the misses bring back per copy, after the fee
  ten_share: number; // 10s (Pristine included) per copy graded
  cost_per_10_cents: number;
  sell_fee_pct: number;
  break_even_cents: number;
}

export interface MakeRow {
  display_key: string;
  name: string;
  set_code: string;
  image_url?: string;
  months_since_release?: number;
  in_print: boolean;
  grade: "psa-10" | "cgc-10";
  market: MarketValue;
  sales_90d: number;
  cheapest_buy_now_cents?: number;
  cheapest_buy_now_source?: string;
  buy_now_listings: number;
  break_even_cents: number;
  gap_pct: number; // market / cost to make - 1
  make: GradingEV;
  // This week's Fanatics auctions of this grade.
  auctions_this_week: number;
  auction_bids: number;
  auction_low_cents?: number; // lowest current bid (hammer)
  expected_all_in_cents?: number; // the usual close for this week's supply
  max_bid_under_make_cents?: number; // most to bid and pay no more than the cost to make, all-in
}

export function fetchMakeVsMarket(): Promise<{ count: number; rows: MakeRow[]; formula: string; settings: Record<string, unknown> }> {
  return get(`/v1/analysis/make-vs-market`);
}

// One copy's grading math, line by line: cost lines add up to cost_cents,
// outcomes (share x price) to gross_cents; net - cost = profit.
export interface EVLine { label: string; share?: number; unit_cents?: number; cents: number; note?: string }
export interface EVWorking {
  cost: EVLine[];
  outcomes: EVLine[];
  gross_cents: number;
  sell_fee_cents: number;
  net_cents: number;
  cost_cents: number;
  profit_cents: number;
}

export interface FairValue {
  grade: string; // psa-10, cgc-10
  grader: string;
  tier: string;
  make_cents: number;
  desirability?: string;
  cards?: number;
  low_cents?: number;
  mid_cents?: number;
  high_cents?: number;
  market_cents?: number;
  markup_median?: number;
  card_markup?: number;
  position?: "below" | "within" | "above";
  turnaround_days: number;
}

export interface Lifecycle {
  grade: string;
  curve_lang: string;
  month: number;
  phase: "falling" | "bottom" | "recovering" | "unknown";
  bottom_month: number;
  window_from: number;
  window_to: number;
  to_bottom: number;
  post_hype: boolean;
  provisional: boolean;
  min_sets: number;
  curve_category: string;
  bottom_change: number;
  now_change: number;
  market_cents?: number;
  launch_cents?: number;
  card_change?: number;
  bottom_cents?: number;
  buy_under_cents?: number;
  months_to_bottom: number;
  release_cents?: number;
  release_estimated?: boolean;
  now_vs_release?: number;
  now_vs_bottom?: number;
  low_range?: [number, number];
  bottom_vs_release: number;
  low_cards?: number;
}

export interface CurvePoint {
  month: number;
  change: number;
  n: number;
  sets: number;
}

export type CurveCategory = "all" | "ir" | "sir" | "ultra" | "gold" | "gallery" | "promo" | string; // or a factor bucket: poke:top, artist:a, trainer:waifu_s, scarcity:4
export type CurveGrade = "raw" | "psa-10" | "psa-9" | "cgc-10" | "cgc-10-pristine" | "cgc-7-9" | "premium";
export type CurveLang = "en" | "ja" | "all";

export interface ReleaseCurve {
  category: CurveCategory;
  grade: CurveGrade;
  lang: CurveLang;
  points: CurvePoint[];
  bottom_month: number;
  bottom_change: number;
  window_from: number;
  window_to: number;
  provisional: boolean;
  min_sets: number;
  cards: number;
  returns: { buy_month: number; hold_months: number; change: number }[];
}

export interface CurveBottoms {
  category: CurveCategory;
  grade: string;
  lang: string;
  cards: number;
  sets: number;
  median_month: number;
  p25_month: number;
  p75_month: number;
  median_drop: number;
  low_ratio?: number; // each card's low ÷ its release price: median and middle half
  low_ratio_p25?: number;
  low_ratio_p75?: number;
}

export interface Appreciation {
  cards: number;
  sets: number;
  median: number;
  p25: number;
  p75: number;
  beat_share: number;
  net_median_2y: number;
  p10: number;
  down_share: number;
  median_drawdown: number;
}

export interface WindowRow {
  category: CurveCategory;
  grade: CurveGrade;
  lang: CurveLang;
  bottom_month: number;
  bottom_change: number;
  window_from: number;
  window_to: number;
  hold_rate?: number;
  hold_months?: number;
  trailing?: Appreciation;
  outperforms: boolean;
  provisional: boolean;
  min_sets: number;
  cards: number;
  month4_change?: number;
  post_hype?: { buy_at: "month_4" | "bottom"; buy_month: number; hold_months: number; yearly: number; total: number }[];
}

export interface ReleaseCurves {
  built_at: string;
  benchmark: number;
  sell_fee_pct: number;
  curves: ReleaseCurve[];
  bottoms: CurveBottoms[];
  table: WindowRow[];
  scarcity_bounds?: number[];
  pull_bands?: PullBand[];
  gem_bands?: GemBand[];
}

// Easy / medium / hard to pull, per rarity tier and language: packs to pull
// one specific card, more than 1 SD below / within / above the sets' mean
// (log scale, each set counted once).
export interface PullBand {
  tier: string;
  lang: string;
  sets: number;
  typical_packs: number;
  easy_below: number;
  hard_above: number;
  log_sd: number;
  easy_sets: number;
  medium_sets: number;
  hard_sets: number;
}

// PSA gem rate thirds per language (cards with 50+ graded).
export interface GemBand {
  lang: string;
  cards: number;
  low_below: number;
  high_from: number;
  median: number;
}

// Packs to open to pull one exact card (measured per-rarity rates).
export interface PullOdds {
  rarity_label: string;
  packs_per_rarity: number;
  cards_in_rarity: number;
  packs_per_copy: number;
  source: string;
  fetched_at: string;
}

export interface CardAnalysis {
  sale_drift?: Record<string, SaleDrift>; // psa / cgc: days to the sale and the 10's expected move by then
  display_key: string;
  name: string;
  set_code: string;
  pull_odds?: PullOdds;
  months_since_release?: number;
  gem_rates: Record<string, number>;
  image_url?: string;
  grading?: GradingEV;
  grading_by: Record<string, GradingEV>;
  fair: FairValue[];
  lifecycle: Record<string, Lifecycle>;
  strategy?: Strategy;
  grades: GradeAnalysis[];
  trend?: Record<string, number>;
  collectibility: Record<string, number>;
  actions: BuyAction[];
  flags: string[];
  settings: AnalysisSettings;
  in_check_scope?: boolean;
  gem_rate_info?: Record<string, GemRateInfo>; // psa, cgc
  grading_reason_by?: Record<string, string>;
  confidence?: Confidence;
}

export interface Deal {
  display_key: string;
  name: string;
  set_code: string;
  image_url?: string;
  months_since_release?: number;
  phase?: Lifecycle["phase"];
  post_hype?: boolean;
  timing_provisional?: boolean;
  fair?: FairValue;
  action: BuyAction;
  margin: number; // Buy Now deals: net resale at market ÷ the ask − 1
  market_cents: number;
  ask_cents?: number; // Buy Now deals: the listed price
  cost_to_make_cents?: number; // Buy Now deals on a 10: what grading for one costs
  sell_speed?: SellSpeed; // graded deals: how fast a Fanatics Buy Now sells
  confidence?: Confidence;
}

function analysisQS(o?: { targetMargin?: number; exitFeePct?: number }): URLSearchParams {
  const q = new URLSearchParams();
  if (o?.targetMargin != null) q.set("target_margin", String(o.targetMargin));
  if (o?.exitFeePct != null) q.set("exit_fee_pct", String(o.exitFeePct));
  return q;
}

// Latest reading of a card from each outside price source.
export interface PriceReading {
  source: "pokemonpricetracker" | "poketrace" | string;
  channel: "tcgplayer" | "ebay" | "sold" | "cardmarket" | string;
  grade: string;
  condition?: string;
  metric: string; // market, low, avg, median, median_7d, median_30d, avg_7d, avg_30d, smart_market
  price_cents: number;
  sample_n?: number;
  confidence?: string;
  as_of?: string;
  observed_on: string;
}

export function fetchPriceSources(displayKey: string): Promise<{ readings: PriceReading[] }> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/price-sources`);
}

export function fetchCardAnalysis(displayKey: string, o?: { targetMargin?: number; exitFeePct?: number }): Promise<CardAnalysis> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/analysis?${analysisQS(o)}`);
}

export function fetchDeals(o?: { targetMargin?: number; exitFeePct?: number; kind?: string; limit?: number; afterHype?: boolean; lang?: "en" | "ja" | "zh" }): Promise<{ deals: Deal[]; settings: AnalysisSettings }> {
  const q = analysisQS(o);
  if (o?.kind) q.set("kind", o.kind);
  if (o?.afterHype) q.set("after_hype", "1");
  if (o?.lang) q.set("lang", o.lang);
  q.set("limit", String(o?.limit ?? 100));
  return get(`/v1/analysis/deals?${q}`);
}

export function fetchReleaseCurves(lang?: string): Promise<ReleaseCurves> {
  return get(`/v1/analysis/release-curves${lang ? `?lang=${lang}` : ""}`);
}

export function fetchSettings(): Promise<{ settings: AnalysisSettings; defaults: AnalysisSettings }> {
  return get("/v1/settings");
}

export function saveSettings(s: AnalysisSettings): Promise<{ settings: AnalysisSettings; defaults: AnalysisSettings }> {
  return adminFetch("/v1/admin/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(s),
  });
}

export interface StrategyStep {
  kind: "grade_raw" | "sell_misses" | "bid" | "buy_now" | "hold" | "wait" | string;
  text: string;
  cents?: number;
}

export interface Projection {
  grade: string;
  yearly: number;
  net_yearly_2y: number;
  beats_benchmark: boolean;
  basis: { category: string; median: number; cards: number; beat_share: number }[];
}

export interface Strategy {
  stance: "invest" | "grade" | "flip" | "wait" | "pass";
  headline: string;
  steps: StrategyStep[];
  projection: Record<string, Projection>;
}

export interface PlaySummary {
  stance: Strategy["stance"];
  headline: string;
  projection?: number;
  raw_cents?: number;
  bottom_cents?: number;
  target_cents?: number;
  break_even_cents?: number;
  break_even_psa_cents?: number; // highest raw price at which grading with PSA nets $0 (public gem rate)
  break_even_cgc_cents?: number; // the same with CGC, Pristines at their own price
  projection_raw?: number; // a raw copy's yearly return held two years, after fees
  // A gradable raw copy bought today, held two years, then graded at PSA
  // (or sold raw if that nets more): yearly after every fee.
  projection_gradable?: number;
  grade_later?: GradeLater;
  bid_cents?: number;
  grader?: string;
  release_cents?: number;
  release_estimated?: boolean;
  now_vs_release?: number;
  now_vs_bottom?: number;
  low_range?: [number, number];
  exp_bottom_cents?: number;
  bottom_vs_release?: number;
  // Raw on its tier's release curve: phase, the typical drop still to come
  // and when, and the tier's yearly change after its low.
  raw_phase?: "falling" | "bottom" | "recovering" | "unknown";
  raw_to_bottom?: number;
  raw_bottom_month?: number;
  raw_months_to_bottom?: number;
  raw_after_low_yearly?: number;
}

export interface AuctionWeek {
  week: string;
  auctions: number;
  auction_median_all_in_cents?: number;
  auction_median_hammer_cents?: number;
  auction_low_all_in_cents?: number;
  auction_high_all_in_cents?: number;
  buy_now_sales: number;
  buy_now_median_cents?: number;
  ebay_sales: number;
  ebay_median_cents?: number;
  raw_cents?: number;
  floor_cents?: number;
  make_ten_cents?: number;
}

export interface AuctionWeeks {
  display_key: string;
  grade: string;
  grader?: string;
  tier?: string;
  fee_cents: number;
  ship_cents: number;
  gem_rate?: number;
  weeks: AuctionWeek[];
  this_week_auctions: number;
  next_week_auctions: number;
  buy_now_listings: number;
  buy_now_low_cents?: number;
  weeks_of_supply?: number;
  avg_auctions_per_week: number;
}

export function fetchAuctionWeeks(displayKey: string, grade: string): Promise<AuctionWeeks> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/auction-weeks?grade=${grade}&weeks=26`);
}

export type WatchIntent = "grade" | "invest" | "flip" | "watch";

export interface WatchItem {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  set_name: string;
  set_release_date?: string;
  image_url?: string;
  intent: WatchIntent;
  auto_fanatics?: boolean; // auto-prep: any live Fanatics copy goes to Buying prep
  hunting?: boolean; // actively hunted: Hunting board, searched and pre-graded first
  targets?: BuyTarget[];
  note?: string;
  added_by?: string;
  created_at: string;
  psa10_cents?: number;
  cgc10_cents?: number;
  pristine_cents?: number; // CGC Pristine 10
  score_grade_psa?: number; // buy raw to grade with PSA, 0-100
  score_grade_cgc?: number; // ... with CGC
  play?: PlaySummary;
  targets_detail?: WatchTarget[];
  hits?: number;
  tier?: WatchTier | null; // Phil's own S–D label; missing = none
  tiering?: Tiering; // the numbers behind a tier
}

// Tiering: per watched card, at the fees in Settings (backend tiering.go).
// A missing field means it can't be worked out ("—"), never zero.
export interface Tiering {
  raw_cents?: number;
  psa_fee_cents?: number;
  psa_ship_cents?: number;
  cgc_fee_cents?: number;
  cgc_ship_cents?: number;
  sell_fee_pct: number;
  cost_cents?: number; // raw + PSA fee + PSA shipping
  psa9_cents?: number;
  psa10_cents?: number;
  profit10_cents?: number;
  result9_cents?: number;
  psa_gem_rate?: number;
  psa9_rate?: number;
  cgc10_rate?: number; // any CGC 10, Pristine included
  pristine_rate?: number;
  cgc10_cents?: number;
  pristine_cents?: number;
  cgc_cost_cents?: number;
  psa_ev_cents?: number;
  psa_roi?: number;
  cgc_ev_cents?: number;
  cgc_roi?: number;
  exp_low_cents?: number;
  psa10_at_sale_cents?: number;
  sale_days?: number;
  ten_drift?: number;
}

// Set, change or clear ("" / null) the tier on cards. add: watch the cards
// that aren't on the watchlist yet (set page). failed names cards not done.
export async function setWatchTier(displayKeys: string[], tier: WatchTier | null, add = false): Promise<{ updated: number; failed: string[] }> {
  const r = await adminFetch<{ updated: number; failed?: string[] }>(`/v1/admin/watchlist/tier`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ display_keys: displayKeys, tier: tier ?? "", add }),
  });
  const failed = r.failed ?? [];
  for (const k of displayKeys) {
    if (failed.includes(k)) continue;
    if (add) recordEdit({ kind: "star", key: k, on: true });
    recordEdit({ kind: "tier", key: k, tier });
  }
  return { updated: r.updated, failed };
}

// showPassed: also list the hits you passed on (with their review).
// game: each game's watchlist is separate (the server defaults to Pokémon).
// watchlistPath: the Watchlist's URL, also the board key its refreshed rows are built for.
export function watchlistPath(keysOnly = false, showPassed = false, game: "pokemon" | "riftbound" = "pokemon"): string {
  const q = new URLSearchParams();
  if (keysOnly) q.set("keys_only", "1");
  if (showPassed) q.set("show_passed", "1");
  if (game !== "pokemon") q.set("game", game);
  const qs = q.toString();
  return `/v1/admin/watchlist${qs ? `?${qs}` : ""}`;
}

export function fetchWatchlist(keysOnly = false, showPassed = false, game: "pokemon" | "riftbound" = "pokemon"): Promise<{ count: number; items: WatchItem[] }> {
  return boardFetch(watchlistPath(keysOnly, showPassed, game));
}

export function setAutoFanatics(displayKey: string, on: boolean): Promise<unknown> {
  return adminFetch(`/v1/admin/watchlist/${encodeURIComponent(displayKey)}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ auto_fanatics: on }),
  });
}

export async function watchCard(displayKey: string, intent: WatchIntent, note?: string): Promise<unknown> {
  const r = await adminFetch(`/v1/admin/watchlist/${encodeURIComponent(displayKey)}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ intent, note }),
  });
  recordEdit({ kind: "star", key: displayKey, on: true });
  return r;
}

export async function unwatchCard(displayKey: string): Promise<void> {
  const res = await fetch(`${BASE}/v1/admin/watchlist/${encodeURIComponent(displayKey)}`, { method: "DELETE", headers: await authHeaders() });
  if (!res.ok && res.status !== 204) throw new Error(`${res.status}`);
  recordEdit({ kind: "remove", key: displayKey });
}

// ---- Automation (job queue + worker) ----

export interface KindConfig {
  enabled: boolean;
  cadence_hours?: Record<string, number>;
  batch_size?: number;
  delay_ms?: number;
  daily_hour_utc?: number;
  every_hours?: number; // consigner sweeps: hours between sweeps of each big consigner
  min_raw?: number; // consigner sweeps: live raw copies that make a consigner big
  model?: string;
  effort?: "low" | "medium" | "high";
  max_items?: number;
  timeout_s?: number;
  daily_cap?: number; // agent kinds: most jobs a UTC day (0 = the purpose's default)
}

export interface TierRules {
  hot_new_set_months: number;
  hot_owned: boolean;
  hot_watchlist: boolean;
  warm_pokemon_tiers: string[];
  warm_artist_tiers: string[];
  warm_rarity_tiers: string[];
}

export interface Automation {
  enabled: boolean;
  tiers: TierRules;
  kinds: Record<string, KindConfig>;
  agents: { mode: "primary_first" | "balanced" };
  // app-wide AI: suspend switch + most Claude jobs a UTC day (default 40; open-weight not counted)
  ai?: { suspended: boolean; daily_cap: number };
  updated_at?: string;
  updated_by?: string;
}

export interface Job {
  id: number;
  kind: string;
  lane: string;
  scope: { tiers?: Record<string, number>; card_ids?: string[] };
  priority: number;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  source: string;
  requested_by?: string;
  claimed_by?: string;
  claimed_at?: string;
  finished_at?: string;
  attempts: number;
  result?: Record<string, unknown>;
  error?: string;
  created_at: string;
}

export interface AutomationStatus {
  settings: Automation;
  defaults: Automation;
  tiers: Record<string, { cards: number; due: Record<string, number> }>;
  queue: Record<string, number>;
  workers: { name: string; last_seen: string; online: boolean; info: Record<string, unknown> }[];
  recent: Job[];
  ai_today?: { claude_jobs: number; cap: number; suspended: boolean };
}

export interface SettingChange {
  at: string;
  key: string;
  old: unknown;
  new: unknown;
  actor?: string;
}

export function fetchAutomation(): Promise<AutomationStatus> {
  return get("/v1/automation");
}

export function saveAutomation(a: Automation): Promise<AutomationStatus> {
  return adminFetch("/v1/admin/automation", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(a) });
}

export function runJob(body: { kind: string; tier?: string; card_keys?: string[] }): Promise<{ id: number }> {
  return adminFetch("/v1/admin/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export async function cancelJob(id: number): Promise<void> {
  const res = await fetch(`${BASE}/v1/admin/jobs/${id}/cancel`, { method: "POST", headers: await authHeaders() });
  if (!res.ok && res.status !== 204) throw new Error(`${res.status}`);
}

export function fetchSettingsAudit(prefix = ""): Promise<{ changes: SettingChange[] }> {
  return adminFetch(`/v1/admin/settings-audit?prefix=${encodeURIComponent(prefix)}&limit=200`);
}

export interface AgentFinding {
  id: number;
  job_id?: number;
  kind: "agent_deal_vetting" | "agent_data_triage" | string;
  display_key?: string;
  card_name?: string;
  subject: string;
  verdict: "ok" | "flag" | "fix" | "info" | string;
  summary: string;
  details: { issues?: string[]; fix?: string; confidence?: string; title?: string; url?: string; price_cents?: number; grade_key?: string };
  model?: string;
  account?: string;
  created_at: string;
}

export function fetchFindings(o?: { kind?: string; card?: string; limit?: number }): Promise<{ findings: AgentFinding[] }> {
  const q = new URLSearchParams();
  if (o?.kind) q.set("kind", o.kind);
  if (o?.card) q.set("card", o.card);
  q.set("limit", String(o?.limit ?? 100));
  return get(`/v1/agent/findings?${q}`);
}

// ---- This week's auctions (Deals) -------------------------------------------

export interface AuctionSource {
  source: string;
  auctions: number;
  next_week: number;
  bids: number;
  high_bid_cents?: number;
  low_bid_cents?: number;
  first_ends_at?: string;
}

export interface AuctionListing {
  price_cents: number;
  title: string;
  url?: string;
  kind: "buy_now" | "auction";
  ends_at?: string;
}

export interface LaunchAnchor {
  sales: number;
  avg_cents: number;
  at_month: number;
  first_sold_at: string;
  now_cents?: number;
  after: { months_after_first: number; month: number; date: string; expected_cents: number; extrapolated?: boolean }[];
  note?: string;
}

export interface EdgeCalc {
  edge_pct?: number;
  adjusted_pct?: number; // edge x confidence weight: what "Biggest edge" sorts by
  steal_pct?: number;
  projected_all_in_cents: number;
  projected_hammer_cents: number;
  usual_close_cents: number;
  usual_weeks: number;
  method: "card_history" | "grade_model";
  supply_bucket: string;
  supply_adj_pct: number;
  supply_source: "card" | "grade" | "none";
  live_this_week: number;
  fanatics_closes_per_week: number;
  buy_now_listings: number;
  sales_per_week: number;
  resale: {
    channel: "ebay" | "fanatics_buy_now" | "market";
    gross_cents: number; fees_cents: number; net_cents: number;
    ebay_median_cents?: number; ebay_sales: number;
    fanatics_buy_now_median_cents?: number; fanatics_buy_now_sales: number;
    trend_pct?: number;
  };
  breakeven_cents?: number;
  vs_breakeven_pct?: number;
  weeks_to_sell?: number;
  confidence: "low" | "medium" | "high";
  why: string[];
}

export interface AuctionDeal {
  display_key: string;
  name: string;
  set_code: string;
  image_url?: string;
  grade: string;
  search_title?: string;
  months_since_release?: number;
  sources: AuctionSource[];
  live_auctions: number;
  next_week_auctions: number;
  usual_per_week: number;
  usual_fanatics_auctions_per_week?: number;
  pressure?: number; // live ÷ copies sold a week (every channel)
  usual_listed_per_week: number; // Fanatics auctions listed a week, from its first auctioned week
  listing_surge?: number; // this week's Fanatics auctions ÷ usual listed
  first_listed_week?: boolean; // never auctioned in the last 12 weeks: no baseline
  listings?: AuctionListing[];
  value?: { cents: number; source: string; basis?: { method: string; sales_count: number; note: string; pricecharting_cents?: number } };
  expected_hammer_cents?: number;
  expected_all_in_cents?: number;
  breakeven_cents?: number;
  cost_to_make_cents?: number;
  gem_rate_source?: string;
  make_ten?: MakeTen;
  launch?: LaunchAnchor;
  weeks: { week: string; closed: number; avg_cents?: number; vs_breakeven?: number }[];
  our_value_cents?: number;
  snipe_all_in_cents?: number;
  snipe_hammer_cents?: number;
  edge?: number;
  edge_calc?: EdgeCalc;
  links?: MarketLinks;
  auction_low?: { hammer_cents: number; all_in_cents: number; sold_at: string; url?: string; auctions: number };
  fanatics_bin_low_cents?: number;
  fanatics_bin_listings: number;
  fanatics_bin_sold_median_cents?: number;
  fanatics_bin_sold_n: number;
  sell_speed?: SellSpeed; // relisting it as a Fanatics Buy Now: how fast it goes
  advice?: { signal: "sell_now" | "hold"; hold_months: number; reason: string };
  projection_confidence?: "low" | "medium" | "high";
  auction_discount?: AuctionDiscount;
  timing?: { phase: "hype" | "post_hype" | "out_of_print" | "recovering" | "unknown"; phase_label: string; raw_action?: string; grade_action?: string; headline?: string };
  flags: string[];
}

export function fetchAuctionDeals(o?: { lang?: "en" | "ja" | "zh"; limit?: number }): Promise<{
  count: number;
  auctions: AuctionDeal[];
  settings: { target_margin: number; sell_fee_pct: number; buyers_premium_pct: number };
}> {
  const q = new URLSearchParams();
  if (o?.lang) q.set("lang", o.lang);
  if (o?.limit) q.set("limit", String(o.limit));
  return get(`/v1/deals/auctions?${q}`);
}

// ---- Set buy windows ----------------------------------------------------------

export interface SetWindow {
  grade: "raw" | "psa-10" | "cgc-10";
  tier: string; // all, ir, sir, ultra, gold, gallery, promo
  curve: string;
  curve_lang: CurveLang;
  cards: number;
  from: number;
  to: number;
  bottom_month: number;
  status: "in_window" | "before" | "after" | "unknown";
  action: "buy" | "watch_only" | "wait" | "past" | "unknown";
  months_to_window?: number;
  to_bottom: number;
  from_bottom: number;
  provisional: boolean;
  min_sets: number;
  headline: string;
}

export interface SetWindows {
  code: string;
  name: string;
  lang: "en" | "ja" | "zh";
  release_date?: string;
  months_since_release: number;
  tracked: number;
  tiers: Record<string, number>;
  in_print: boolean;
  print_source: "override" | "age";
  windows: SetWindow[];
}

export function fetchSetWindows(lang?: "en" | "ja" | "zh"): Promise<{ band: number; out_of_print_months: number; sets: SetWindows[] }> {
  return get(`/v1/analysis/set-windows${lang ? `?lang=${lang}` : ""}`);
}

// Watchlist buy strategies, each a set of grades (see watch_targets on the
// backend). A price rule prices each copy by its own grade's market.
export type BuyTarget = "raw_grade" | "raw_invest" | "cgc_10" | "psa_10" | "regrade";
export const BUY_TARGETS: { key: BuyTarget; label: string; grades: string; hint: string }[] = [
  { key: "raw_grade", label: "Raw to grade", grades: "raw", hint: "Raw copies to send in for grading" },
  { key: "raw_invest", label: "Raw to invest", grades: "raw + graded under 10", hint: "Raw copies and every graded copy under 10 (PSA 9, CGC 9.5, BGS 8.5, ...), to hold" },
  { key: "cgc_10", label: "CGC 10", grades: "CGC 10 + Pristine", hint: "CGC Gem Mint 10 and Pristine 10, each priced against its own market" },
  { key: "psa_10", label: "PSA 10", grades: "PSA 10", hint: "PSA 10" },
  { key: "regrade", label: "Regrade 9s", grades: "any 9 / 9.5", hint: "PSA, CGC, BGS, SGC, TAG and ACE 9s and 9.5s, to crack and regrade" },
];
// The strategy for a single grade (set-page buttons, buy windows).
export const STRATEGY_FOR_GRADE: Record<string, BuyTarget> = { raw: "raw_grade", "psa-10": "psa_10", "cgc-10": "cgc_10", "cgc-10-pristine": "cgc_10", "psa-9": "regrade", "cgc-9": "regrade" };
// The price rules each strategy can use.
export const RULES_FOR: Record<BuyTarget, RuleKind[]> = {
  raw_grade: ["max_raw", "pct_market", "fixed"],
  raw_invest: ["pct_market", "fixed"],
  cgc_10: ["pct_market", "cost_to_make", "fixed"],
  psa_10: ["pct_market", "cost_to_make", "fixed"],
  regrade: ["pct_market", "fixed"],
};

// Buy targets with a price rule (see watch_targets on the backend).
export type RuleKind = "pct_market" | "cost_to_make" | "max_raw" | "fixed";
export const RULE_KINDS: { key: RuleKind; label: string; hint: string }[] = [
  { key: "pct_market", label: "% of market", hint: "A share of each copy's own grade market (a PSA 8 against PSA 8 sales; grades without enough sales fall back to raw, 9s to the PSA 9)" },
  { key: "cost_to_make", label: "≤ cost to make a 10", hint: "At or under what a 10 costs to make by grading raw copies (PSA 10, CGC 10)" },
  { key: "max_raw", label: "≤ max raw to grade", hint: "Raw at or under the most you can pay and still clear your grading return bar" },
  { key: "fixed", label: "Fixed $", hint: "A price you set" },
];
export type Channels = "any" | "auction" | "buy_now";

export interface TargetHit {
  profit?: GraderProfit; // raw to grade with ready pre-grade odds: profit at this copy's price and odds
  source: string; // fanatics, ebay
  listing_id: string;
  grade_key: string;
  kind: "buy_now" | "auction";
  price_cents: number; // ask, or current bid
  all_in_cents: number; // Fanatics auction: bid + buyer's premium
  max_cents: number; // the target's max for this copy's grade
  bids?: number; // auctions
  title: string;
  url?: string;
  ends_at?: string; // auctions
  image_url?: string; // the listing's main photo (eBay)
  image_count?: number; // photos on it; 1 on a raw listing = the back isn't shown
  seller?: string; // eBay username
  image_urls?: string[]; // every photo (eBay-hosted)
  shipping_cents?: number; // shipping included in price_cents
  review?: HitReview;
  grade_odds?: GradeOdds; // raw eBay hits sent to the grading predictor
  adj_ev?: AdjEV; // Raw to grade: grading EV with tailored odds
  ai?: AIStatus; // graded hits: the pre-grader's full AI check (raw ones: grade_odds.ai)
}

// ---- Grade odds (grading predictor) ------------------------------------------

export type GradeOddsStatus = "pending" | "measuring" | "ready" | "unmeasurable" | "failed" | "timeout" | "needs_manual_centering";
// the pre-grader's centering check: why odds are held for a person (needs_manual_centering), and its AI outline check
export interface CenteringCheck {
  status: "ok" | "needs_manual_centering"; reasons?: string[]; sides?: Record<string, string[]>;
  ai_outline?: "" | "fixing" | "ok" | "fixed" | "needs_review";
}

export interface GradeOdds {
  id: number;
  source: "ebay" | "upload";
  listing_id?: string;
  source_ref?: string;
  copy_id?: number;
  status: GradeOddsStatus;
  psa10_p?: number;
  psa10_prior?: number;
  psa_centering_cap?: string;
  front?: { lr?: number; tb?: number };
  back?: { lr?: number; tb?: number };
  summary?: string; // "PSA 10 62% (prior 39%) · centering front 53/47 · back 58/42"
  review_url?: string;
  error?: string;
  created_at: string;
  ready_at?: string;
  ev_cents?: number; // Raw to grade hits: expected value of grading with PSA
  ev_note?: string;
  feedback?: OddsVerdict; // your latest verdict on these odds
  snapshot_version?: number; // the predictor snapshot these odds came from
  bought_at?: string; // you marked this copy bought
  model_version?: string;
  explain?: Record<string, OddsExplain>; // per grader (PSA, CGC, ...): why the odds are what they are
  rank?: CopyRank[]; // where the centering sits among each grader's top grades (PSA 10 / 9, CGC 10 Pristine / 10 ...)
  rank_population?: CopyRank; // among every graded copy (any grade) of its rarity in its era
  ai?: AIStatus; // the pre-grader's full AI check
  centering_check?: CenteringCheck;
  // outlines a person confirmed: every measured side, one of two, none yet;
  // ai_adjusted: the AI adjusted a side nobody reviewed yet (never "confirmed")
  outline?: "confirmed" | "partial" | "open" | "ai_adjusted";
  // AI centering per side: where it stands and whether a person reviewed it
  ai_centering?: { front?: AISideState; back?: AISideState };
  // When the tracker last read this copy from the pre-grader, the centering
  // engine behind its outlines and when they were measured or corrected
  // (collectibles-hq#76; optional until the backend and pre-grader ship them).
  read_at?: string;
  engine_version?: string;
  measured_at?: string;
}
export type AICenteringState = "queued" | "running" | "proposed" | "applied" | "needs_me" | "borderline" | "skipped" | "failed" | "cancelled";
export interface AISideState { ai_state?: AICenteringState | string; ai_reviewed?: boolean }

// ---- Full AI check (pre-grader) -------------------------------------------------

export type AIState = "not_checked" | "waiting_pregrade" | "sending" | "queued" | "paused" | "checking" | "clean" | "issues" | "removed" | "failed" | "partial" | "skipped" | "ready" | "limited";
export interface AIStatus {
  state: AIState; copy_id?: number; feed_id?: string; kind?: "graded" | "raw"; validated: boolean; clean: boolean;
  issues?: string[]; removed?: string; ahead?: number; error?: string; review_url?: string;
  checks?: Record<string, { applies: boolean; done: boolean; at?: string; ok?: boolean; detail?: unknown; paused?: boolean }>;
  checked_at?: string; updated_at: string;
  paused?: string[]; // checks the pre-grader's AI won't run now
  limited?: string[]; // checks held back by the pre-grader's daily AI limit
}
// The pre-grader's AI pause (Settings › AI jobs): all = a full AI check runs nothing.
// budget: the pre-grader's daily Claude job cap (left = jobs left today).
export interface AIBudget { claude_jobs_today: number; daily_cap: number; left: number; limit_reached: boolean; jobs_per_copy: number }
export interface AIPause { all: boolean; paused: string[]; checked_at: string; error?: string; budget?: AIBudget | null }
export function fetchAIPause(refresh = false): Promise<AIPause> {
  return adminFetch(`/v1/admin/ai-pause${refresh ? "?refresh=1" : ""}`);
}
export function requestAICheck(body: { copy_id?: number; feed_id?: string; source?: string; listing_id?: string }): Promise<{ ai: AIStatus }> {
  return adminFetch(`/v1/admin/ai-check`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
// Full AI check on what a board shows: capped by the pre-grader's daily AI
// limit (floor(left / jobs_per_copy) a click); checked / queued copies are
// skipped unless force. Stops at the first "AI limit reached" (the rest come
// back not_sent).
export interface BulkAIResult {
  sent: number; failed: number; skipped: number; over_limit: number; limit: number; not_sent?: number; ai_limit_reached?: boolean;
  budget?: AIBudget | null; prices?: PriceRefreshQueued;
  results: { source: string; listing_id: string; state?: AIState; error?: string }[];
}
export function bulkAICheck(items: { source: string; listing_id: string }[], force = false): Promise<BulkAIResult> {
  return adminFetch(`/v1/admin/ai-check/bulk`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items, force }) });
}
// The count before a bulk AI check: nothing is sent.
export interface BulkAICount { eligible: number; would_send: number; skipped: number; jobs_per_copy: number; jobs_max: number; max_per_click: number; budget?: AIBudget | null; left_today?: number | null }
export function bulkAICount(items: { source: string; listing_id: string }[], force = false): Promise<BulkAICount> {
  return adminFetch(`/v1/admin/ai-check/bulk`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items, force, dry_run: true }) });
}
// Pre-grade, then AI check: raw copies get the programmatic pre-grade first,
// then the AI check as each result lands (if it passes the filter; 50 AI a run).
export type ChainFilter = "ten_possible" | "min_p" | "all";
export function chainAICheck(items: { source: string; listing_id: string }[], filter: ChainFilter = "ten_possible", minP?: number): Promise<{
  chain_id: number; waiting_pregrade: number; rushed: number; skipped: number; failed: number; over_limit: number; item_limit: number; ai_limit: number;
  prices?: PriceRefreshQueued;
  results: { source: string; listing_id: string; step?: "waiting_pregrade" | "rushed" | "skipped"; error?: string }[];
}> {
  return adminFetch(`/v1/admin/ai-check/chain`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items, filter, min_p: minP }) });
}
// Re-read odds + AI status from the pre-grader for these grade odds ids (up to 200).
// One id's result in a bulk refresh (collectibles-hq#76).
export interface RefreshResult { id: number; listing_id?: string; display_key?: string; outcome: "updated" | "unchanged" | "failed" | "not_sent"; error?: string }

// Re-read copies' saved pre-grades. board: the board URL the page shows; its
// rows come back complete (rows) and the saved board is patched in place.
// The fields after limit are optional until the backend change is deployed.
export function bulkRefreshOdds(ids: number[], board?: string, signal?: AbortSignal): Promise<{
  refreshed: number; failed: number; not_sent: number; ai_statuses: number; over_limit: number; limit: number;
  updated?: number; unchanged?: number; results?: RefreshResult[]; rows?: unknown[]; board?: string; remaining_ids?: number[];
}> {
  return adminFetch(`/v1/admin/grade-odds/refresh-bulk`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, board }), signal });
}

// Tab return: which of these copies have a newer pre-grade than the page holds.
export function checkNewerOdds(rows: { id: number; read_at?: string }[]): Promise<{ newer: number[]; predictor: "ok" | "unavailable" }> {
  return adminFetch(`/v1/admin/grade-odds/newer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows }) });
}

// The PSA 10 gap report: live auctions where the pre-grader's own PSA 10 odds
// and the tracker's adjusted odds differ by more than minGap.
export interface Psa10Gap {
  display_key: string; name: string; number: string; set_code: string; card_image_url?: string;
  listing_id: string; url?: string; ends_at?: string;
  pregrader_p10: number; pregrader_prior?: number; adjusted_p10: number; gem_rate?: number; gap_pts: number;
  max_bid_cents?: number; ev_cents?: number;
}
export function fetchPsa10Gaps(minGap = 0.05): Promise<{ built_at: string; min_gap: number; rows: Psa10Gap[]; note?: string }> {
  return adminFetch(`/v1/admin/grade-odds/psa10-gaps?min_gap=${minGap}`);
}
export function fetchAIStatus(copyIds: number[], feedIds: string[], refresh = false): Promise<{ statuses: Record<string, AIStatus> }> {
  const q = new URLSearchParams();
  if (copyIds.length) q.set("copy_ids", copyIds.join(","));
  if (feedIds.length) q.set("feed_ids", feedIds.join(","));
  if (refresh) q.set("refresh", "1");
  return adminFetch(`/v1/admin/ai-status?${q}`);
}

// Where a copy's centering sits among measured graded copies of one grade:
// the same card when it has enough, else its set, else all cards.
// Percentages are "better centered than this share of them"; overall weighs
// each axis by how much it moves PSA's odds of a 10.
export interface CopyRank {
  grade: string; // "PSA 10" | "PSA 9" | "CGC 10 Pristine" | "BGS 9.5" ... | "All graded"
  grader?: string; // PSA | CGC | PCG | BGS | TAG ("" for the population rank)
  class?: string; // "10" | "10 pristine" | "9.5" ... | "all"
  overall: number;
  front: number;
  back: number;
  n: number;
  of: string; // "this card" | "set sv3pt5" | "Special Illustration Rare in Scarlet & Violet" | "all cards"
}

// The pre-grader's explanation of a copy's odds.
export interface OddsExplain {
  top: string; // "PSA 10"
  summary: string; // one-line reason
  axes?: { axis: string; measured: string; effect_pp: number; typical?: string; note?: string }[]; // largest effect first
  percentile?: number; // better centered than this % of graded copies
  percentile_of?: string;
}

// Grading EV with odds tailored to the copy (measured) or the card's
// no-photo baseline.
export interface GraderEV {
  odds: Record<string, number>; // "10 pristine", "10", "9", "lower"
  population?: Record<string, number>;
  ev_cents?: number;
  pop_ev_cents?: number;
  pop_now_ev_cents?: number; // at the population odds, today's prices
  source: "population_anchored" | "listing_based" | "population";
  note?: string;
  pop_note?: string;
  sale?: SaleDrift; // slab prices taken at the sale date (nil: today's)
  now_ev_cents?: number; // at today's prices
  at_sale_ev_cents?: number; // on the projection: declines + the rises the backtest backs
  at_sale?: SaleDrift;
}

// the slab valued when it's back from the grader and sold, on the card's release curve
export interface SaleDrift { days: number; ten_drift: number; basis: string }

export interface AdjEV {
  ev_cents?: number;
  pop_ev_cents?: number; // PSA at the card's population gem rate
  pop_note?: string;
  cgc?: GraderEV;
  ev_source: "measured" | "card_baseline" | "listing_based" | "what_if" | "population" | "needs_manual_centering"; // population: no pre-grader odds, the card's own gem rates
  p10: number;
  population_p10?: number;
  centering_cap?: string;
  note: string;
  cgc_ev_cents?: number;
  cgc_note?: string;
  caveat: string;
  pending?: boolean;
  basis?: string; // where the predictor's levels for this card come from
  psa_sale?: SaleDrift; // prices at the sale date (back from PSA and sold), not today's
  now_ev_cents?: number; // PSA EV at today's prices
  pop_now_ev_cents?: number; // PSA EV at the public gem rate, today's prices
  at_sale_ev_cents?: number; // PSA EV on the projection (declines + the rises the backtest backs: IR from month 6)
  at_sale_note?: string;
  psa_at_sale?: SaleDrift;
  // the pre-grader holds this copy's odds until a person checks its centering: no EV, never a "no"
  needs_manual_centering?: boolean; centering_reasons?: string[]; review_url?: string;
}

export type OddsVerdict = "looks_right" | "false_positive" | "false_negative" | "bad_measurement" | "wrong_card" | "unusable_photos";
export type OddsIssue = "corner_whitening" | "corner_ding" | "edge_wear" | "surface_scratch" | "print_line" | "dent_or_crease"
  | "centering_mismeasured" | "outline_wrong" | "sleeve_or_glare" | "back_not_shown" | "stock_photo" | "other";

export function sendOddsFeedback(oddsId: number, body: { verdict: OddsVerdict; issues: OddsIssue[]; note?: string; odds_shown?: unknown }): Promise<{ id: number; forwarded: boolean }> {
  return adminFetch(`/v1/admin/grade-odds/${oddsId}/feedback`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export interface WhatIfOdds {
  graders: Record<string, { grader: string; p: Record<string, number>; prior?: Record<string, number>; prior_source?: string; centering_cap?: string }>;
  ev?: AdjEV;
  buy_cents: number;
  prices: Record<string, number | null>;
}

export function fetchWhatIfOdds(displayKey: string, c: { flr: number; ftb: number; blr: number; btb: number; fcorner?: number; bcorner?: number; buyCents?: number }): Promise<WhatIfOdds> {
  const q = new URLSearchParams({ front_lr: String(c.flr), front_tb: String(c.ftb), back_lr: String(c.blr), back_tb: String(c.btb) });
  if (c.fcorner != null) q.set("front_corner_offround", String(c.fcorner));
  if (c.bcorner != null) q.set("back_corner_offround", String(c.bcorner));
  if (c.buyCents) q.set("buy_cents", String(c.buyCents));
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/grade-odds/whatif?${q}`);
}

export function fetchGradeOdds(displayKey: string): Promise<{ odds: GradeOdds[]; enabled: boolean; notes: string[] }> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/grade-odds`);
}

export async function uploadGradeOdds(displayKey: string, front: File, back: File, note?: string): Promise<GradeOdds> {
  const fd = new FormData();
  fd.append("front", front);
  fd.append("back", back);
  if (note) fd.append("note", note);
  return adminFetch(`/v1/admin/cards/${encodeURIComponent(displayKey)}/grade-odds`, { method: "POST", body: fd });
}

// One listing you're considering (Hunt list): its first two photos go to the
// grading predictor; returns the odds row (status measuring until ready).
export function checkListingGradeOdds(listingId: string, source: string = "ebay"): Promise<GradeOdds> {
  return adminFetch("/v1/admin/grade-odds/listing", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, listing_id: listingId }),
  });
}

// Your pass or note on a hit (one listing).
export interface HitReview {
  status: "pass" | "note" | "interested" | "shortlist"; // interested: a bid (max_bid_cents); shortlist: marked Interested on a board, not a bid
  max_bid_cents?: number; // interested: the most you'd pay, all-in
  reason?: HitReason;
  note?: string;
  price_cents?: number; // the price when reviewed
  reviewed_at: string;
  result?: BidResult; // what came of the bid
  result_cents?: number; // won: paid all-in; lost: what it went for
  in_hand?: "gradable" | "not_gradable";
}

export type BidResult = "won" | "lost" | "no_bid";

// Pass on a hit (hidden from then on) or keep a note on it.
// Why a hit was set aside: a false positive (a case, the wrong card), damaged
// (not gradable), the wrong variant, not interested, other. no_back_photo is
// set by an automatic photo check.
export type HitReason = "false_positive" | "damaged" | "wrong_variant" | "not_interested" | "other" | "no_back_photo";
export const HIT_REASONS: { key: Exclude<HitReason, "no_back_photo">; label: string; hint: string }[] = [
  { key: "false_positive", label: "Not this card", hint: "An accessory (acrylic case, sleeve), a lot, or a different card" },
  { key: "damaged", label: "Damaged", hint: "Dent, crease, scratch: not gradable" },
  { key: "wrong_variant", label: "Wrong variant", hint: "Listed as this card but it's a lesser version (not the SIR, a reverse holo, ...)" },
  { key: "not_interested", label: "Not interested", hint: "Fine, just not buying it" },
  { key: "other", label: "Other", hint: "Say why in the note" },
];

export async function reviewHit(h: { source: string; listing_id: string; display_key: string; status: "pass" | "note" | "interested" | "shortlist"; reason?: HitReason; note?: string; price_cents?: number; max_bid_cents?: number; shown?: unknown }): Promise<{ saved: boolean }> {
  const r = await adminFetch<{ saved: boolean }>(`/v1/admin/watch-hits/review`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(h) });
  const review: Record<string, unknown> = { status: h.status, reviewed_at: new Date().toISOString() };
  if (h.reason) review.reason = h.reason;
  if (h.note) review.note = h.note;
  if (h.max_bid_cents != null) review.max_bid_cents = h.max_bid_cents;
  recordEdit({ kind: "review", source: h.source, listing_id: h.listing_id, review });
  return r;
}

// Undo a pass, or drop the note.
export async function clearHitReview(source: string, listingId: string): Promise<{ deleted: number }> {
  const r = await adminFetch<{ deleted: number }>(`/v1/admin/watch-hits/review`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, listing_id: listingId }) });
  recordEdit({ kind: "review", source, listing_id: listingId, review: null });
  return r;
}

export interface WatchTarget {
  id?: string;
  target: BuyTarget;
  rule_kind?: RuleKind | null;
  rule_value?: number | null; // pct_market: share (0.8); fixed: cents
  buy_all: boolean;
  channels: Channels;
  preset?: string | null;
  note?: string | null;
  reference_cents?: number;
  max_cents?: number;
  rule_text?: string;
  hits?: TargetHit[];
  passed_hits?: number; // hits you passed on (listed only with show_passed)
  min_growth?: number | null; // raw_invest: only while raw is projected to grow this much over 12 months (0.15)
  gate?: string; // raw_invest: why it shows no hits right now (still falling, growth under the minimum)
}

export interface WatchPreset {
  key: string;
  label: string;
  description: string;
  targets: { target: BuyTarget; rule_kind: RuleKind; rule_value?: number; buy_all: boolean; channels: Channels; min_growth?: number }[];
}

export function fetchWatchPresets(): Promise<{ presets: WatchPreset[] }> {
  return adminFetch(`/v1/admin/watch-presets`);
}

export async function putTargets(displayKey: string, targets: WatchTarget[]): Promise<unknown> {
  const body = targets.map(({ target, rule_kind, rule_value, buy_all, channels, preset, note, min_growth }) => ({ target, rule_kind: rule_kind || null, rule_value: rule_value ?? null, buy_all, channels, preset: preset ?? null, note: note ?? null, min_growth: min_growth ?? null }));
  const r = await adminFetch(`/v1/admin/watchlist/${encodeURIComponent(displayKey)}/targets`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ targets: body }),
  });
  recordEdit({ kind: "targets", key: displayKey, targets });
  return r;
}

export function applyPreset(displayKeys: string[], preset: string): Promise<{ cards: number; newly_watched: number }> {
  return adminFetch(`/v1/admin/watchlist/apply-preset`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ display_keys: displayKeys, preset }),
  });
}

export function watchSetTier(setCode: string, tier: string, intent: WatchIntent, note?: string, target?: BuyTarget): Promise<{ watched: number }> {
  return adminFetch(`/v1/admin/watchlist/bulk`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ set_code: setCode, tier, intent, note, target }),
  });
}

export function setTargets(displayKey: string, intent: WatchIntent, targets: BuyTarget[]): Promise<unknown> {
  return adminFetch(`/v1/admin/watchlist/${encodeURIComponent(displayKey)}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ intent, targets }),
  });
}

export function setPrintStatus(code: string, inPrint: boolean | null): Promise<unknown> {
  return adminFetch(`/v1/admin/sets/${encodeURIComponent(code)}/print`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ in_print: inPrint }),
  });
}

// ---- Card scores and live listings ----------------------------------------------

export type ScoreKind = "keep_raw" | "grade_psa" | "grade_cgc" | "psa9_to_cgc" | "cgc10_to_psa" | "buy_psa10" | "buy_cgc10" | "buy_pristine";
export const SCORE_KINDS: { key: ScoreKind; label: string; hint: string }[] = [
  { key: "keep_raw", label: "Keep raw", hint: "Buy raw to hold: how low today's raw price sits in the card's own history, and where the set is on its release curve" },
  { key: "grade_psa", label: "Grade PSA", hint: "Buy raw to grade with PSA: expected return after fees at the public gem rate" },
  { key: "grade_cgc", label: "Grade CGC", hint: "Buy raw to grade with CGC: expected return after fees, Pristine counted" },
  { key: "psa9_to_cgc", label: "PSA 9 → CGC", hint: "Buy a PSA 9, crack it, send it to CGC (crossover rate from Settings)" },
  { key: "cgc10_to_psa", label: "CGC 10 → PSA", hint: "Buy a CGC 10, crack it, send it to PSA (crossover rate from Settings)" },
  { key: "buy_psa10", label: "Buy PSA 10", hint: "Buy the PSA 10 to hold: price vs its own history, its release curve, vs what a 10 costs to make by grading, liquidity" },
  { key: "buy_cgc10", label: "Buy CGC 10", hint: "Buy the CGC 10 to hold: price vs its own history, its release curve, vs what a 10 costs to make, liquidity" },
  { key: "buy_pristine", label: "Buy Pristine", hint: "Buy the CGC Pristine 10 to hold: price vs its own history, its release curve, liquidity" },
];

export interface CardScore {
  score: number;
  roi?: number;
  ev_cents?: number;
  cost_cents?: number;
  parts: { label: string; points: number; why: string }[];
  note?: string;
}

export interface ScoredCard {
  display_key: string;
  name: string;
  set_code: string;
  image_url?: string;
  in_print: boolean;
  months_since_release?: number;
  scores: Partial<Record<ScoreKind, CardScore>>;
}

export function fetchScores(o?: { set?: string; kind?: ScoreKind; min?: number }): Promise<{ count: number; cards: ScoredCard[] }> {
  const q = new URLSearchParams();
  if (o?.set) q.set("set", o.set);
  if (o?.kind) q.set("kind", o.kind);
  if (o?.min) q.set("min", String(o.min));
  return get(`/v1/analysis/scores?${q}`);
}

export interface CardListing {
  source: string;
  grade_key: string;
  kind: "buy_now" | "auction";
  price_cents: number;
  bids?: number;
  title: string;
  url?: string;
  ends_at?: string;
  last_seen_at: string;
  listing_id: string;
  feed_id?: string; // graded eBay / Fanatics: the id the pre-grader knows the slab by
  ai?: AIStatus;
}

// Live Buy Nows and auctions (Fanatics, eBay) with links, every grade.
export function fetchLiveListings(displayKey: string): Promise<{ count: number; listings: CardListing[] }> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/live-listings`);
}

// ---- Marketplace links and buying prep -------------------------------------------

export interface MarketLinks {
  title: string;
  fanatics_buy_now: string;
  fanatics_auctions: string;
  fanatics_sold: string;
  ebay_listings: string;
  ebay_sold: string;
  pricecharting?: string; // the card's PriceCharting page (chart + eBay solds), when known
  weekly_auction_id?: string; // set when fanatics_auctions opens this week's auction
}

export interface MakeTen {
  submission_cents: number;
  p10: number; // 10 or better (Pristine included)
  p_gem: number; // the plain 10: CGC Gem Mint 10, PSA 10
  p_pristine: number; // CGC: Pristine 10 (0 for PSA)
  p_miss: number; // the rest, counted as 9s
  miss_grade: string;
  miss_value_cents: number;
  miss_value_source: string;
  loss_per_miss_cents: number;
  sell_fee_pct: number;
  cost_per_10_cents: number;
  breakeven_10_cents: number; // the plain 10's (CGC: Gem Mint 10, counting the Pristines at their price)
  current_10_cents: number;
  margin_pct?: number;
  pristine_value_cents?: number; // CGC: a Pristine's price in the math
  pristine_value_source?: string;
  breakeven_pristine_cents?: number; // CGC: what a Pristine must sell for
  outcomes: MakeOutcome[];
  reason: string;
  raw_cents: number;
  grading_fee_cents: number;
  shipping_cents: number;
  route: string;
  gem_source: string;
  gem_scope: string;
  scenarios: { label: "release" | "now" | "projected_low"; raw_cents: number; submission_cents: number; breakeven_10_cents: number; note?: string }[];
}

// One way a submission comes back: its odds, price and what it brings back
// per card sent (after the selling fee).
export interface MakeOutcome {
  grade: string; // cgc-10-pristine, cgc-10, cgc-9 (the rest), psa-10, psa-9
  label: string;
  share: number;
  value_cents: number;
  source: string;
  net_cents: number;
}

export function fetchCardLinks(displayKey: string, grade: string): Promise<MarketLinks> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/links?grade=${encodeURIComponent(grade)}`);
}

export type BidStatus = "planned" | "bid" | "won" | "lost" | "skipped";

export interface GraderPrep {
  grader: "psa" | "cgc";
  tier?: string;
  roi?: number;
  ev_cents?: number;
  cost_cents?: number;
  breakeven_10_cents?: number;
  breakeven_raw_cents?: number;
  max_raw_cents?: number;
  p10?: number;
}

export interface SinglePrep {
  name: string;
  set_code: string;
  image_url?: string;
  grade: string;
  markets: Record<string, number>;
  sources: Record<string, string>;
  floor_cents?: number;
  floor_month?: number;
  floor_note: string;
  grading: GraderPrep[];
  buy_low_cents?: number;
  buy_high_cents?: number;
  buy_note: string;
  in_print: boolean;
  scores?: Partial<Record<ScoreKind, CardScore>>;
  links?: MarketLinks;
}

export type PlanKind = "auction" | "min_bid" | "lowball" | "single";

// This card's own auction closes vs what it sells for on eBay / Fanatics
// Buy Now (the lower of the two, 3+ sales): pct = 1 - auction / ref.
export interface AuctionDiscount {
  pct: number;
  auction_cents: number;
  auction_weeks: number;
  ref_cents: number;
  ref_channel: "ebay" | "fanatics_buy_now";
  ebay_cents?: number;
  ebay_sales: number;
  fanatics_buy_now_cents?: number;
  fanatics_buy_now_sales: number;
}

// Min-bid / lowball: a low-grade slab priced against the raw card.
export interface LowPrep {
  raw_cents?: number;
  raw_source?: string;
  max_pct_of_raw?: number;
  copies: { price_cents: number; title: string; url?: string; kind: string; ends_at?: string }[];
  links?: MarketLinks;
}

export interface AutoPrepRules {
  pressure_min: number;
  edge_min: number;
  auction_discount_min: number;
  require_window: boolean;
  nm_min_grade: number;
  low_raw_min_cents: number;
  low_raw_max_cents: number;
  low_pct: number;
  early_max_cents: number; // max bid at or under this: bid early
  early_gap_cents: number; // or the current bid within this of the max
}

export interface AutoPrepResult {
  auction_date: string;
  dry_run: boolean;
  rules: AutoPrepRules;
  picks: { display_key: string; name: string; grade: string; kind: PlanKind; reasons: string[]; notes?: string[]; suggested_max_cents?: number }[];
  skipped: { display_key: string; name: string; grade: string; kind: PlanKind; reasons?: string[]; why: string }[];
  counts: Record<string, Record<string, number>>;
}

export function runAutoPrep(dryRun: boolean): Promise<AutoPrepResult> {
  return adminFetch(`/v1/admin/bid-plans/auto-prep`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dry_run: dryRun }) });
}

export interface BidPlan {
  id: string;
  kind: PlanKind;
  floor_bid_cents?: number;
  single?: SinglePrep;
  display_key: string;
  grade: string;
  auction_date: string;
  max_bid_cents?: number;
  max_all_in_cents?: number;
  status: BidStatus;
  won_cents?: number;
  note?: string;
  added_by?: string;
  updated_at: string;
  last_week?: { week: string; closed: number; avg_all_in_cents: number; avg_hammer_cents: number };
  deal?: AuctionDeal;
  origin?: "manual" | "auto";
  auto_reasons?: string[];
  auto_notes?: string[];
  suggested_max_cents?: number;
  low?: LowPrep;
}

export function fetchBidPlans(date?: string, kind: PlanKind = "auction"): Promise<{
  kind: PlanKind;
  auction_date: string;
  next_auction_date: string;
  plans: BidPlan[];
  totals: { max_bids_cents: number; max_all_in_cents: number };
  buyers_premium_pct: number;
}> {
  const q = new URLSearchParams({ kind });
  if (date) q.set("date", date);
  return adminFetch(`/v1/admin/bid-plans?${q}`);
}

export function saveBidPlan(p: {
  display_key: string; grade: string; auction_date?: string; max_bid_cents?: number; floor_bid_cents?: number; status?: BidStatus;
  won_cents?: number; note?: string; kind?: PlanKind;
}): Promise<{ id: string; auction_date: string; max_bid_cents?: number }> {
  return adminFetch(`/v1/admin/bid-plans`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
}

export async function deleteBidPlan(id: string): Promise<void> {
  const res = await fetch(`${BASE}/v1/admin/bid-plans/${encodeURIComponent(id)}`, { method: "DELETE", headers: await authHeaders() });
  if (!res.ok && res.status !== 204) throw new Error(`${res.status}`);
}

// ---- Ending soon (snipe board) and watchlist suggestions ------------------------

export interface EndingAuction {
  display_key: string;
  name: string;
  set_code: string;
  image_url?: string;
  grade: string;
  title: string;
  url?: string;
  ends_at: string;
  bid_cents: number; // current bid (hammer)
  bids: number;
  all_in_cents: number; // bid + buyer's premium
  bid_seen_at: string; // when the bid was read
  marketplace: string;
  value_cents?: number;
  value_source?: "estimate" | "market";
  confidence?: string;
  low_cents?: number;
  high_cents?: number;
  discount?: number; // 1 - all-in / value
  max_bid_at_value_cents?: number;
  max_bid_at_margin_cents?: number;
  watched: boolean;
  in_prep?: "auction" | "min_bid";
  // Snipe signals (see the backend's snipeSignals).
  mint_cents?: number; // cost to make this slab by grading raw copies
  mint_gap?: number; // all-in / mint - 1: below 0 = cheaper than making one
  flip_sold_cents?: number; // Fanatics Buy Now sold median
  flip_ask_cents?: number; // cheapest live Fanatics Buy Now
  flip_list_cents?: number; // where to list it
  flip_net_cents?: number; // after the selling fee
  flip_margin?: number; // net / all-in - 1
  max_bid_for_mint_cents?: number;
  max_bid_for_flip_cents?: number;
  signals: SnipeSignal[];
  strength: number;
}

export type SnipeSignal = "under_mint" | "deep_discount" | "flip";

// Weekly sales alert: warn when a source's last full week is more than drop_pct
// below the median of the baseline_weeks before it (if that median is at least min_weekly_sales).
export interface SalesDropRules { drop_pct: number; baseline_weeks: number; min_weekly_sales: number }

// No-data days: the daily check marks a source day as an outage (more than
// failed_run_share of its runs failed) or a false zero (at least zero_share of
// at least min_cards checked cards read 0 although they had copies within
// lookback_days). It runs after scan_hour_utc for the day before.
export interface NoDataRules {
  failed_run_share: number; // 0-1, exclusive
  zero_share: number; // above 0, up to 1
  min_cards: number; // 1-100000
  lookback_days: number; // 1-60
  scan_hour_utc: number; // 0-23
}

export interface SnipeRules { mint_gap: number; discount: number; flip_margin: number }

export interface PulseStatus {
  at?: string;
  kind?: "sweep" | "manual"; // sweep: the automatic one 2 h before the close
  cards: number;
  lots: number;
  requests: number;
  took_ms: number;
  error?: string;
  running: boolean;
  next_close?: string; // the next weekly close
  sweep_at?: string; // when the automatic sweep runs
  swept: boolean; // it has run for this close
  active: boolean; // between the sweep and 10 min past the close
}

export function fetchEndingSoon(hours: number, signalsOnly = false): Promise<{
  hours: number; count: number; auctions: EndingAuction[]; pulse?: PulseStatus;
  settings: { buyers_premium_pct: number; target_margin: number; sell_fee_pct: number; snipe: SnipeRules };
}> {
  return get(`/v1/deals/ending-soon?hours=${hours}${signalsOnly ? "&signals=1" : ""}`);
}

export function runSnipePulse(sweep = false): Promise<PulseStatus> {
  return adminFetch(`/v1/admin/snipe/pulse${sweep ? "?sweep=1" : ""}`, { method: "POST" });
}

// Suggestion types (collectibles-hq#54): add a card, move its tier, remove it.
export type SuggestionType = "add" | "move" | "remove";
export type SuggestionConfidence = "high" | "medium" | "low";

export interface WatchSuggestion {
  id: number;
  display_key: string;
  name: string;
  set_code: string;
  image_url?: string;
  rule: "raw_window" | "under_make" | "auction_discount" | "tier_add" | "tier_move" | "tier_remove";
  grade: string;
  summary: string;
  score: number;
  preset?: string;
  targets: { target: string; rule_kind: string; rule_value?: number; buy_all: boolean; channels: string }[];
  created_at: string;
  // Optional until the backend with tier suggestions is deployed.
  type?: SuggestionType;
  reason?: string;
  confidence?: SuggestionConfidence;
  confidence_note?: string;
  current_tier?: string;
  suggested_tier?: string;
  profit_cents?: number; // after FanCash and combined shipping
  runs?: number; // weekly runs in a row the condition held
}

export function fetchWatchSuggestions(
  types: SuggestionType[] = ["add", "move", "remove"],
): Promise<{ count: number; counts?: Partial<Record<SuggestionType, number>>; suggestions: WatchSuggestion[] }> {
  return adminFetch(`/v1/admin/watch-suggestions?types=${types.join(",")}`);
}

export function decideWatchSuggestion(id: number, action: "accept" | "dismiss"): Promise<unknown> {
  return adminFetch(`/v1/admin/watch-suggestions/${id}/${action}`, { method: "POST" });
}

export interface SuggestTypeCounts {
  proposed: number;
  added: number;
  updated: number;
}

export interface SuggestRunReport {
  proposed: number;
  added: number;
  updated: number;
  skipped_recently_dismissed: number;
  expired: number;
  withdrawn?: number;
  by_type?: Partial<Record<SuggestionType, SuggestTypeCounts>>;
  tier_run_recorded?: boolean;
  tier_runs?: number;
}

export function runWatchSuggestions(): Promise<SuggestRunReport> {
  return adminFetch(`/v1/admin/watch-suggestions/run`, { method: "POST" });
}

export interface ApproveResult {
  applied: number;
  skipped: number;
  results: { id: number; status: "applied" | "skipped" | string; reason?: string; type?: SuggestionType; display_key?: string }[];
}

// Approve suggestions in one go: all or nothing; ones that no longer hold are skipped.
export function approveWatchSuggestions(ids: number[]): Promise<ApproveResult> {
  return adminFetch(`/v1/admin/watch-suggestions/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
}

// How fast a Fanatics Buy Now of a card + grade sells.
export interface SellSpeed {
  bin_sold_per_week: number; // Fanatics Buy Now sales a week, 90 days
  days_per_sale?: number; // 7 / that: the wait listed at the lowest ask
  bin_listed: number; // live Fanatics Buy Nows
  observed_days_listed?: number; // median days listed, sold Buy Nows we watched (a floor)
  observed_n: number;
}

// Collector Crypt: costs of buying there, redeeming to your door and
// reselling on eBay, and when a listing is worth a Discord alert.
export interface CCRules {
  buyer_fee_pct: number;
  redeem_pct: number;
  redeem_flat_cents: number;
  resale_fee_pct: number;
  resale_ship_cents: number;
  alert_min_margin: number;
  alert_min_profit_cents: number;
  alert_min_sales: number;
  alert_min_under_bin: number; // all-in cost at least this far under the cheapest Buy Now elsewhere
}

export interface CCDeal {
  nft_address: string;
  url: string; // the listing on Collector Crypt
  display_key: string;
  name: string;
  set_code: string;
  grade: string;
  title: string;
  cert_number?: string;
  image_url?: string;
  ask_cents: number;
  insured_cents?: number; // Collector Crypt's own value
  value_cents?: number; // ours
  value_source?: string;
  value_sales?: number;
  cost_cents?: number; // ask + buyer fee + redemption
  resale_net_cents?: number; // value after eBay fees and shipping
  profit_cents?: number;
  margin?: number;
  discount?: number;
  fanatics_bin_low_cents?: number; // cheapest live Fanatics Buy Now
  ebay_bin_low_cents?: number; // cheapest plausible live eBay Buy Now
  under_bin?: number; // 1 - all-in cost / the cheaper of the two
  listed_at: string;
  first_seen_at: string;
  alerted_at?: string;
}

export interface CCStatus {
  last_poll?: string;
  last_poll_listings: number;
  last_sweep?: string;
  last_sweep_listings: number;
  alerts_configured: boolean;
  last_error?: string;
  catalog_cards: number;
}

export function fetchCCDeals(o: { minMargin?: number; days?: number; limit?: number }): Promise<{ count: number; deals: CCDeal[]; status: CCStatus; settings: CCRules }> {
  const q = new URLSearchParams();
  if (o.minMargin != null) q.set("min_margin", String(o.minMargin));
  if (o.days) q.set("days", String(o.days));
  q.set("limit", String(o.limit ?? 300));
  return get(`/v1/deals/collectorcrypt?${q}`);
}

// Rankings: Pokémon, artist and trainer tiers (GET /v1/rankings; edits via
// PUT / DELETE /v1/admin/rankings).
export interface RankList {
  s?: string[] | null; // above top: the handful everyone chases (unordered)
  top: string[] | null;
  tiers: { a: string[] | null; b: string[] | null; c: string[] | null };
}
export interface TrainerTierLists {
  s: string[] | null;
  a: string[] | null;
  b: string[] | null;
}
export interface RankingLists {
  pokemon: RankList;
  artists: RankList;
  trainers: { waifu: TrainerTierLists; aura: TrainerTierLists };
}
export interface RankingsResponse {
  lists: RankingLists;
  defaults: RankingLists;
  edited: boolean;
  updated_at?: string;
  updated_by?: string;
  species: { slug: string; name: string; dex: number }[];
  // Tracked cards per entry: pokemon by slug, artists and trainers by lower-case name.
  cards: { pokemon: Record<string, number>; artists: Record<string, number>; trainers: Record<string, number> };
  unlisted: { artists: { name: string; cards: number }[]; trainers: { name: string; cards: number }[] };
}

export function fetchRankings(): Promise<RankingsResponse> {
  return get("/v1/rankings");
}

export function saveRankings(l: RankingLists): Promise<RankingsResponse> {
  return adminFetch("/v1/admin/rankings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(l) });
}

export function resetRankings(): Promise<RankingsResponse> {
  return adminFetch("/v1/admin/rankings", { method: "DELETE" });
}

// Trainer factor buckets (trainer:<key>), best first.
export const TRAINER_BUCKETS: { key: string; label: string }[] = [
  { key: "waifu_s", label: "Waifu S" }, { key: "waifu_a", label: "Waifu A" }, { key: "waifu_b", label: "Waifu B" },
  { key: "aura_s", label: "Aura S" }, { key: "aura_a", label: "Aura A" }, { key: "aura_b", label: "Aura B" },
  { key: "other", label: "Other trainers" },
];

// Promo and exotic classes: each gets its own release curve (GET
// /v1/card-classes; tag / add via /v1/admin/card-classes).
export interface CardClassInfo {
  key: string;
  group: "promo" | "exotic";
  label: string;
  hint: string;
}
export interface ClassedCard {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  set_name: string;
  lang: string;
  image_url?: string;
  class: string;
  subtype?: string;
  note?: string;
  source_url?: string;
  release_date?: string; // the card's own
  set_release_date?: string;
  price_link: boolean; // has a PriceCharting page: price history fills in weekly
  raw_cents?: number;
  manual: boolean;
}
export interface ClassEdit {
  display_key: string;
  class: string;
  subtype?: string;
  note?: string;
  source_url?: string;
  release_date?: string; // YYYY-MM-DD; "" clears the card's own date
  price_link?: string; // a pricecharting.com/game/... card page
}
export interface CardSearchHit {
  display_key: string;
  set_code: string;
  set_name: string;
  name: string;
  number: string;
  finish?: string;
  rarity?: string;
  tracked: boolean;
}

export function fetchCardClasses(): Promise<{ classes: CardClassInfo[]; cards: ClassedCard[] }> {
  return get("/v1/card-classes");
}
export function saveCardClasses(cards: ClassEdit[]): Promise<{ classes: CardClassInfo[]; cards: ClassedCard[] }> {
  return adminFetch("/v1/admin/card-classes", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cards }) });
}
export function removeCardClass(displayKey: string): Promise<{ deleted: number }> {
  return adminFetch(`/v1/admin/card-classes/${encodeURIComponent(displayKey)}`, { method: "DELETE" });
}
export function addCustomCard(c: Omit<ClassEdit, "display_key"> & { name: string; lang: string; number?: string; image_url?: string }): Promise<{ display_key: string }> {
  return adminFetch("/v1/admin/card-classes/custom", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) });
}
export function searchCards(q: string, set = "", limit = 50): Promise<{ cards: CardSearchHit[] }> {
  return get(`/v1/tracked/search?q=${encodeURIComponent(q)}${set ? `&set=${encodeURIComponent(set)}` : ""}&limit=${limit}`);
}

// Labels for the class curves on the Timing page.
export const CLASS_LABELS: Record<string, string> = {
  promo_fa_guaranteed: "Promo · FA product", promo_guaranteed: "Promo · product", promo_event_fa: "Promo · FA event", promo_event: "Promo · event",
  exotic_event: "Exotic · event", exotic_promo: "Exotic · promo", exotic_chase: "Exotic · chase",
};

// Beating the S&P by set and tier (GET /v1/analysis/beat-sp).
export interface BeatCard {
  display_key: string;
  name: string;
  number: string;
  image_url?: string;
  price_cents: number;
  exp_cents_24m: number;
  exp_yearly_net: number; // the curve's, after the selling fee, held two years
  trailing_12m?: number; // its own last year
  score: number; // the lower of the two
  now_vs_peak: number;
  now_vs_release?: number;
  confidence: string;
  why?: { label: string; detail: string; effect: "for" | "against" | "neutral" }[];
  verdict?: string;
  stretched?: boolean; // 2.5x+ its release price and near its high
  pumped?: boolean; // at 85%+ of its high and up 30%+ on the year: projected from what pumped cards did next
  supported?: boolean; // stretched, but its groups' record backs it
}
export interface BeatGroup {
  tier: "S" | "A";
  set_code: string;
  set_name: string;
  lang: string;
  category: string;
  months_since_release: number;
  in_print: boolean;
  past_window: boolean;
  exp_yearly_net: number;
  trailing_12m?: number;
  score: number;
  basis: "both" | "curve";
  pumped: boolean;
  now_vs_peak: number;
  why: string;
  cards: BeatCard[];
}
export interface BeatSP {
  built_at: string;
  grade: string;
  benchmark: number;
  sell_fee_pct: number;
  s_threshold: number;
  groups: BeatGroup[];
  scored_cards: number;
  pump_history?: {
    lang: string;
    years: { year: number; pumped_next_12m: number; rest_next_12m: number; cases: number; rest_cases: number }[];
    equal_weight_next_12m: number;
    cases: number;
  }[];
}
export function fetchBeatSP(grade: "raw" | "psa-10", lang?: string): Promise<BeatSP> {
  return get(`/v1/analysis/beat-sp?grade=${grade}${lang && lang !== "all" ? `&lang=${lang}` : ""}`);
}

// The cards behind a curve group (GET /v1/analysis/group-cards).
export interface GroupCard {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  set_name: string;
  lang: string;
  image_url?: string;
  months_since_release: number;
  price_cents?: number;
  now_vs_release?: number;
  now_vs_peak?: number;
  trailing_12m?: number;
  packs_per_copy?: number; // packs to pull this exact card
  packs_estimated?: boolean; // from the era's per-tier rate, not a measured one
  pull_level?: "easy" | "medium" | "hard";
  gem_rate?: number; // PSA 10s ÷ graded (50+ graded)
}

// One group's release curve and its parent group's (what it splits).
export interface GroupCurve {
  category: string;
  grade: string;
  lang: string;
  parent: string;
  curve?: ReleaseCurve;
  parent_curve?: ReleaseCurve;
}
export function fetchGroupCurve(category: string, grade: string, lang: string): Promise<GroupCurve> {
  return get(`/v1/analysis/group-curve?category=${encodeURIComponent(category)}&grade=${encodeURIComponent(grade)}&lang=${lang}`);
}
export function fetchGroupCards(category: string, grade: string, lang: string): Promise<{ cards: GroupCard[] }> {
  return get(`/v1/analysis/group-cards?category=${encodeURIComponent(category)}&grade=${encodeURIComponent(grade === "raw" || grade === "psa-10" ? grade : "raw")}&lang=${lang}`);
}

// The review log: every listing set aside, noted or marked interested
// (GET /v1/admin/watch-hits/reviews).
export interface ReviewLogRow {
  source: string;
  listing_id: string;
  status: "pass" | "note" | "interested" | "shortlist";
  reason?: HitReason;
  note?: string;
  max_bid_cents?: number;
  price_cents?: number; // when reviewed
  reviewed_at: string;
  reviewed_by?: string;
  display_key?: string;
  card_name?: string;
  card_number?: string;
  set_name?: string;
  title?: string;
  url?: string;
  image_url?: string;
  grade_key?: string;
  kind?: "buy_now" | "auction";
  now_cents?: number;
  ends_at?: string;
  live: boolean;
}
export function fetchHitReviews(days = 30, status = ""): Promise<{ reviews: ReviewLogRow[]; days: number; pruned: number }> {
  return adminFetch(`/v1/admin/watch-hits/reviews?days=${days}${status ? `&status=${status}` : ""}`);
}

// The tracked cards behind one Rankings entry.
export interface RankingCard {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  set_name: string;
  image_url?: string;
  rarity?: string;
  artist?: string;
  raw_cents?: number;
}
export function fetchRankingCards(kind: "pokemon" | "artist" | "trainer", name: string): Promise<{ cards: RankingCard[] }> {
  return get(`/v1/rankings/cards?kind=${kind}&name=${encodeURIComponent(name)}`);
}

// ---- sealed price links (Sealed TODO; admin) ---------------------------------

export type SealedLinkStatus = "pending" | "linked" | "unmatched" | "none";

export interface SealedLink {
  tcgplayer_product_id: number;
  status: SealedLinkStatus;
  name: string;
  set_name: string;
  game: string;
  product_type: string;
  pricecharting_url?: string;
  candidates: { url: string; title?: string; tcgplayer_id?: string }[];
  note?: string;
  checked_at?: string;
  backfilled_at?: string;
  months: number;
}

export function fetchSealedLinks(status = ""): Promise<{ links: SealedLink[] }> {
  return adminFetch(`/v1/admin/sealed-links${status ? `?status=${encodeURIComponent(status)}` : ""}`);
}

export function saveSealedLink(id: number, body: { pricecharting_url: string } | { status: "none" | "pending" }): Promise<{ saved: boolean }> {
  return adminFetch(`/v1/admin/sealed-links/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

// ---- system status (Developer tab; admin) ------------------------------------

export type CheckStatus = "ok" | "warn" | "down" | "unknown";

export interface SystemCheck {
  id: string;
  group: "edge" | "lxc109" | "lxc106" | "agents" | "jobs" | "data";
  name: string;
  where?: string;
  status: CheckStatus;
  detail?: string;
  last_at?: string;
  block?: SourceBlock; // a backed-off price source (block-<source> checks); newer backends only
}

export interface SystemStatus {
  checked_at: string;
  slot_minutes: number;
  checks: SystemCheck[];
  history: Record<string, ("" | CheckStatus)[]>; // per check, the last 24 h in slots (oldest first)
  source_blocks?: SourceBlock[]; // newer backends only
}

export function fetchSystemStatus(): Promise<SystemStatus> {
  return adminFetch("/v1/admin/system-status");
}

// ---- blocked price sources (GET /v1/source-blocks; public) -------------------
// The tracker backs off from a price source that blocks it or is down and
// tries again later (15 min, doubling to 6 h). All fields optional: an older
// backend has no such route, and then nothing is shown.

export type BlockSource = "pricecharting" | "fanatics_sales";

export interface SourceBlock {
  source: string;
  blocked: boolean;
  since?: string;
  retry_at?: string;
  failures?: number;
  last_failure_at?: string;
  last_reason?: string;
  last_good_at?: string;
  message?: string; // the backend's sentence, in UTC
}

// parseSourceBlocks: the sources from a /v1/source-blocks body; [] for
// anything missing or garbled.
export function parseSourceBlocks(j: unknown): SourceBlock[] {
  if (!j || typeof j !== "object") return [];
  const list = (j as { sources?: unknown }).sources;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (b): b is SourceBlock =>
      !!b && typeof b === "object" && typeof (b as SourceBlock).source === "string" && typeof (b as SourceBlock).blocked === "boolean",
  );
}

// fetchSourceBlocks never fails: an old backend (404), a network error or a
// bad body all give [].
export async function fetchSourceBlocks(): Promise<SourceBlock[]> {
  try {
    const res = await fetch(`${BASE}/v1/source-blocks`);
    if (!res.ok) return [];
    return parseSourceBlocks(await res.json());
  } catch {
    return [];
  }
}

// A set's core numbers per rarity tier (GET /v1/analysis/set-tiers).
export interface SetTier {
  tier: string;
  cards: number;
  packs_per_copy?: number; // packs to pull one specific card of the tier (median card)
  packs_estimated?: boolean;
  packs_per_tier?: number; // packs to pull any card of the tier
  psa_gem_rate?: number;
  psa_graded: number;
  psa_cards: number;
  cgc_gem_rate?: number; // any CGC 10, Pristine included
  cgc_pristine_rate?: number;
  cgc_graded: number;
  cgc_cards: number;
}
export function fetchSetTiers(set: string): Promise<{ set: string; tiers: SetTier[] }> {
  return get(`/v1/analysis/set-tiers?set=${encodeURIComponent(set)}`);
}

// Every card behind a group's curve with its own monthly prices
// (GET /v1/analysis/group-series): [month since release, cents].
export interface GroupSeriesCard {
  display_key: string;
  name: string;
  set_code: string;
  points: [number, number][];
}
export function fetchGroupSeries(category: string, grade: string, lang: string): Promise<{ cards: GroupSeriesCard[]; total: number }> {
  return get(`/v1/analysis/group-series?category=${encodeURIComponent(category)}&grade=${encodeURIComponent(grade)}&lang=${lang}`);
}

// An agent's written analysis of a Timing tab (GET /v1/analysis/timing-notes).
export type AnalysisTopic = "pull" | "gem" | "art" | "sp";
export interface AnalysisFinding {
  question: string;
  verdict: "yes" | "no" | "mixed" | "not_enough_data";
  answer: string;
  evidence: string[];
  caveats: string[];
}
export interface TimingNotes {
  topic: AnalysisTopic;
  questions: string[];
  latest?: { id: number; summary: string; findings: AnalysisFinding[]; data_built?: string; model?: string; created_at: string };
  history: { id: number; created_at: string }[];
  running: boolean;
}
export function fetchTimingNotes(topic: AnalysisTopic, id?: number): Promise<TimingNotes> {
  return get(`/v1/analysis/timing-notes?topic=${topic}${id ? `&id=${id}` : ""}`);
}
export function runTimingAnalysis(topic: AnalysisTopic): Promise<{ id: number }> {
  return adminFetch("/v1/admin/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "agent_timing_analysis", topic }) });
}

// ---- Sell channels (final price vs market) ---------------------------------

export interface ChannelDist {
  n: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  mean: number;
}

export interface ChannelCell {
  key: string;
  label?: string;
  seller_ratio: ChannelDist;
}

export type ChannelKind = "consigner" | "platform" | "tier" | "baseline" | "comc";

export interface ChannelStats {
  channel: string;
  label: string;
  kind: ChannelKind;
  seller?: string;
  sales: number;
  approx: number;
  cards: number;
  seller_ratio: ChannelDist | null;
  buyer_ratio: ChannelDist | null;
  by_grade: ChannelCell[] | null;
  by_price_band: ChannelCell[] | null;
  // what lands in the seller's pocket ÷ market (consigner payout schedule, Fanatics fees/rebate, eBay fee)
  net_ratio?: ChannelDist | null;
  net_basis?: string;
  by_fine_band?: { key: string; label: string; seller_ratio: ChannelDist; net_ratio?: ChannelDist }[] | null;
  by_card?: { display_key: string; name: string; sales: number; median_market_cents: number; median_seller_ratio: number; median_net_ratio?: number }[] | null;
  // Tracked consigners: auction / Buy Now / type unknown rows nested under the combined row
  format?: "auction" | "bin" | "unknown";
  formats?: ChannelStats[];
  bin_liquidity?: BinLiquidity; // on the Buy Now row
  store_scan?: StoreScan; //       on the combined row
}
export interface LiquidityCell {
  key: string; label?: string; live_copies: number; ask_ratio: ChannelDist | null; days_listed: ChannelDist | null;
  days_to_sell: ChannelDist | null; ended_no_sale: number;
}
export interface BinLiquidity {
  live_copies: number; ask_ratio: ChannelDist | null; days_listed: ChannelDist | null; listed_at_least: number;
  days_to_sell: ChannelDist | null; days_to_sell_excluded: number; ended_no_sale: number; first_scan_at?: string; partial: boolean;
  by_grade: LiquidityCell[] | null; by_price_band: LiquidityCell[] | null;
}
export interface StoreScan { at: string; complete: boolean; seen: number; total: number }
export interface PayoutTier { up_to_cents?: number; pct: number; flat_cents?: number }
export interface PayoutSchedule { graded: PayoutTier[]; sealed?: PayoutTier[]; listing_fee_cents?: number; source?: string; name?: string }
export interface BestChannel {
  channel: string; label: string; kind: ChannelKind; expected_net_cents: number; net_p25_cents: number; net_p75_cents: number;
  median_net_ratio: number; median_sale_ratio: number; sales: number; basis: string; net_basis: string; approx_share?: number;
}
export function fetchBestChannels(q: { market_cents?: number; display_key?: string; grade?: string }): Promise<{
  market_cents: number; price_band: string; days: number; channels: BestChannel[]; unpriced: { channel: string; label: string; median_sale_ratio: number; sales: number; why: string }[]; method: string;
}> {
  const p = new URLSearchParams();
  if (q.market_cents) p.set("market_cents", String(q.market_cents));
  if (q.display_key) p.set("display_key", q.display_key);
  if (q.grade) p.set("grade", q.grade);
  return get(`/v1/analysis/channels/best?${p}`);
}

export interface ChannelReport {
  generated_at: string;
  days: number;
  method: string;
  sales_placed: number;
  sales_no_market: number;
  channels: ChannelStats[];
  tier_min_feedback: Record<string, number>;
  limits?: string[];
}

export function fetchChannels(days = 180): Promise<ChannelReport> {
  return get(`/v1/analysis/channels?days=${days}`);
}

export interface CardChannel {
  channel: string;
  label: string;
  kind: ChannelKind;
  basis: "grade_and_band" | "band" | "grade" | "channel" | "";
  basis_n: number;
  seller_ratio: ChannelDist | null;
  p10_cents: number;
  p25_cents: number;
  expected_cents: number;
  p75_cents: number;
  p90_cents: number;
  card_seller_ratio?: ChannelDist;
}

export interface CardChannels {
  display_key: string;
  grade: string;
  market_cents: number;
  market_sales: number;
  price_band: string;
  channels: CardChannel[];
  method: string;
  note?: string;
}

export function fetchCardChannels(displayKey: string, grade: string): Promise<CardChannels> {
  return get(`/v1/cards/${encodeURIComponent(displayKey)}/channels?grade=${encodeURIComponent(grade)}`);
}

export interface EbaySellerRow {
  username: string;
  label?: string;
  kind?: "consigner" | "dealer" | "individual";
  tracked: boolean;
  feedback_score?: number;
  feedback_pct?: number;
  listings_60d: number;
  auctions_60d: number;
  cards_60d: number;
  sales_matched: number;
  last_seen_at?: string;
  consigner_candidate: boolean;
  payout?: PayoutSchedule; // the consigner's payout schedule
}

export function fetchEbaySellers(limit = 60, q = ""): Promise<{ sellers: EbaySellerRow[]; tiers: Record<string, number>; payout_presets?: { key: string; name: string; source: string }[] }> {
  return adminFetch(`/v1/admin/ebay-sellers?limit=${limit}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
}

export function saveEbaySeller(username: string, body: { tracked?: boolean; label?: string; kind?: string; payout_preset?: string; payout?: PayoutSchedule; clear_payout?: boolean }): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/ebay-sellers/${encodeURIComponent(username)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ---- Raw sellers (Deals): big raw sellers with combined shipping ------------

export interface ShipRule {
  first_cents?: number;
  each_add_cents?: number;
  free_over_cents?: number;
  cap_cents?: number; // an order's shipping never goes above this
  note?: string;
  text: string;
}

export interface RawSellerListing {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  listing_id: string;
  title: string;
  url?: string;
  image_url?: string;
  image_count?: number;
  item_cents: number;
  listed_ship_cents: number;
  add_cents: number; // item + what it adds to the basket's shipping
  max_raw_cents: number;
  max_grader: string;
  under: number;
  raw_market_cents?: number;
  psa10_cents?: number;
  p10?: number;
  grade_odds?: GradeOdds;
}

export interface RawBasket {
  items: number;
  items_cents: number;
  ship_cents: number;
  listed_ship_cents: number;
  total_cents: number;
  per_card_cents: number;
  headroom_cents: number;
  note: string;
}

export interface RawSeller {
  username: string;
  label?: string;
  feedback_score?: number;
  feedback_pct?: number;
  ship_rule: ShipRule;
  live_raw: number;
  priced: number;
  under_max: number;
  listings: RawSellerListing[];
  basket?: RawBasket;
}

export function fetchRawSellers(): Promise<{ sellers: RawSeller[]; generated_at: string }> {
  return get(`/v1/deals/raw-sellers`);
}

export interface RawSellerCandidate {
  username: string;
  label?: string;
  raw_tracked: boolean;
  feedback_score?: number;
  feedback_pct?: number;
  live_raw: number;
  cards: number;
  median_cents: number;
  free_ship_pct: number;
  median_ship_cents: number;
  ship_rule: ShipRule;
}

export function fetchRawSellerCandidates(limit = 40): Promise<{ sellers: RawSellerCandidate[] }> {
  return adminFetch(`/v1/admin/raw-sellers/candidates?limit=${limit}`);
}

export function saveRawSeller(username: string, body: {
  raw_tracked?: boolean; label?: string; ship_first_cents?: number; ship_each_add_cents?: number;
  free_ship_over_cents?: number; ship_cap_cents?: number; ship_note?: string; clear_ship_rule?: boolean;
}): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/ebay-sellers/${encodeURIComponent(username)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ---- Seller page (Deals): one seller's store for a combined-shipping order --

export interface SellerListing {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  game: string;
  tracked: boolean;
  card_image_url?: string;
  listing_id: string;
  grade: string;
  auction?: boolean;
  ends_at?: string;
  bids?: number;
  title: string;
  url?: string;
  image_url?: string;
  image_count?: number;
  item_cents: number; // ask or current bid, without shipping
  listed_ship_cents: number;
  add_cents: number; // item + what it adds to the order's shipping
  max_raw_cents?: number;
  max_grader?: string;
  under?: number;
  raw_market_cents?: number;
  psa10_cents?: number;
  p10?: number;
  ev_cents?: number;
  grade_odds?: GradeOdds;
  passed?: boolean;
}

export interface SweepUnmatch {
  listing_id: string;
  title: string;
  url?: string;
  image_url?: string;
  price_cents: number;
  auction?: boolean;
}

export interface SweepResult {
  seller: string;
  pages: number;
  items: number;
  matched: number;
  raw: number;
  tracked: number;
  auctions: number;
  ambiguous: number;
  unmatched: number;
  ended: number;
  complete: boolean;
  stopped_by: string;
  total?: number; // what eBay reports for the search (caps near 10,000)
  new?: number; // of the matched: not stored before this scan
  ending_hours?: number; // an ending-soon scan
  unmatched_items?: SweepUnmatch[];
}

export interface SellerSweepJob {
  id: number;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  from_listing?: string;
  ending_hours?: number;
  created_at: string;
  finished_at?: string;
  result?: SweepResult;
  error?: string;
}

export interface SellerPage {
  username: string;
  label?: string;
  known: boolean;
  consigner: boolean;
  raw_tracked: boolean;
  feedback_score?: number;
  feedback_pct?: number;
  ship_rule: ShipRule;
  sweep?: SellerSweepJob;
  live: number;
  graded: number;
  origin?: SellerListing;
  gradable: SellerListing[];
  over: SellerListing[];
  unpriced: SellerListing[];
  basket?: RawBasket;
  generated_at: string;
}

export function fetchSellerPage(username: string, from?: string): Promise<SellerPage> {
  const q = from ? `?from=${encodeURIComponent(from)}` : "";
  return get(`/v1/deals/seller/${encodeURIComponent(username)}${q}`);
}

// endingHours: only the seller's auctions ending that soon (a big store's
// whole-store scan stops at eBay's 10,000-result cap)
export function startSellerSweep(username: string, from?: string, endingHours?: number): Promise<{ id?: number; sweep: SellerSweepJob; already?: boolean }> {
  return adminFetch(`/v1/admin/deals/seller/${encodeURIComponent(username)}/sweep`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from_listing: from ?? "", ending_hours: endingHours ?? 0 }),
  });
}

// ---- Sell channels: explorer --------------------------------------------------

export type ExploreDim = "grader" | "grade" | "rarity" | "band" | "lang";

export interface ExploreGroup {
  key: string;
  label: string;
  seller_ratio: ChannelDist;
  buyer_ratio: ChannelDist;
}

export interface ExploreChannel {
  channel: string;
  label: string;
  kind: ChannelKind;
  seller_ratio: ChannelDist;
  buyer_ratio: ChannelDist;
  hist: number[];
  hist_buyer: number[];
  months: ExploreGroup[];
  groups: ExploreGroup[];
}

export interface ExploreOption {
  key: string;
  label: string;
  n: number;
}

export interface ExploreFilter {
  grader?: string;
  grade?: string;
  rarity?: string;
  band?: string;
  lang?: string;
}

export interface ExploreReport {
  generated_at: string;
  days: number;
  basis: "all" | "ebay";
  by: ExploreDim;
  filter: ExploreFilter & { channels?: string[] };
  sales_placed: number;
  sales_no_market: number;
  hist_bins: { lo: number; step: number; n: number };
  channels: ExploreChannel[];
  options: Record<ExploreDim | "channel", ExploreOption[]>;
  min_group_n: number;
  method: string;
}

export function fetchChannelExplore(days: number, basis: "all" | "ebay", by: ExploreDim, f: ExploreFilter, channels: string[]): Promise<ExploreReport> {
  const q = new URLSearchParams({ days: String(days), basis, by });
  for (const [k, v] of Object.entries(f)) if (v) q.set(k, v);
  if (channels.length) q.set("channels", channels.join(","));
  return get(`/v1/analysis/channels/explore?${q}`);
}

// ---- Watchlist by consigner -------------------------------------------------------

export interface ConsignerListing {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  set_name: string;
  card_image_url?: string;
  source: string;
  listing_id: string;
  kind: "auction" | "buy_now";
  grade_key: string;
  title: string;
  url?: string;
  image_url?: string;
  image_count?: number;
  ends_at?: string;
  bids?: number;
  price_cents: number;
  listed_ship_cents: number;
  item_cents: number;
  expected?: boolean;
  expected_note?: string;
  market_cents?: number;
  target: string;
  max_cents: number;
  max_kind: "target" | "market";
  solo_cents: number;
  add_cents: number;
  vs_max: number;
  status: "under" | "stretch" | "market";
  review?: HitReview;
}

export interface ConsignerTab {
  username: string;
  label: string;
  ship_rule: ShipRule;
  live: number;
  under: number;
  stretch: number;
  at_market: number;
  passed: number;
  channel_p50: number | null;
  channel_n: number;
  listings?: ConsignerListing[];
  basket?: RawBasket;
  stretch_basket?: RawBasket;
}

export function fetchWatchConsigners(seller: string, stretch: number): Promise<{ stretch: number; consigners: ConsignerTab[] }> {
  const q = new URLSearchParams({ stretch: String(stretch) });
  if (seller) q.set("seller", seller);
  return boardFetch(`/v1/admin/watchlist/consigners?${q}`);
}

// ---- Hunt list (which raw cards to hunt and pre-grade) ---------------------------

export type ValueSource = "pricecharting" | "comps" | "ebay";

export interface HuntPlay {
  cost_cents: number;
  proceeds_cents: number;
  profit_cents: number;
  multiple: number;
  roi: number;
  yearly?: number;
  years: number;
  note?: string;
  profit_fancash_cents?: number; // the slab paid out in FanCash (profit_cents is cash)
}

export interface HuntRow {
  display_key: string;
  name: string;
  number: string;
  image_url?: string;
  months_since_release?: number;
  raw_cents: number;
  psa10_cents: number;
  psa9_cents?: number;
  value_sources: Record<string, string>;
  p10: number;
  p9?: number;
  premium_now: number;
  premium_then: number;
  psa10_sales_per_week: number;
  raw_sales_per_week: number;
  psa10_days_per_sale?: number;
  raw_listed: number;
  slow: boolean;
  growth?: { raw: number; psa10: number; psa9: number; extrapolated: boolean; extrap_yearly?: Record<string, number>; curve: string };
  flip_now?: HuntPlay;
  grade_later?: HuntPlay;
  grade_now_hold?: HuntPlay;
  hold_raw?: HuntPlay;
  if_ten_profit_cents?: number;
  fee_timing_gain?: number;
  score?: number;
  notes?: string[];
  if_ten_profit_fancash_cents?: number;
  confidence?: Confidence;
}

export interface HuntReport {
  set: string;
  params: { years: number; grade_at_years: number; fee_growth: number; value_source: ValueSource; sell_fee_pct: number; exit_fee_pct: number; sourcing_pct: number; benchmark: number;
    fancash_fee_pct?: number; cash_out_fee_pct?: number };
  rows: HuntRow[];
  skipped: number;
  method: string;
}

export function fetchHunt(game: string, code: string, o: { years: number; gradeAt: number; feeGrowth: number; valueSource?: ValueSource }): Promise<HuntReport> {
  const q = new URLSearchParams({ years: String(o.years), grade_at: String(o.gradeAt), fee_growth: String(o.feeGrowth) });
  if (o.valueSource) q.set("value_source", o.valueSource);
  return get(`/v1/sets/${encodeURIComponent(game)}/${encodeURIComponent(code)}/hunt?${q}`);
}

// ---- Watchlist hunt listings (consigner / raw-seller raw copies, hunt-ranked) -----

// Outside price pages for a card, to check a stale price by hand.
export interface CardLinks { set_name?: string; tcgplayer_id?: string; pricecharting_url?: string }
// Grading this copy with PCG (sold on eBay): profit, top-grade odds and
// whether its centering can get a Pristine / Flawless.
export interface BoardPCG {
  profit_cents?: number;
  profit_with_flawless_cents?: number; // Flawless at your multiple of Pristine (Settings)
  flawless_vs_pristine?: number;
  expected_sale_cents?: number;
  p10: number; p_pristine: number; p_flawless: number;
  pristine_cents?: number; ten_cents?: number;
  pristine_eligible?: boolean; flawless_eligible?: boolean;
  cap_label?: string; cap_why?: string;
  odds_source: "own_outcomes" | "pregrader_cgc" | "card_pop" | "set_pop" | "all_pop" | "none";
  odds_n?: number;
  fee_cents: number; fee_tier?: string;
  notes?: string[];
}
export interface HuntListing {
  links?: CardLinks;
  pcg?: BoardPCG;
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  card_image_url?: string;
  seller: string;
  seller_label: string;
  listing_id: string;
  kind: "auction" | "buy_now";
  title: string;
  url?: string;
  image_url?: string;
  image_count?: number;
  ends_at?: string;
  bids?: number;
  price_cents: number;
  listed_ship_cents: number;
  item_cents: number;
  expected?: boolean;
  add_cents: number;
  raw_market_cents: number;
  vs_raw: number;
  psa10_cents: number;
  p10: number;
  psa10_sales_per_week: number;
  slow: boolean;
  card_score?: number;
  grade_later?: HuntPlay;
  flip_now?: HuntPlay;
  if_ten_profit_cents?: number;
  score?: number;
  beats_benchmark: boolean;
  grade_odds?: GradeOdds;
  adj_ev?: AdjEV;
  review?: HitReview;
  notes?: string[];
  watched?: boolean; // the card is on the watchlist
  timing?: CopyTiming;
  item_number?: string; // eBay item number (Gixen, eBay search)
  suggested_bid?: BidSuggestion;
  profit?: GraderProfit; // PSA profit per graded copy at this copy's cost (#305)
}

// Suggested max bid: wins most of this consigner's auctions without paying
// more than the copy is worth to you.
export interface BidSuggestion {
  item_cents: number; // the bid to enter (eBay / Gixen, before shipping and tax)
  all_in_cents: number; // what the copy costs you at that bid
  win_cents?: number; // item bid at the win quantile
  win_share: number;
  win_basis?: string;
  value_cap_cents?: number; // item bid at the value cap
  value_basis?: string;
  limited_by: "market" | "value" | "value_only" | "market_only";
  over_max?: boolean; // the current bid is already past it
  note: string;
}

// Where the card sits on its tier's raw release curve, and this copy's cost
// against the card's expected low.
export interface CopyTiming {
  phase: "falling" | "bottom" | "recovering" | "unknown";
  window: "before" | "in" | "past" | "well_past" | "unknown";
  month: number; // since release
  window_from: number;
  window_to: number;
  months_past_window?: number;
  exp_low_cents?: number;
  copy_vs_low?: number; // -0.1 = this copy costs 10% under the expected low
  market_vs_low?: number;
  to_low?: number; // falling: typical drop still to come
  low_month?: number;
  after_low_yearly?: number;
  now_vs_release?: number;
}

export interface HuntSeller {
  username: string;
  label: string;
  kind: "consigner" | "trusted" | "raw_seller";
  trusted?: boolean;
  ship_rule: ShipRule;
  live: number;
  priced: number;
  beat: number;
  basket?: RawBasket;
}

export interface HuntListingsReport {
  params: HuntReport["params"];
  sellers: HuntSeller[];
  listings: HuntListing[];
  passed: number;
  method: string;
  trust?: TrustedSeller[]; // the trusted sellers board: each seller's ratios
}

// Trusted sellers: manual ratios from the admin app's arrivals, and the
// tracker's own count from won bids.
export interface TrustedSeller {
  username: string; label: string;
  gradable_pct: number | null; gem_pct: number | null; sample_n: number | null; note?: string; updated_at?: string;
  won: number; arrived: number; gradable: number; not_gradable: number; graded: number; tens: number; live_raw: number;
}
export function fetchTrustedSellers(): Promise<{ sellers: TrustedSeller[] }> {
  return adminFetch(`/v1/admin/trusted-sellers`);
}
export function putTrustedSeller(body: { username: string; trusted?: boolean; gradable_pct?: number | null; gem_pct?: number | null; sample_n?: number | null; note?: string }): Promise<{ sellers: TrustedSeller[] }> {
  return adminFetch(`/v1/admin/trusted-sellers`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export function fetchWatchHunt(o: { seller?: string; years: number; gradeAt: number; feeGrowth: number; valueSource?: ValueSource; route?: Route }): Promise<HuntListingsReport> {
  const q = new URLSearchParams({ years: String(o.years), grade_at: String(o.gradeAt), fee_growth: String(o.feeGrowth), include_passed: "1" });
  if (o.seller) q.set("seller", o.seller);
  if (o.valueSource) q.set("value_source", o.valueSource);
  if (o.route === "fanatics") q.set("route", o.route); // after the warm URL's params
  return boardFetch(`/v1/admin/watchlist/hunt?${q}`);
}

// Consigner board: every raw copy the tracked consigners have listed of a
// tracked or watched card (hunt list or not), auctions soonest first.
type ConsignerBoardParams = { years: number; gradeAt: number; feeGrowth: number; valueSource?: ValueSource; kind?: "trusted"; route?: Route };

// consignerBoardPath: the board's URL, also the key its refreshed rows are built for.
export function consignerBoardPath(o: ConsignerBoardParams): string {
  const q = new URLSearchParams({ years: String(o.years), grade_at: String(o.gradeAt), fee_growth: String(o.feeGrowth) });
  if (o.valueSource) q.set("value_source", o.valueSource);
  if (o.kind) q.set("kind", o.kind); // last: the server keeps this URL warm
  if (o.route === "fanatics") q.set("route", o.route); // only off the default route
  return `/v1/admin/watchlist/board?${q}`;
}

export function fetchConsignerBoard(o: ConsignerBoardParams): Promise<HuntListingsReport> {
  return boardFetch(consignerBoardPath(o));
}

// ---- Regrade board: slabs below the premium grade, cracked and resubmitted ----

export interface RegradeRate { from: string; to: "psa" | "cgc"; rate: number }

export interface RegradePlay {
  to: "psa" | "cgc";
  rate: number; // share expected back at the top grade, used
  base_rate: number; // from Settings
  rate_source: "settings" | "measured" | "predictor" | "centering_cap";
  reason?: string; // the pre-grader's read of why the slab got its grade
  basis?: string;
  odds_ratio?: number; // this copy vs a typical slab of its grade
  top_cents: number;
  miss_cents: number;
  fee_cents: number;
  tier: string;
  ev_cents: number;
  roi: number;
  break_even_rate: number; // share back at the top grade that nets $0 (over 1: never pays)
  note: string;
}

export interface RegradeListing {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  card_image_url?: string;
  seller: string;
  seller_label: string;
  listing_id: string;
  kind: "auction" | "buy_now";
  title: string;
  url?: string;
  image_url?: string;
  image_count?: number;
  ends_at?: string;
  bids?: number;
  grade_key: string;
  grader: string;
  item_number?: string;
  price_cents: number;
  listed_ship_cents: number;
  item_cents: number;
  expected?: boolean;
  add_cents: number;
  hold_cents?: number;
  vs_hold?: number;
  hold_ev_cents?: number;
  raw_cents?: number; // the raw card's market: buy one and grade it instead
  psa10_cents?: number;
  psa_gem_rate?: number;
  plays?: RegradePlay[];
  best?: RegradePlay;
  grade_odds?: GradeOdds;
  watched?: boolean;
  review?: HitReview;
  notes?: string[];
  cost_to_make_cents?: number; // raw + the slab's grader's fee and shipping
  under_cost_to_make_cents?: number; // + = offered under what grading it cost the seller
  cost_to_make_note?: string;
  later?: LaterPlay; // hold now, act later on the card's projected prices
}

// The best thing to do with a slab later: sell as is (hold) or crack and
// resubmit (psa / cgc) at `months`, on the card's projected prices.
export interface LaterPlay {
  months: number;
  action: "hold" | "psa" | "cgc";
  ev_cents: number;
  ten_drift: number;
  slab_drift: number;
  beats_now_cents: number;
  capital_cents: number;
  basis?: string;
  note: string;
  play?: RegradePlay;
}

export interface RegradeReport {
  sellers: HuntSeller[];
  listings: RegradeListing[];
  rates: RegradeRate[];
  crack_damage_pct: number;
  passed: number;
  method: string;
}

export function fetchRegrade(o: { valueSource?: ValueSource } = {}): Promise<RegradeReport> {
  const q = new URLSearchParams();
  if (o.valueSource) q.set("value_source", o.valueSource);
  return boardFetch(`/v1/admin/watchlist/regrade?${q}`);
}

// ---- Bids and results: max bid -> won/lost -> in hand -> graded -> sold ----

export type BidStage = "bidding" | "report" | "in_transit" | "to_grade" | "not_gradable" | "graded" | "sold" | "lost" | "no_bid";

export interface BidRow {
  source: string;
  listing_id: string;
  display_key?: string;
  card_name?: string;
  card_number?: string;
  set_code?: string;
  card_image_url?: string;
  title?: string;
  url?: string;
  image_url?: string;
  grade_key?: string;
  seller?: string;
  kind?: "auction" | "buy_now";
  ends_at?: string;
  now_cents?: number;
  live: boolean;
  max_bid_cents?: number;
  reviewed_at: string;
  result?: BidResult;
  result_cents?: number;
  result_at?: string;
  in_hand?: "gradable" | "not_gradable";
  in_hand_note?: string;
  graded_grader?: string;
  graded_grade?: string;
  graded_fee_cents?: number;
  sold_cents?: number;
  sold_fees_cents?: number;
  sold_channel?: string;
  sold_at?: string;
  expected_top?: number; // top-grade chance shown when you bid
  stage: BidStage;
  profit_cents?: number;
}

export interface BidStats {
  bids: number; reported: number; won: number; lost: number; no_bid: number;
  win_rate?: number; paid_vs_max?: number;
  checked_in_hand: number; gradable: number; gradable_rate?: number;
  graded: number; tens: number; ten_rate?: number; expected_ten_rate?: number;
  sold: number; invested_sold_cents: number; profit_cents: number; roi?: number;
}

export function fetchBids(days = 365): Promise<{ bids: BidRow[]; stats: BidStats }> {
  return boardFetch(`/v1/admin/watch-hits/bids?days=${days}`);
}

export function saveBidResult(body: {
  source: string; listing_id: string; display_key?: string;
  step: "result" | "in_hand" | "graded" | "sold" | "clear_result" | "clear_in_hand" | "clear_graded" | "clear_sold";
  result?: BidResult; cents?: number; in_hand?: "gradable" | "not_gradable"; note?: string;
  grader?: string; grade?: string; fee_cents?: number; sold_cents?: number; sold_fees_cents?: number; sold_channel?: string;
}): Promise<{ saved: boolean; predictor?: string }> {
  return adminFetch<{ saved: boolean; predictor?: string }>(`/v1/admin/watch-hits/result`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => {
      recordEdit({ kind: "bid", source: body.source, listing_id: body.listing_id, fields: bidFields(body.step, body) });
      return r;
    });
}

// Re-read a copy's odds from the grading predictor now (after a fix there).
// The ↻ answer: the copy's odds, plus (once the backend change is deployed)
// whether they changed and the copy's complete row on board.
export interface RefreshAnswer extends GradeOdds { outcome?: "updated" | "unchanged"; board?: string; row?: unknown; patched_boards?: number }

export function refreshGradeOdds(id: number, board?: string, signal?: AbortSignal): Promise<RefreshAnswer> {
  const q = board ? `?board=${encodeURIComponent(board)}` : "";
  return adminFetch(`/v1/admin/grade-odds/${id}/refresh${q}`, { method: "POST", signal });
}

// "Check centering for all": never-sent listings (2+ photos) go to the
// grading predictor in the background, up to 300 per call.
export function bulkCheckGradeOdds(listingIds: string[], source: "ebay" | "cc" | "tcgplayer" = "ebay"): Promise<{ queued: number; already_checked: number; no_photos: number; over_limit: number; limit: number; prices?: PriceRefreshQueued }> {
  return adminFetch(`/v1/admin/grade-odds/listings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, listing_ids: listingIds }) });
}

// ---- Collector Crypt boards (Watchlist) ---------------------------------------

export type CCLang = "en" | "ja" | "all";

export interface CCTen {
  nft_address: string;
  url: string;
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  language: string;
  card_image_url?: string;
  image_url?: string;
  title: string;
  cert_number?: string;
  ask_cents: number;
  cost_cents: number; // ask + buyer fee + redemption
  mint_cents: number; // cost to mint a PSA 10
  mint_allocated_cents?: number;
  vs_mint: number; // cost ÷ mint
  under_mint_cents: number;
  value_cents?: number;
  value_sales?: number;
  profit_cents?: number;
  margin?: number;
  listed_at: string;
}

export interface CCTensReport {
  lang: CCLang;
  tens: CCTen[];
  live: number;
  no_mint: number;
  under_mint: number;
  method: string;
  watching: boolean;
}

export function fetchCCTens(lang: CCLang = "en"): Promise<CCTensReport> {
  return boardFetch(`/v1/admin/watchlist/cc-tens?lang=${lang}`);
}

export interface CCRegradeReport {
  lang: CCLang;
  listings: RegradeListing[];
  live: number;
  measured: number;
  rates: RegradeRate[];
  crack_damage_pct: number;
  method: string;
}

export function fetchCCRegrade(lang: CCLang = "en"): Promise<CCRegradeReport> {
  return boardFetch(`/v1/admin/watchlist/cc-regrade?lang=${lang}`);
}

// Boards reload when odds are refreshed anywhere on the page.
export const GRADE_ODDS_REFRESHED = "grade-odds-refreshed";

// ---- Bought to grade (raw copies bought, and the grade each came back with) ----

export function markBought(body: { listing_id?: string; odds_id?: number; price_cents?: number; bought?: boolean; shown?: unknown }): Promise<{ odds_id: number; bought: boolean; price_cents?: number; forwarded: boolean; snapshot?: boolean }> {
  return adminFetch("/v1/admin/grade-odds/bought", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export function recordOutcome(oddsId: number, body: { grader: string; grade: string; cert_number?: string; graded_at?: string }): Promise<{ id: number; forwarded: boolean }> {
  return adminFetch(`/v1/admin/grade-odds/${oddsId}/outcome`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export interface GradeOutcome {
  id: number;
  grader: string;
  grade: string;
  cert_number?: string;
  graded_at?: string;
  created_at: string;
  forwarded: boolean;
  forward_error?: string;
}

export interface BoughtCopy {
  odds: GradeOdds;
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  image_url?: string;
  title?: string;
  bought_at: string;
  bought_cents?: number;
  shown?: { adj_ev?: AdjEV; psa10_p?: number } & Record<string, unknown>;
  bought_forwarded: boolean;
  outcome?: GradeOutcome;
  // Learn from bought cards (collectibles-hq#55): absent on an older backend.
  snapshot?: BoughtSnapshot; // what was shown when bought; none for copies bought before
  has_snapshot?: boolean;
  seller?: string;
  landed_cents?: number; // the override, else bought_cents
  landed_override?: boolean;
  gradable?: boolean | null; // null: unset
  resolution?: "gradable" | "reject" | "unresolved" | string;
  sale_cents?: number;
  actual_profit_cents?: number;
  actual_profit_note?: string;
  reject_rate?: number; // the rate in use for this copy's seller
  reject_basis?: RejectBasis;
}

export type RejectBasis = "seller" | "overall" | "start" | string;

export interface BoughtSnapshot {
  version: number;
  taken_at: string;
  suggested_tier?: string;
  expected_profit_cents?: number;
  profit_basis?: "copy" | "card" | "shown" | string;
  grader?: string;
  price_cents?: number;
  odds: Record<string, number>; // psa10_p, psa10_prior, …
  reject_rate?: number;
  reject_basis?: RejectBasis;
}

export interface SellerRate {
  seller: string;
  resolved: number;
  rejects: number;
  own_rate?: number;
  rate: number; // in use
  basis: RejectBasis;
}

export interface RejectRates {
  start: number; // the saved setting
  resolved: number;
  rejects: number;
  overall_rate?: number;
  active: boolean; // 30+ resolved: real rates apply
  needed: number;
  sellers: SellerRate[];
}

// One row of the comparison: display only, never applied.
export interface Assumption {
  key: string; // reject_rate | odds_psa10 | expected_profit | tier_S..tier_C
  label: string;
  setting?: string;
  assumed?: number;
  actual?: number;
  gap?: number;
  n: number;
  needed: number;
  suggested?: number; // only with 30+ results
  unit: "share" | "cents" | "multiplier" | string;
  suggested_unit?: "share" | "cents" | "multiplier" | string; // when the suggestion isn't in unit (odds: screen_lift, profit: actual ÷ expected)
  note: string;
}

export interface BoughtReport {
  copies: BoughtCopy[];
  summary: { bought: number; graded: number; psa_graded: number; psa_tens: number; psa_expected_tens?: number; psa_brier?: number };
  grades: Record<string, Record<string, boolean>>;
  note: string;
  reject_rates?: RejectRates;
  assumptions?: Assumption[];
}

// Landed cost, gradable flag and sale price of a bought copy: a field set to
// null clears it, a field left out is unchanged.
export function updateBought(oddsId: number, body: { landed_cents?: number | null; gradable?: boolean | null; sale_cents?: number | null }): Promise<BoughtCopy> {
  return adminFetch(`/v1/admin/grade-odds/${oddsId}/bought`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export function fetchBought(): Promise<BoughtReport> {
  return boardFetch("/v1/admin/grade-odds/bought");
}

// ---- Riftbound ---------------------------------------------------------------

export interface RbKindStat {
  kind: string;
  count: number;
  priced: number;
  median_cents: number | null;
  max_cents: number | null;
}

export interface RbSet {
  code: string;
  name: string;
  kind: "main" | "promo" | "starter";
  release_date: string | null;
  cards: number;
  tracked: number;
  cover_url: string | null;
  tracked_value_cents: number;
  prices_at: string | null;
  kinds: RbKindStat[];
}

export interface RbCard {
  display_key: string;
  set_code: string;
  set_name: string;
  set_kind: string;
  number: string;
  printed_number: string | null;
  name: string;
  rarity: string | null;
  kind: string;
  domain: string | null;
  image_url: string | null;
  tcgplayer_url: string | null;
  tracked: boolean;
  market_cents: number | null;
  low_cents: number | null;
  price_week: string | null;
  cents_4w_ago: number | null;
  cents_12w_ago: number | null;
  first_cents: number | null;
  first_week: string | null;
  weeks: number;
  champion: string;
  champion_tier: RbTier; // from prices, or set by hand
}

export function fetchRiftboundSets(): Promise<{ sets: RbSet[] }> {
  return get(`/v1/riftbound/sets`);
}

export function fetchRiftboundCards(opts: { set?: string; kind?: string; all?: boolean } = {}): Promise<{ cards: RbCard[] }> {
  const qs = new URLSearchParams();
  if (opts.set) qs.set("set", opts.set);
  if (opts.kind) qs.set("kind", opts.kind);
  if (opts.all) qs.set("all", "true");
  const s = qs.toString();
  return get(`/v1/riftbound/cards${s ? `?${s}` : ""}`);
}

export interface RbListing {
  source: "ebay" | "fanatics" | string;
  listing_id: string;
  marketplace: string; // fixed (Buy Now) | auction (eBay) | weekly | premier (Fanatics)
  grade_key: string;
  price_cents: number;
  shipping_cents: number;
  bid_count: number | null;
  ends_at: string | null;
  title: string | null;
  url: string | null;
  image_url: string | null;
  seller: string | null;
  first_seen_at: string;
  display_key: string;
  name: string;
  kind: string;
  set_code: string;
  printed_number: string | null;
  card_image_url: string | null;
  watched: boolean;
  tcgplayer_cents: number | null;
  pc_raw_cents: number | null;
  graded: Record<string, number>; // PriceCharting: "psa 10", "psa 9", "cgc 10", "cgc Pristine 10", "bgs 9.5", "bgs 10", "bgs 10 Black", "sgc 10"
  champion: string;
  champion_tier: RbTier;
  review?: HitReview; // admin route only: your pass / interested / bid
  image_count: number; // photos on the listing (the pre-grader needs a front and a back)
  grade_odds?: GradeOdds; // admin route, raw eBay copies sent to the pre-grader
}

// The listings with your reviews and the tracked sellers' shipping rules
// (signed in); the public route has neither.
export function fetchRiftboundListingsAdmin(grade?: string): Promise<{ listings: RbListing[]; sellers: HuntSeller[]; truncated?: boolean }> {
  return boardFetch(`/v1/admin/riftbound/listings${grade ? `?grade=${encodeURIComponent(grade)}` : ""}`);
}

export function fetchRiftboundListings(grade?: string): Promise<{ listings: RbListing[]; truncated?: boolean }> {
  return boardFetch(`/v1/riftbound/listings${grade ? `?grade=${encodeURIComponent(grade)}` : ""}`, false);
}

// ---- Riftbound timing --------------------------------------------------------

export interface RbTimingPoint {
  week: number; // weeks since release (negative: presale)
  n: number;
  median: number; // price / launch price
  p25: number;
  p75: number;
  median_cents: number;
}

export interface RbTimingSet {
  set_code: string;
  set_name: string;
  release_date: string | null;
  weeks_since_release: number;
  cards: number;
  curve: RbTimingPoint[];
  bottom_week: number | null;
  bottom_index: number | null;
  index_now: number | null;
  status: "wait" | "window" | "falling" | "past" | "unknown";
  note: string;
}

export interface RbTimingKind {
  kind: string;
  pooled: RbTimingPoint[];
  typical_bottom_week: number | null;
  typical_bottom_index: number | null;
  bottoms_from: string[] | null;
  caveat?: string;
  sets: RbTimingSet[];
}

export function fetchRiftboundTiming(): Promise<{ kinds: RbTimingKind[]; method: string }> {
  return get(`/v1/riftbound/timing`);
}

// ---- Riftbound champions + buy windows ----------------------------------------

export type RbTier = "s" | "a" | "b" | "c" | "";

// A champion's collectibility from prices: its overnumbered / signature /
// special-art cards over the median of the same kind in the same set.
export interface RbChampion {
  name: string;
  tier: RbTier; // hand-set tier, else auto_tier
  auto_tier: RbTier;
  edited: boolean;
  score: number | null; // geometric mean multiple (2+ cards)
  scored_cards: number;
  cards: number;
  alt_art_psa10_cents: number | null; // median PSA 10 of its alt arts (PriceCharting): an independent check
  alt_art_psa10_n: number;
  top: { display_key: string; name: string; set_code: string; kind: string; market_cents: number; multiple: number }[];
}

export interface RbChampionsReport {
  champions: RbChampion[];
  method: string;
  thresholds: { s: number; a: number; b: number };
  edited: number;
  updated_at?: string;
  updated_by?: string;
}

export function fetchRiftboundChampions(): Promise<RbChampionsReport> {
  return get(`/v1/riftbound/champions`);
}

// Replaces every hand-set tier: champion → s | a | b | c | none (left out = from its score).
export function saveRiftboundChampions(tiers: Record<string, string>): Promise<RbChampionsReport> {
  return adminFetch(`/v1/admin/riftbound/champions`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tiers }) });
}

// ---- Riftbound auto-watch rules (the perpetual buy list) ----

export interface RbAutoWatchRule {
  enabled: boolean;
  kinds: string[]; // every card of these kinds
  champion_sets: string[]; // in these sets, LoL champions' cards only
  alt_art_min_skins: number; // alt arts of champions with this many LoL skins (0 = off)
  alt_art_skin_lines: string[]; // ...or a skin in one of these lines
  min_market_cents: number; // TCGplayer floor (unpriced kept)
  exclude_words: string[];
  champions_only: boolean; // only LoL champions' cards, in every rule
  promo_skip_words: string[]; // promos with these words stay off (Metal, Prize Wall, ...)
  plain_promo_sets: string[]; // in these sets, plain-number promos (event foils) stay off
  presets: string[];
}

export interface RbAutoWatchCard {
  display_key: string;
  name: string;
  set_code: string;
  kind: string;
  printed_number: string;
  image_url?: string;
  market_cents: number | null;
  champion?: string;
  rule: string;
  status: "watched" | "to_add" | "removed" | "coming_off"; // coming_off: the rule added it, no longer matches
}

export interface RbAutoWatchChampion {
  name: string;
  skins: number;
  lines: string[];
  cards: number;
  alt_arts: boolean;
}

export interface RbAutoWatchReport {
  rule: RbAutoWatchRule;
  default_rule: RbAutoWatchRule;
  cards: RbAutoWatchCard[];
  counts: Record<string, number>;
  by_rule: Record<string, number>;
  champions: RbAutoWatchChampion[] | null;
  lol_fetched_at?: string;
  updated_at?: string;
  updated_by?: string;
}

export function fetchRbAutoWatch(): Promise<RbAutoWatchReport> {
  return get(`/v1/riftbound/auto-watch`);
}

// Replaces the rules and runs them (cards they match join the watchlist).
export function saveRbAutoWatch(rule: RbAutoWatchRule): Promise<RbAutoWatchReport> {
  return adminFetch(`/v1/admin/riftbound/auto-watch`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rule) });
}

export interface RbWindowCard {
  display_key: string;
  name: string;
  set_code: string;
  set_name: string;
  kind: string;
  image_url: string | null;
  champion: string;
  tier: RbTier;
  status: "window" | "approaching";
  market_cents: number;
  change_4w: number | null;
  change_12w: number | null;
  low_cents: number;
  near_low: boolean;
  vs_launch: number | null;
  weeks_since_release: number;
  typical_bottom_week: number | null;
  note: string;
}

export function fetchRiftboundWindows(minDollars = 25): Promise<{ cards: RbWindowCard[]; method: string; min_cents: number }> {
  return get(`/v1/riftbound/windows?min=${minDollars}`);
}

// ---- PCG analytics ------------------------------------------------------------

export interface PcgMix {
  set_code: string;
  set_name: string;
  release_date: string | null;
  cards: number;
  pcg_total: number;
  pcg_9: number;
  pcg_9_5: number;
  pcg_10: number;
  pcg_pristine: number;
  pcg_flawless: number;
  psa_gem: number;
  psa_total: number;
  cgc_gem: number;
  cgc_total: number;
}

export interface PcgSale {
  display_key: string;
  name: string;
  set_code: string;
  image_url: string | null;
  grade_key: string;
  source: string;
  at: string;
  cents: number;
  title: string | null;
  url: string | null;
  psa_10_cents: number | null;
  psa_9_cents: number | null;
  cgc_10_cents: number | null;
  raw_cents: number | null;
}

export interface RatioStat { n: number; median: number | null; p25: number | null; p75: number | null }

export interface PcgSummary {
  grade_key: string;
  band: string;
  count: number;
  vs_psa_10: RatioStat;
  vs_psa_9: RatioStat;
  vs_cgc_10: RatioStat;
  vs_raw: RatioStat;
}

export interface PcgAnalysis {
  game: string;
  grade_mix: PcgMix[];
  sales: PcgSale[];
  sales_summary: PcgSummary[];
  asks: PcgSale[];
  asks_summary: PcgSummary[];
}

export function fetchPcgAnalysis(game: "pokemon" | "riftbound"): Promise<PcgAnalysis> {
  return get(`/v1/analysis/pcg${game === "riftbound" ? "?game=riftbound" : ""}`);
}

// ---- Sealed timing (import-sealed) -------------------------------------------

export type SealedKind = "etb" | "pc_etb" | "booster_box" | "booster_bundle" | "booster_pack"
  | "upc" | "premium_collection" | "special_collection" | "collection_box" | "tin" | "blister" | "build_battle"
  | MTGSealedKind | RBSealedKind;
// Riftbound sealed products (game riftbound)
export type RBSealedKind = "rb_booster_box" | "rb_booster_pack" | "rb_vault_bundle" | "rb_prerift_kit" | "rb_box_set" | "rb_deck";
export const RB_SEALED_KINDS: RBSealedKind[] = ["rb_booster_box", "rb_booster_pack", "rb_vault_bundle", "rb_prerift_kit", "rb_box_set", "rb_deck"];
// Magic: The Gathering sealed products (game mtg)
export type MTGSealedKind = "mtg_play_box" | "mtg_collector_box" | "mtg_collector_omega" | "mtg_bundle" | "mtg_play_pack" | "mtg_collector_pack";
export const MTG_SEALED_KINDS: MTGSealedKind[] = ["mtg_play_box", "mtg_collector_box", "mtg_collector_omega", "mtg_bundle", "mtg_play_pack", "mtg_collector_pack"];
export const SEALED_KIND_LABEL: Record<SealedKind, string> = {
  etb: "ETB", pc_etb: "PC ETB", booster_box: "Booster box", booster_bundle: "Bundle", booster_pack: "Pack",
  upc: "Ultra Premium", premium_collection: "Premium Collection", special_collection: "Special Collection",
  collection_box: "Collection box", tin: "Tin", blister: "Blister", build_battle: "Build & Battle",
  mtg_play_box: "Play booster box", mtg_collector_box: "Collector booster box", mtg_collector_omega: "Collector omega pack",
  mtg_bundle: "Play booster bundle", mtg_play_pack: "Play pack", mtg_collector_pack: "Collector pack",
  rb_booster_box: "Booster display", rb_booster_pack: "Booster pack", rb_vault_bundle: "Vault bundle", rb_prerift_kit: "Pre-Rift kit",
  rb_box_set: "Box set / bundle", rb_deck: "Deck",
};
export interface SealedRet { n: number; median: number | null; p25: number | null; p75: number | null; up_share: number | null; annualized: number | null }
export interface SealedPlay { month: number; returns: SealedRet }
export interface SealedKindTiming {
  kind: SealedKind;
  label: string;
  products: number;
  with_history: number;
  curve: { month: number; change: number; n: number }[];
  buy: { buy_month: number; returns: Record<string, SealedRet> }[];
  best_buy_month: Record<string, number | null>;
  release_play: Record<string, SealedPlay | null>;
  reprint_play: Record<string, SealedPlay | null>;
  reprint_basis: "confirmed" | "detected";
  reprint_events: number;
  years?: SealedYearRow[];
}
// Year Y after release (months 12(Y-1) to 12Y): that year's return, the same
// net of the product type's market, and release to then annualized.
export interface SealedYearRow {
  year: number; ret: SealedRet; excess: SealedRet; from_release: SealedRet;
  released_from?: string; released_to?: string;
}
export interface SealedProduct {
  id: number; set_code: string; set_name: string; kind: SealedKind; variant?: string; name: string; pricecharting_url: string;
  release_date: string | null; months_since_release: number | null; latest_cents: number | null; change_12m: number | null; history_months: number;
}
export interface ReprintEvent {
  product_id: number; name: string; set_code: string; set_name: string; kind: SealedKind; signal_month: string;
  months_since_release: number | null; status: "detected" | "confirmed"; peak_cents: number; signal_cents: number;
  trough_cents: number; months_to_trough: number; drawdown: number; months_to_recover?: number; note?: string;
  market_move: number; set_specific: boolean; release_date?: string;
}
export interface ReprintSet { set_code: string; set_name: string; release_date: string | null; candidates: number; confirmed: number; products: number }
export interface SealedReprints {
  events: ReprintEvent[];
  sets: ReprintSet[];
  by_wait?: { wait_months: number; returns: Record<string, SealedRet> }[];
  best?: Record<string, SealedPlay | null>;
  basis?: "confirmed" | "detected";
  basis_events?: number;
  method: string;
}
export interface SealedSetChart {
  set_code: string; set_name: string; release_date: string | null; set_class?: "standard" | "special";
  products: { id: number; kind: SealedKind; name: string; variant?: string; pricecharting_url: string; points: { m: number; month: string; cents: number }[] }[];
}
export interface SealedPriorityItem {
  product_id: number; name: string; set_code: string; set_name: string; kind: SealedKind; pricecharting_url: string;
  latest_cents: number | null; play: "release" | "reprint"; month: number; signal_month?: string; hold_months: number;
  expected: SealedRet; best_month?: number; reason: string;
}

// standard = sets with a booster box; special = no booster box (Hidden Fates, Crown Zenith, 151, Prismatic, ...)
export type SetClass = "all" | "standard" | "special";
export function fetchSealedTiming(era = "all", gross = false, cls: SetClass = "all"): Promise<{ kinds: SealedKindTiming[]; method: string; era: string; eras: { key: string; label: string }[]; classes?: { key: SetClass; label: string }[]; costs: string; net: boolean }> {
  return get(`/v1/sealed/timing?era=${era}${gross ? "&gross=1" : ""}${cls !== "all" ? `&class=${cls}` : ""}`);
}
export function fetchSealedProducts(kind = "", game: "pokemon" | "mtg" | "riftbound" = "pokemon"): Promise<{ products: SealedProduct[]; count: number }> {
  const q = new URLSearchParams();
  if (kind) q.set("kind", kind);
  if (game !== "pokemon") q.set("game", game);
  return get(`/v1/sealed/products${q.size ? `?${q}` : ""}`);
}
export function fetchMTGSealedSets(game: "mtg" | "riftbound" = "mtg"): Promise<{ sets: SealedSetChart[]; count: number }> {
  return get(`/v1/sealed/sets?game=${game}`);
}
export function fetchSealedReprints(kind = "", set = "", era = "all"): Promise<SealedReprints> {
  const q = new URLSearchParams({ era });
  if (kind) q.set("kind", kind);
  if (set) q.set("set", set);
  return get(`/v1/sealed/reprints?${q}`);
}
export function fetchSealedSets(kind: string, era = "all", cls: SetClass = "all"): Promise<{ sets: SealedSetChart[]; count: number }> {
  return get(`/v1/sealed/sets?kind=${kind}&era=${era}${cls !== "all" ? `&class=${cls}` : ""}`);
}
export function fetchSealedPriority(hold = 36, gross = false): Promise<{ products: SealedPriorityItem[]; hold_months: number; method: string; costs: string }> {
  return get(`/v1/sealed/priority?hold=${hold}${gross ? "&gross=1" : ""}`);
}
export function markSealedReprint(productId: number, signalMonth: string, status: "confirmed" | "rejected" | "clear", note = ""): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/sealed/reprints`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ product_id: productId, signal_month: signalMonth, status, note }),
  });
}

export interface SealedEarlyPoint { month: string; cents: number; source: "tcgplayer_archive" | "msrp" | "pricecharting" }
export interface SealedEarlyRow {
  product_id: number; set_code: string; set_name: string; name: string; kind: SealedKind; release_date: string | null;
  launch: SealedEarlyPoint | null; archive: SealedEarlyPoint[]; first_pricecharting: SealedEarlyPoint | null; latest: SealedEarlyPoint | null;
  to_first_pc_per_year: number | null; to_latest_per_year: number | null; years_to_first_pc: number | null;
}
export interface SealedEarly {
  kind: SealedKind; label: string; products: SealedEarlyRow[]; median_to_first_pc_per_year: number | null;
  median_to_latest_per_year: number | null; launch_sources: Record<string, number>; costs: string; method: string;
}
export function fetchSealedEarly(kind: string, gross = false): Promise<SealedEarly> {
  return get(`/v1/sealed/early?kind=${kind}${gross ? "&gross=1" : ""}`);
}

// ---- Sealed watchlist ---------------------------------------------------------

export interface SealedOffer {
  id: number; source: string; retailer: string; title?: string; url: string; price_cents: number; shipping_cents?: number;
  seller?: string; seller_note?: string; reference_only: boolean; in_stock: boolean; note?: string; checked_at: string; stale: boolean; suspect?: boolean; // under half the market price: left out of the best offer and the return
  landed_cents: number; add_ship_cents: number; tax_cents: number; shipping_known: boolean;
  free_ship_assumed?: boolean; free_ship_min_cents?: number; // the shop's free-shipping minimum counted as met (Settings)
  premium_cents?: number; // Fanatics auction: buyer's premium on the current bid (in landed)
  fancash_cents?: number; // Fanatics: paid in FanCash, valued at what it would cash out for
  needs_check?: boolean; // 25-50% under market: left out of the best offer until confirmed
  verified?: boolean; // confirmed as this product
  check?: string; // why it's flagged
}
export interface SealedWatchRow {
  product: SealedProduct; target_cents: number | null; note?: string; added_at: string;
  offers: SealedOffer[]; best_offer: SealedOffer | null; below_target: boolean;
  best_fancash?: SealedOffer; fancash_wins?: boolean; fancash_saves_cents?: number;
  returns?: WatchReturns; // a year bought at market vs at the best offer, held to the plan's exit
  market_check?: string; // PriceCharting far from TCGplayer's market: one page is likely another product
  offers_to_check?: number;
}
export interface WatchReturns {
  sell_month: string; sell_why: string; months_held: number; sell_cents: number; sell_flat_market_cents: number;
  net_cents: number; net_flat_market_cents: number; flat_market_from?: string; market_cents: number; offer_cents?: number; offer_where?: string; discount_pct?: number;
  irr_at_market: number | null; irr_at_market_flat: number | null; irr_at_offer?: number | null; irr_at_offer_flat?: number | null;
  irr_gain_pts?: number | null; irr_gain_pts_flat?: number | null; confidence: string; note?: string;
  // the projected low between now and the sale (history path)
  low_month?: string; low_cents?: number; low_p25_cents?: number; drop_to_low_pct?: number; offer_vs_low_pct?: number; irr_at_low?: number | null;
}
// ---- sealed supply and demand (TCGplayer) ----
export interface SealedSupplyRow {
  product_id: number; set_code: string; set_name: string; kind: string; name: string; release_date?: string; tcgplayer_product_id: number;
  snapshot_date: string; units: number; listings: number; sellers: number; custom_listings: number; low_cents?: number; p10_cents?: number;
  market_cents?: number; sold_7d: number; sold_30d: number; daily_sold_30d: number; days_of_supply?: number; sell_through_30d?: number;
  units_change_7d?: number; new_listings_7d: number; gone_listings_7d: number; relisted_7d: number; relist_rate_7d?: number;
  sold_trend_4w?: number; sold_last_4w: number; sold_prior_4w: number;
}
export function fetchSealedSupply(game = "pokemon"): Promise<{ products: SealedSupplyRow[]; last_refresh?: string; method: string }> {
  return get(`/v1/sealed/supply?game=${game}`);
}
// ---- rejected vs homerun sealed products ----
export interface RejProduct {
  product_id: number; set_code: string; set_name: string; name: string; release: string; class: string; msrp_cents: number;
  low_mult: number; low_month: number; peak_mult: number; end_mult?: number; now_mult?: number; yearly_to_now?: number; vs_market_to_now?: number;
  reprinted: boolean; reprint_month?: number; reprint_confirmed: boolean; ret_24?: number; ret_36?: number; ret_48?: number;
}
export interface RejClass {
  class: string; products: number; reprinted: number; reprint_share?: number; reprint_month_median?: number;
  ret_24: SealedRet; ret_36: SealedRet; ret_48: SealedRet; now_mult: SealedRet; yearly_to_now: SealedRet; vs_market_to_now: SealedRet;
}
export interface RejDip {
  product_id: number; set_name: string; name: string; signal_month: string; status: string; peak_cents: number; trough_cents: number; drawdown: number;
  from_peak_24?: number; from_trough_24?: number; from_peak_36?: number; from_trough_36?: number;
}
export interface RejectionAnalysis {
  kind: string; dist: number; hot: number; window: number; classes: RejClass[]; products: RejProduct[]; skipped: number; method: string;
  homerun_reprints: { events: RejDip[]; from_peak_24: SealedRet; from_trough_24: SealedRet; from_peak_36: SealedRet; from_trough_36: SealedRet };
}
export function fetchRejection(kind: string, dist: number, hot: number, window: number): Promise<RejectionAnalysis> {
  return get(`/v1/sealed/analysis/rejection?kind=${kind}&dist=${dist}&hot=${hot}&window=${window}`);
}
// ---- distribution-price sheets (public store sheets, daily) ----
export interface DistPriceRow {
  source: string; tab: string; section: string; name: string; game: string; tier: "resale" | "deep" | "reprint" | string;
  price_cents?: number; market_cents?: number; vs_market?: number; distributor?: string; available?: string; sheet_updated?: string;
  seen_date: string; first_seen: string; first_price_cents?: number; product_id?: number; product_name?: string; set_name?: string;
  kind?: string; release_date?: string; msrp_cents?: number; our_market_cents?: number; vs_msrp?: number;
}
export function fetchSealedDistribution(game = ""): Promise<{ rows: DistPriceRow[]; last_refresh?: string; deep_cutoff: number; method: string }> {
  return get(`/v1/sealed/distribution${game ? `?game=${game}` : ""}`);
}
// ---- the sealed plan (recommended strategy) ----
export interface StrategyTrigger {
  product_id: number; set_code: string; set_name: string; kind: SealedKind; class: string; name: string; pricecharting_url: string;
  line: string; status: "buy" | "wait"; price_cents: number; msrp_cents: number; vs_msrp: number; target_cents: number;
  units_per_month: number; spend_per_month_cents: number; age_months: number; rotation?: string; months_to_rotation?: number; why: string; watched: boolean;
}
export interface StrategyAlt { label: string; note?: string; result: RotationCell; delta_irr?: number }
export interface StrategyLine {
  key: string; kind: SealedKind; class: "standard" | "special"; title: string; status: "buy" | "watch"; rules: string[]; legs?: SealedRule[];
  result?: RotationCell; why: string[]; alternatives?: StrategyAlt[]; notes?: string[]; confidence: "high" | "medium" | "low"; sets_tested: number;
}
export interface SealedStrategy {
  lines: StrategyLine[]; total: RotationCell; plan: SealedRule[]; triggers: StrategyTrigger[]; spend_this_month_cents: number;
  latest: string; costs: string; summary: string[]; method: string;
}
export function fetchSealedStrategy(gross = false): Promise<SealedStrategy> {
  return get(`/v1/sealed/strategy${gross ? "?gross=1" : ""}`);
}

// ---- the plan as a watchlist ----
export interface PlanLegStatus {
  strategy?: string; leg: string; rule: string; status: "buy" | "wait" | "watching" | "upcoming";
  units_per_month?: number; spend_cents?: number; target_cents?: number; starts_in_months?: number; dip_trigger_cents?: number; why: string;
}
export interface PlanStatusRow {
  product_id: number; set_code: string; set_name: string; kind: SealedKind; class: string; name: string; pricecharting_url: string;
  price_cents: number; msrp_cents: number; vs_msrp: number; age_months: number; rotation?: string; months_to_rotation?: number; in_standard: boolean;
  status: "buy" | "wait" | "watching" | "upcoming"; units_per_month: number; spend_cents: number; target_cents?: number; dip_trigger_cents?: number;
  starts_in_months?: number; legs: PlanLegStatus[]; watched: boolean;
  // offers: the plan's products are refreshed with the watchlist
  offers: SealedOffer[]; best_offer: SealedOffer | null; best_fancash?: SealedOffer; returns?: WatchReturns;
  market_check?: string; offers_to_check?: number;
}
export interface PlanStatus { from: string; month: string; as_of: string; rows: PlanStatusRow[]; counts: Record<string, number>; spend_this_month_cents: number; method: string }
export function fetchPlanStatus(plan: "mine" | "recommended" = "mine"): Promise<PlanStatus> {
  return get(`/v1/sealed/plan-status?plan=${plan}`);
}

// the sealed offer audit: offers far under market to confirm, markets that disagree with TCGplayer
export interface OfferAuditOffer { product_id: number; set_name: string; kind: SealedKind; name: string; pricecharting_url: string; market_cents: number; offer: SealedOffer; on_watchlist: boolean; on_plan: boolean }
export interface OfferAuditMarket { product_id: number; set_name: string; kind: SealedKind; name: string; pricecharting_url: string; market_cents: number; why: string; tcgplayer_url?: string }
export interface OfferAudit { offers: OfferAuditOffer[]; markets: OfferAuditMarket[]; rejected_last_refresh: Record<string, number>; method: string }
export function fetchOfferAudit(): Promise<OfferAudit> {
  return get(`/v1/sealed/offer-audit`);
}
export function setOfferVerdict(productId: number, url: string, verdict: "ok" | "wrong" | "clear"): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/sealed/offers/verdict`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ product_id: productId, url, verdict }) });
}

// deals in any shop's whole catalog (sealed, in stock, 15%+ under the shop's was price or our market price)
export interface ShopDeal {
  id: number; shop: string; shop_name: string; game: string; title: string; url: string;
  price_cents: number; landed_cents: number; shipping_known: boolean; was_cents?: number; market_cents?: number;
  free_ship_assumed?: boolean; free_ship_min_cents?: number;
  was_off: number; market_off: number; landed_off?: number; suspect?: boolean;
  product_id?: number; product?: string; watched: boolean; first_seen: string; checked_at: string;
  returns?: WatchReturns; // a year bought at this deal vs at market, held to the sealed plan's exit (matched products)
  category?: string; // etb, pc_etb, booster_box, booster_bundle, booster_pack, collector_box, blister, tin, collection, build_battle, deck, case, other
}
export function fetchSealedDeals(q: { game?: string; minOff?: number; suspect?: boolean } = {}): Promise<{ deals: ShopDeal[]; count: number; last_refresh: string | null; min_off: number; method: string; categories?: { key: string; label: string }[] }> {
  const p = new URLSearchParams();
  if (q.game) p.set("game", q.game);
  if (q.minOff != null) p.set("min_off", String(q.minOff));
  if (q.suspect) p.set("suspect", "1");
  return get(`/v1/sealed/deals?${p}`);
}
export function refreshSealedDeals(): Promise<{ job_id: number }> {
  return adminFetch(`/v1/admin/sealed/deals/refresh`, { method: "POST" });
}

export function fetchSealedWatch(): Promise<{ products: SealedWatchRow[]; count: number; last_refresh: string | null; sources: string; suggested?: StrategyTrigger[]; suggested_from?: string }> {
  return get(`/v1/sealed/watch`);
}
export function watchSealed(productId: number, targetCents: number | null = null, note = ""): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/sealed/watch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ product_id: productId, target_cents: targetCents, note }) });
}
export function unwatchSealed(productId: number): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/sealed/watch/${productId}`, { method: "DELETE" });
}
export function refreshSealedWatch(productIds: number[] = []): Promise<{ job_id: number }> {
  return adminFetch(`/v1/admin/sealed/watch/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ product_ids: productIds }) });
}
export function addSealedOffer(o: { product_id: number; retailer: string; url: string; price_cents: number; shipping_cents?: number; note?: string }): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/sealed/offers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });
}
export function removeSealedOffer(id: number): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/sealed/offers/${id}`, { method: "DELETE" });
}

// ---- Shops (sealed watchlist sources) ------------------------------------------

export interface RetailShop {
  key: string; name: string; domain: string | null; platform: "shopify" | "tcgplayer"; enabled: boolean; games: string[];
  currency: string; free_ship_min_cents: number | null; ship_cents: number | null; tax_pct: number | null; note: string | null;
  updated_by: string | null; updated_at: string;
}
export function fetchShops(): Promise<{ shops: RetailShop[]; games: string[] }> {
  return get(`/v1/shops`);
}
export function updateShop(key: string, patch: Partial<{ enabled: boolean; name: string; games: string[]; free_ship_min_cents: number; ship_cents: number; tax_pct: number; note: string; clear_free_ship: boolean; clear_ship: boolean; clear_tax: boolean }>): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/shops/${key}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
}
export function addShop(name: string, domain: string, games: string[]): Promise<{ ok: boolean; key: string }> {
  return adminFetch(`/v1/admin/shops`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, domain, games }) });
}

// ---- local game stores (admin only) ----
export interface LocalStore {
  id: number; source: "wizards" | "manual" | string; name: string; address: string | null; website: string | null; distance_mi: number | null;
  platform: string | null; is_premium: boolean; op_games: string[]; site_games?: string[]; priority: number; op_discount: string | null; preorder_note: string | null;
  note: string | null; hidden: boolean; shop_key: string | null; shop_enabled?: boolean; first_seen: string; last_seen: string; updated_at: string;
}
export function fetchLocalStores(): Promise<{ stores: LocalStore[]; last_refresh?: string }> {
  return adminFetch(`/v1/admin/local-stores`);
}
export function updateLocalStore(id: number, patch: Partial<{ priority: number; op_discount: string; preorder_note: string; note: string; hidden: boolean; shop_key: string; op_games: string[] }>): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/local-stores/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
}
export function addLocalStore(f: { name: string; website?: string; address?: string; distance_mi?: number; op_games?: string[] }): Promise<{ ok: boolean; id: number; platform: string }> {
  return adminFetch(`/v1/admin/local-stores`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
}

// ---- big-box store snapshots (admin only) ----
export interface BigBoxItemIn { id: string; name: string; url: string; price: number; text: string }
export interface BigBoxItem {
  sku: string; name: string; url?: string; game?: string; price_cents?: number; regular_cents?: number; stock?: number; stock_text?: string;
  clearance: boolean; open_box: boolean; product_id?: number; product_name?: string; set_name?: string; kind?: string; market_cents?: number;
  msrp_cents?: number; market_from?: "tcgplayer" | "pricecharting"; pricecharting_cents?: number; tcgplayer_product_id?: number; tcgplayer_name?: string;
  tcgplayer_market_cents?: number; tcgplayer_low_cents?: number; vs_market?: number; vs_msrp?: number; prev_price_cents?: number; prev_at?: string; prev_stock?: number; new: boolean; firesale: boolean;
}
export interface BigBoxSnapshot { id: number; retailer: string; store?: string; game?: string; page_url?: string; taken_at: string; prev_taken_at?: string; items: BigBoxItem[] }
export function postBigBoxSnapshot(body: { retailer: string; store: string; page_url: string; items: BigBoxItemIn[] }): Promise<{ ok: boolean; snapshot_id: number; items: number; matched: number; tcgplayer_matched?: number; game: string }> {
  return adminFetch(`/v1/admin/bigbox/snapshots`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
export function rematchBigBox(): Promise<{ ok: boolean; items: number; catalog_matched: number; tcgplayer_matched: number }> {
  return adminFetch(`/v1/admin/bigbox/rematch`, { method: "POST" });
}
export function fetchBigBox(retailer = "microcenter"): Promise<{ snapshots: BigBoxSnapshot[]; method: string }> {
  return adminFetch(`/v1/admin/bigbox?retailer=${retailer}`);
}

// ---- Sealed backtests ------------------------------------------------------------

export type SealedRuleKind = "schedule" | "hype" | "dip" | "portfolio";
export interface SealedRule {
  name?: string;
  rule: SealedRuleKind;
  legs?: SealedRule[]; // portfolio: rules run side by side as one book
  buy_discount?: number; // every buy this much under market (0.2 = 20% off)
  // same count of each, the same money on each buy, or units × the product's MSRP worth on each buy (1 at MSRP, 1.25 at 0.8×)
  sizing?: "units" | "dollars" | "msrp";
  dollars_cents?: number;
  dip_own?: boolean; // dips: only the product's own drops (reprints / waves)
  // dips: after a trigger keep buying (units a cadence): for N months, until back at the pre-dip high, or until out of print
  dip_follow?: "" | "months" | "recovered" | "oop";
  dip_follow_months?: number;
  dip_recover_frac?: number; // recovered: stop this far back from the low to the pre-dip high (0.9 = 90%)
  month_cap_cents?: number; // dips: at most this much a calendar month
  kinds: SealedKind[];
  released_from?: string; // YYYY-MM
  released_to?: string;
  set_class?: "standard" | "special"; // standard = sets with a booster box; special = none printed
  in_print_only?: boolean; // hype: skip sets that look out of print
  // set reception: price / MSRP reception_at months after release (hot ≥ reception_hot, cold < reception_cold); buys only from then on
  reception?: "hot" | "normal" | "cold" | "beat" | "met" | "missed" | "cheap" | "pricey" | "any"; reception_at?: number; reception_hot?: number; reception_cold?: number; reception_split?: number;
  // what the reading is against: msrp (hot / normal / cold), or release: outcome vs expectations, month-N price / release price vs the market (beat / met / missed); release_raw without the market
  reception_basis?: ReceptionBasis;
  demand?: "loved" | "unloved"; demand_at?: number; // chase singles at month N vs the sets released before
  max_msrp_mult?: number; // buy only at or under this many times MSRP
  scale_ups?: { max_msrp_mult: number; units: number }[]; // +units a buy when the price is at or under that multiple of MSRP
  from_oop?: boolean; oop_months?: number; // schedule: start once out of print
  // Standard rotation window: buy only rot_from..rot_to months after the set rotates (negative = before; rot_to -1 = until rotation)
  rot_from?: number | null; rot_to?: number | null;
  hype_units?: number; // hype: a fixed number of units of each pick a month (week cadence: a week)
  hype_least?: boolean; // hype: pick the lowest score (least hyped)
  hype_min_age?: number; // hype: only sets at least this many months old
  buy_from?: string;
  buy_to?: string;
  cadence?: "week" | "month";
  units?: number;
  start_month?: number;
  end_month?: number | null;
  until_oop?: boolean;
  oop_runup?: number;
  dip_pct?: number;
  cooldown_months?: number;
  budget_cents?: number;
  rotation_months?: number;
  hype_by?: "momentum" | "premium" | "newest" | "rising12";
  pick_n?: number;
  exit?: "hold" | "mark" | "all_at" | "target" | "winddown" | "rotation";
  sell_after_rotation?: number; // exit rotation: months after the set rotates out of Standard
  hold_months?: number;
  all_at_months?: number;
  sell_date?: string;
  target_mult?: number;
  target_basis?: "cost" | "msrp";
  max_hold_months?: number;
  wind_start?: number;
  wind_months?: number;
  wind_units?: number;
}
export interface BacktestSale { month: string; units: number; price_cents: number; net_cents: number; why?: string }
export interface BacktestLot {
  product_id: number; set: string; set_name: string; kind: SealedKind; month: string; units: number; cost_cents: number;
  sales?: BacktestSale[]; open_units: number; open_net_cents: number; why?: string; leg?: string;
}
export interface BacktestResult {
  strategy: SealedRule;
  invested_cents: number; value_cents: number; profit_cents: number; multiple: number; irr: number | null;
  benchmark_cents: number; benchmark_irr: number;
  units: number; buys: number; sets: number; open_lots: number; closed_lots: number; closed_multiple?: number;
  win_share: number; worst_drawdown: number; avg_cost_cents: number; first_buy?: string; last_buy?: string;
  sold_units: number; open_units: number; avg_hold_months: number; exits: string;
  by_set: { set: string; set_name: string; release?: string; units: number; invested_cents: number; value_cents: number; multiple: number }[];
  timeline: { month: string; invested_cents: number; returned_cents: number; held_cents: number; benchmark_cents: number }[];
  lots?: BacktestLot[];
  notes?: string[];
}
export interface BacktestSweepRow {
  strategy: SealedRule; invested_cents: number; profit_cents: number; multiple: number; closed_multiple?: number; irr: number | null;
  sets: number; buys: number; open_lots: number; closed_lots: number; win_share: number; worst_drawdown: number;
  units?: number;
}
async function postPublic<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${res.status} ${path}: ${await res.text().catch(() => "")}`);
  return res.json() as Promise<T>;
}
export function runSealedBacktest(strategies: SealedRule[], gross = false, lots = false): Promise<{ results: BacktestResult[]; latest: string; costs: string; method: string }> {
  return postPublic(`/v1/sealed/backtest${gross ? "?gross=1" : ""}`, { strategies, lots });
}
export interface BacktestExitRow {
  strategy: SealedRule; exits: string; invested_cents: number; value_cents: number; profit_cents: number; multiple: number;
  closed_multiple?: number; irr: number | null; vs_sp_cents: number; sold_units: number; open_units: number; avg_hold_months: number;
  win_share: number; worst_drawdown: number;
}
export function sweepSealedExits(strategy: SealedRule, gross = false): Promise<{ rows: BacktestExitRow[]; latest: string; costs: string; method: string }> {
  return postPublic(`/v1/sealed/backtest/exits${gross ? "?gross=1" : ""}`, { strategy });
}
export function sweepSealedBacktest(base: SealedRule, holds: number[], gross = false): Promise<{ rows: BacktestSweepRow[]; latest: string; costs: string; method: string }> {
  return postPublic(`/v1/sealed/backtest/sweep${gross ? "?gross=1" : ""}`, { base, holds });
}

// ---- buying accuracy (acquisitions 1.1) ----
export interface FunnelMonth {
  month: string; bids: number; open: number; won: number; checked_in_hand: number; gradable: number; graded: number; tens: number;
  win_rate?: number; gradable_rate?: number; ten_rate?: number; expected_ten_rate?: number;
}
export interface MissRow { key: string; won?: number; checked?: number; not_gradable: number; missed: number; hidden: number; unclear: number; not_gradable_rate?: number }
export interface EVMonth { month: string; n: number; ev_at_bid_cents: number; ev_after_cents: number; drift?: number; p10_at_bid?: number; p10_after?: number; after_from_check: number }
export interface BidAccuracy {
  months: number; funnel: FunnelMonth[]; not_gradable: MissRow; not_gradable_by_defect: MissRow[]; not_gradable_by_seller: MissRow[]; ev: EVMonth[]; method: string;
}
export function fetchBidAccuracy(months = 12): Promise<BidAccuracy> {
  return adminFetch(`/v1/acquisitions/analytics?months=${months}`);
}

// ---- price vs market on raw bids (won: paid; lost: final) ----
export type BidClass = "grade" | "no_grade" | "unknown";
export interface BidMarketRow {
  listing_id: string; display_key?: string; card_name?: string; set_code?: string; title: string; url?: string; seller?: string;
  result: "won" | "lost"; at: string; price_cents: number; all_in_cents?: number; max_bid_cents?: number;
  market_cents: number; market_from: "board" | "pricecharting"; ratio: number; max_ratio?: number;
  grade_value_cents?: number; grade_ratio?: number; class: BidClass; band: string; p10?: number; in_hand?: string; won_source?: string; no_bid?: boolean;
}
export interface BidMarketCell {
  class: BidClass | "all"; band: string; won: number; lost: number; win_rate?: number;
  won_p25?: number; won_median?: number; won_p75?: number; lost_median?: number; lost_p25?: number;
  clear_median?: number; clear_p75?: number; max_median?: number; grade_median?: number;
}
export interface BidMarket { cells: BidMarketCell[]; rows: BidMarketRow[]; unpriced: number; bands: string[]; method: string }
// ---- won copies after the win: gradable on arrival, grades vs odds at bid ----
export type OutcomeStage = "awaiting" | "gradable" | "not_gradable" | "submitted" | "graded";
export interface OutcomeCopy {
  listing_id: string; display_key?: string; card_name?: string; set_code?: string; title: string; url?: string; seller?: string;
  won_at?: string; paid_cents?: number; raw_market_cents?: number; band?: string; p10_at_bid?: number; gem_rate_at_bid?: number; ev_source?: string;
  stage: OutcomeStage; in_hand?: string; in_hand_at?: string; in_hand_p10?: number; defects?: { type: string; visible_in_listing?: string }[];
  grader?: string; grade?: string; graded_at?: string; days_to_grade?: number; ten?: boolean;
}
export interface OutcomeSummary {
  won: number; received: number; awaiting: number; gradable: number; not_gradable: number; gradable_rate?: number; submitted: number;
  graded: number; psa_graded: number; psa_tens: number; psa_ten_rate?: number; expected_p10?: number; expected_gem_rate?: number;
  brier_p10?: number; brier_gem_rate?: number; median_days_to_grade?: number;
}
export interface CalBucket { bucket: string; n: number; tens: number; actual?: number; mean_p10?: number; mean_gem_rate?: number }
export interface OutcomeBand {
  band: string; won: number; received: number; gradable: number; gradable_rate?: number; psa_graded: number; tens: number;
  ten_rate?: number; expected_p10?: number; expected_gem_rate?: number;
}
export interface AcqOutcomes {
  months: number; summary: OutcomeSummary; calibration: CalBucket[]; by_band: OutcomeBand[]; grades: { grader: string; grade: string; n: number }[];
  copies: OutcomeCopy[]; method: string;
}
export function fetchAcqOutcomes(months = 24): Promise<AcqOutcomes> {
  return adminFetch(`/v1/acquisitions/outcomes?months=${months}`);
}
export function fetchBidMarket(days = 365): Promise<BidMarket> {
  return adminFetch(`/v1/admin/watch-hits/price-vs-market?days=${days}`);
}

// ---- eBay buying account (purchases mark bids won) ----
export interface EbaySyncSummary {
  days: number; purchases: number; matched_bids: number; new_wins: number; no_bid_purchases: number;
  cancelled_orders_skipped: number; marked_lost: number; errors?: string[];
}
export interface EbayAccount {
  connected: boolean; username?: string; refresh_expires_at?: string; connected_at?: string;
  last_sync_at?: string; last_sync_ok_at?: string; last_sync_error?: string | null; last_sync_summary?: EbaySyncSummary; config_error?: string;
}
// ---- eBay API usage ledger ----
export interface EbayUsageRow { purpose: string; api: string; process?: string; calls: number; rate_limited: number; errors: number }
export interface EbayRateLimit { api: string; resource: string; count: number; limit: number; remaining: number; reset: string; time_window_s: number }
export interface EbayUsage {
  last_24h: EbayUsageRow[]; by_day: { day: string; purpose: string; calls: number }[]; hourly: { hour: string; purpose: string; calls: number }[];
  since: string | null; labels: Record<string, string>; note: string; hints: string[]; limits?: EbayRateLimit[]; limits_error?: string;
}
export function fetchEbayUsage(days = 7): Promise<EbayUsage> {
  return adminFetch(`/v1/admin/ebay/usage?days=${days}`);
}

export function fetchEbayAccount(): Promise<EbayAccount> {
  return adminFetch(`/v1/admin/ebay/account`);
}
export function connectEbay(): Promise<{ url: string }> {
  return adminFetch(`/v1/admin/ebay/connect`, { method: "POST" });
}
export function disconnectEbay(): Promise<{ connected: boolean }> {
  return adminFetch(`/v1/admin/ebay/account`, { method: "DELETE" });
}
export function syncEbayPurchases(days = 60): Promise<EbaySyncSummary> {
  return adminFetch(`/v1/admin/ebay/purchases/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days }) });
}

export interface BacktestFamilyBest {
  family: string; label: string; rationale: string; thin: boolean; variants: number; exits: string;
  best: BacktestSweepRow;
  discounts?: { discount: number; irr: number | null; multiple: number }[]; // the best rule with every buy that much under market
  contenders?: BacktestSweepRow[]; // within tol of the best yearly return, most dollars first
}
export interface BacktestKindBest {
  kind: SealedKind; sets: number; full_history: number; families: BacktestFamilyBest[];
  missing_early: { set: string; set_name: string; release: string; first_month: string; missing_months: number }[];
  capacity?: BacktestSweepRow[]; best_irr?: number; tol?: number; // every family's near-best rules, most dollars first
}
export function fetchSealedBacktestBest(gross = false, cls: SetClass = "all", tol = 0.05): Promise<{ kinds: BacktestKindBest[]; latest: string; costs: string; method: string }> {
  const q = new URLSearchParams();
  if (gross) q.set("gross", "1");
  if (cls !== "all") q.set("class", cls);
  if (tol !== 0.05) q.set("tol", String(tol));
  return get(`/v1/sealed/backtest/best${q.size ? `?${q}` : ""}`);
}

// ---- Auction timing: when to put graded copies into the Fanatics Weekly Auction ----
export interface InjectWindow {
  now: string; close_at: string; cutoff_at: string; this_week: boolean; next_close_at: string; note: string;
}
export interface InjStat {
  key: string; label: string; weeks: number; copies: number;
  median: number | null; p25: number | null; p75: number | null; thin?: boolean;
  // each close / its card + grade's usual close vs eBay: the timing effect with the card taken out
  within_weeks: number; within_median: number | null; within_p25: number | null; within_p75: number | null; within_thin?: boolean;
}
export interface InjBreakdown { key: string; label: string; why: string; rows: InjStat[] }
export interface InjTrigger { key: string; rule: string; value: number; basis: string }
export interface InjectAnalytics {
  window: InjectWindow; weeks: number; series: number; observations: number; with_ebay: number;
  overall: InjStat; overall_own: InjStat; elasticity?: number; doubling_effect?: number;
  breakdowns: InjBreakdown[]; triggers: InjTrigger[]; method: string;
}
export interface InjectCandidate {
  item_id?: string; display_key: string; grade_key: string; quantity: number; cost_cents?: number; cert?: string; source?: string;
  name: string; set_code: string; image_url?: string;
  live_copies: number; next_live_copies: number; usual_per_week?: number; weeks_since_surge: number;
  ebay_ref_cents?: number; auction_ref_cents?: number; trend?: number; raw_cents?: number;
  expected_all_in_cents?: number; expected_ratio?: number;
  net_fancash_cents?: number; net_cash_cents?: number; net_ebay_cents?: number; profit_cents?: number;
  signal: "inject" | "wait" | "ebay" | "hold" | "no_data"; reasons: string[]; score: number;
}
export function fetchInjectAnalytics(weeks = 104): Promise<InjectAnalytics> {
  return get(`/v1/fanatics/inject/analytics?weeks=${weeks}`);
}
export function fetchInjectCandidates(): Promise<{ window: InjectWindow; triggers: InjTrigger[]; candidates: InjectCandidate[]; count: number }> {
  return adminFetch(`/v1/admin/fanatics/inject/candidates`);
}

// ---- PCG pricing model (research) and copy values ----
export interface PcgRatio {
  grade: string; label: string; band: string; n: number;
  vs_psa_10: number | null; raw_vs_psa_10: number | null; vs_raw: number | null; p25: number | null; p75: number | null;
  confidence: "none" | "low" | "medium" | "high";
}
export interface PcgGate { grade: string; front_worst: number; front_best?: number; back_worst: number }
export interface PcgModel {
  game: string; sales: number; cards: number; first_sale?: string; ratios: PcgRatio[]; centering_gates: PcgGate[]; notes: string[]; method: string;
  fits?: { grade: string; label: string; n: number; w_raw: number; log_k: number; median_error: number; ratio_error: number; borrowed_w?: boolean }[];
}
export interface PcgOutcomeClass {
  class: "flawless" | "pristine" | "ten" | "below" | "unmeasured";
  label: string; n: number;
  grades: Record<string, number>; shares: Record<string, number>;
  used_on_boards: boolean;
}
export interface PcgOutcomes { classes: PcgOutcomeClass[]; min_n: number; method: string }
export function fetchPcgOutcomes(): Promise<PcgOutcomes> {
  return get(`/v1/analysis/pcg/outcomes`);
}
export function fetchPcgModel(game = "pokemon"): Promise<PcgModel> {
  return get(`/v1/analysis/pcg/model?game=${game}`);
}
export interface PcgGradePrice { grade: string; label: string; cents?: number; basis: string; confidence: string; vs_psa_10?: number; p?: number }
export interface PcgCap { max_grade: string; max_label: string; ten_possible: boolean; front_worst: number; back_worst: number; why: string }
export interface PcgValue {
  item_id?: string; display_key: string; name: string; psa_10_cents?: number; raw_cents?: number;
  grades: PcgGradePrice[]; centering_cap?: PcgCap; odds_source: string; odds_n: number;
  pcg_10_vs_raw?: number; psa_10_vs_raw?: number; fee_cents: number; fee_tier: string;
  ev_cents?: number; gain_vs_raw_cents?: number; best_case_cents?: number; notes: string[];
}
export function pcgValue(game: string, items: { display_key: string; front_lr?: number; front_tb?: number; back_lr?: number; back_tb?: number }[]): Promise<{ items: PcgValue[] }> {
  return adminFetch(`/v1/pricing/pcg-value`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game, items }) });
}

// ---- Sealed plan + buy list ----
export interface BuyLeg { strategy: string; leg: string; units_per_month: number; why?: string; hold_months: number; leg_irr?: number | null; leg_multiple?: number }
export interface BuyLine {
  product_id: number; set_code: string; set_name: string; set_class: string; kind: SealedKind; name: string; pricecharting_url: string;
  age_months: number; price_cents: number; units_per_month: number; units_per_week: number; cost_per_month_cents: number; legs: BuyLeg[];
  projection?: { hold_months: number; buy_month: number; median: number | null; p25: number | null; p75: number | null; annualized: number | null; n: number; basis: string };
  projected_value_cents?: number; leg_irr?: number | null;
}
export interface BuyShare { key: string; label: string; cents: number; share: number; lines: number }
export interface BuyList {
  month: string; lines: BuyLine[]; spend_per_month_cents: number; units_per_month: number;
  projected_value_cents: number; projected_multiple?: number; projected_annual?: number; projected_low_cents: number; projected_high_cents: number;
  blended_leg_irr?: number; by_set: BuyShare[]; by_kind: BuyShare[]; by_class: BuyShare[]; top_set_share: number; effective_sets: number; effective_skus: number;
  strategies: { name: string; spend_per_month_cents: number; irr: number | null; multiple: number; sets: number; buys: number }[]; notes: string[]; method: string;
}
// ---- Standard rotation ----
export interface RotationSet { set_code: string; set_name: string; release?: string; set_class: string; date?: string; status?: "official" | "unverified" | "estimate" | "edited"; mark?: string; source?: string }
export function fetchRotation(): Promise<{ sets: RotationSet[]; sources: string[]; note: string }> {
  return get(`/v1/sealed/rotation`);
}
export function saveRotationEdits(edits: Record<string, { date: string; source?: string }>): Promise<{ sets: RotationSet[]; sources: string[]; note: string }> {
  return adminFetch(`/v1/admin/sealed/rotation`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ edits }) });
}
export interface RotationCell {
  class: "" | "standard" | "special"; window: string; sell_after_rotation: number | null;
  irr: number | null; multiple: number; closed_multiple?: number; invested_cents: number; units: number; sets: number;
  open_share: number; avg_hold_months: number; benchmark_cents: number; value_cents: number;
}
export interface RotationStudy {
  kinds: SealedKind[]; latest: string; all: boolean; windows: { key: string; label: string }[]; sells: number[];
  cells: RotationCell[]; cohorts: { rotation: string; products: number }[]; costs: string; method: string;
  plan: { label: string; sell_after_rotation: number | null; msrp_sizing: boolean; result: RotationCell; rules?: string[] }[];
}
export function fetchRotationStudy(kind: SealedKind, gross = false, all = false): Promise<RotationStudy> {
  const q = new URLSearchParams({ kinds: kind });
  if (gross) q.set("gross", "1");
  if (all) q.set("all", "1");
  return get(`/v1/sealed/backtest/rotation?${q}`);
}

export function fetchSealedPlan(): Promise<{ strategies: SealedRule[]; updated_by?: string }> {
  return adminFetch(`/v1/admin/sealed/plan`);
}
export function saveSealedPlan(strategies: SealedRule[]): Promise<{ strategies: SealedRule[] }> {
  return adminFetch(`/v1/admin/sealed/plan`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ strategies }) });
}
export function sealedBuyList(strategies?: SealedRule[]): Promise<BuyList> {
  return adminFetch(`/v1/admin/sealed/plan/buylist`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ strategies: strategies ?? [] }) });
}

// ---- set reception study ----
export type ReceptionBasis = "msrp" | "release" | "release_raw";
export interface Expectation { release_month: string; release_cents: number; reading_month: string; reading_cents: number; raw: number; market: number; vs_market: number }
export interface ReceptionCell { tier: string; irr: number | null; multiple: number; sets: number; buys: number; profit_cents: number; invested_cents: number; closed_lots: number }
export interface ReceptionStudy {
  kind: SealedKind; class: string; at: number; hot: number; cold: number; latest: string; costs: string; basis: ReceptionBasis;
  tiers: Record<string, number>; unknown: number;
  sets: { set: string; set_name: string; release: string; set_class: string; premium: number; tier: string; now_vs_reading?: number; expectation?: Expectation; msrp_mult?: number }[];
  rows: { label: string; strategy: SealedRule; cells: ReceptionCell[] }[]; method: string;
}
export function fetchReception(kind: string, at: number, hot: number, cold: number, cls: string, gross = false, basis: ReceptionBasis = "msrp"): Promise<ReceptionStudy> {
  const q = new URLSearchParams({ kind, at: String(at), hot: String(hot), cold: String(cold), basis });
  if (cls && cls !== "all") q.set("class", cls);
  if (gross) q.set("gross", "1");
  return get(`/v1/sealed/backtest/reception?${q}`);
}

// ---- set demand + entry price studies ----
export interface DemandSet {
  set: string; set_name: string; release: string; set_class: string; chase?: number; loved?: boolean; premium: number;
  quadrant: string; reception: string; exit_premium_36?: number; latest_premium?: number; reprint_waves: number; printed_months?: number;
}
export interface WhyRow { group: string; sets: number; entry_premium?: number; exit_premium_36?: number; gain_36?: number; reprint_waves?: number; printed_months?: number; still_printing: number }
export interface DemandStudy {
  kind: SealedKind; at: number; split: number; latest: string; quadrants: Record<string, number>; sets: DemandSet[]; why: WhyRow[];
  rows: { label: string; strategy: SealedRule; cells: { quadrant: string; irr: number | null; multiple: number; sets: number; buys: number; profit_cents: number }[] }[];
  method: string;
}
export function fetchDemandStudy(kind: string, at: number, split: number, cls: string, gross = false): Promise<DemandStudy> {
  const q = new URLSearchParams({ kind, at: String(at), split: String(split) });
  if (cls && cls !== "all") q.set("class", cls);
  if (gross) q.set("gross", "1");
  return get(`/v1/sealed/backtest/demand?${q}`);
}
export interface EntryStat { bucket: string; status: "in_print" | "out_of_print" | "all"; buys: number; sets: number; median_yearly?: number; p25?: number; p75?: number; up_share?: number; median_price_cents?: number }
export function fetchEntryStudy(kind: string, hold: number, cls: string, gross = false): Promise<{ kind: SealedKind; hold: number; latest: string; rows: EntryStat[]; method: string }> {
  const q = new URLSearchParams({ kind, hold: String(hold) });
  if (cls && cls !== "all") q.set("class", cls);
  if (gross) q.set("gross", "1");
  return get(`/v1/sealed/backtest/entry?${q}`);
}
// ---- fresh prices for the copies being expedited ----
export interface PriceRefreshQueued { cards: number; queued: number; skipped_recent: number; job_ids?: number[]; error?: string }
export interface PriceFreshness { display_key: string; fanatics_at?: string; ebay_at?: string; last_sale_at?: string; stale: boolean; refreshing: boolean }
export function refreshPrices(listings: { source: string; listing_id: string }[]): Promise<PriceRefreshQueued> {
  return adminFetch(`/v1/admin/prices/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ listings }) });
}
export function fetchPriceFreshness(listings: { source: string; listing_id: string }[]): Promise<{ cards: PriceFreshness[]; count: number; stale: number; refreshing: number }> {
  return adminFetch(`/v1/admin/prices/freshness`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ listings }) });
}
// "prices refreshing for N cards" for an expedite's message
export const pricesNote = (p?: PriceRefreshQueued) =>
  !p ? "" : p.error ? ` · prices: couldn't queue a refresh` : p.queued ? ` · fresh prices for ${p.queued} card${p.queued === 1 ? "" : "s"} on the way` : p.cards ? ` · prices refreshed in the last 6h` : "";

// ---- forecast skill (the blended price model's backtest) ----------------------
export interface FcScore { member: string; n: number; bias_pct: number; median_abs_error_pct: number; skill_vs_flat: number | null; direction_right?: number }
export interface FcRow { grade: string; horizon_months: number; age_months: string; group: string; cases: number; cards: number; sets: number; actual_median_pct: number; scores: FcScore[]; blend_weights?: { member: string; weight: number }[] }
export interface ForecastSkill { built_at: string; members: { name: string; about: string }[]; rows: FcRow[] | null; method: string }
export function fetchForecastSkill(q: { grade?: string; group?: string; horizon?: number } = {}): Promise<ForecastSkill> {
  const p = new URLSearchParams();
  if (q.grade) p.set("grade", q.grade);
  if (q.group) p.set("group", q.group);
  if (q.horizon) p.set("horizon", String(q.horizon));
  return get(`/v1/analysis/forecast-skill?${p}`);
}

// ---- per-card centering bands (the pre-grader's, via the tracker) ----
export interface CenteringBand { ok_max: number; noticed_max: number; level: "card" | "set_rarity" | "set" | "era" | "all"; label?: string; n: number; n_top: number }
export type BandAxis = "front_lr" | "front_tb" | "back_lr" | "back_tb";
export type BandTarget = "psa_10" | "cgc_10_or_better" | "cgc_pristine";
export type CardBands = Partial<Record<BandTarget, Partial<Record<BandAxis, CenteringBand>>>>;
export function fetchCenteringBands(displayKeys: string[]): Promise<{ bands: Record<string, CardBands>; defaults?: CardBands | null; error?: string }> {
  return postPublic(`/v1/centering/bands`, { display_keys: displayKeys });
}

// ---- graded pack EV ----
export interface PackEVCard {
  card_id: string; display_key: string; name: string; number: string; tier: string; packs_per_copy: number; packs_estimated?: boolean;
  raw_cents?: number; raw_net_cents: number; psa_net_cents?: number; cgc_net_cents?: number; psa_gem_rate?: number; cgc_gem_rate?: number;
  action: "grade_psa" | "grade_cgc" | "raw"; value_cents: number; per_pack_cents: number; raw_per_pack_cents: number;
}
export interface PackEVTier { tier: string; cards: number; cards_worth_grading: number; raw_per_pack_cents: number; per_pack_cents: number }
export interface PackEVProduct {
  product_id: number; name: string; kind: string; packs: number; market_cents?: number; msrp_cents?: number;
  raw_ev_cents: number; net_raw_ev_cents: number; graded_ev_cents: number; graded_vs_market?: number;
}
export interface PackEV {
  set: string; set_name: string; raw_per_pack_cents: number; net_raw_per_pack_cents: number; graded_per_pack_cents: number; grading_uplift?: number;
  tiers: PackEVTier[]; products: PackEVProduct[]; cards: PackEVCard[]; cards_no_price: number; method: string; computed_at: string;
}
export function fetchPackEV(set: string): Promise<PackEV> {
  return get(`/v1/analysis/pack-ev?set=${encodeURIComponent(set)}`);
}

// ---- COMC payouts (results of COMC's eBay auctions + fee model) -------------

export interface BlowoutTier { credit_cents: number; cert_cents: number }

export interface ComcFees {
  seller: string;
  intake_raw_cents: number;
  intake_graded_cents: number;
  auction_credit_pct: number;
  auction_credit_min_cents: number;
  cash_auction_pct: number;
  cash_auction_flat_cents: number;
  cash_auction_high_cents: number;
  cash_auction_high_pct: number;
  fixed_price_pct: number;
  cash_out_pct: number;
  cash_out_small_fee_cents: number;
  cash_out_small_under_cents: number;
  blowout_tiers: BlowoutTier[];
  blowout_tier: number;
  storage_free_months: number;
  storage_cents_per_month: number;
  source?: string;
}

export interface ComcCell {
  key: string;
  n: number;
  approx: number;
  cards: number;
  median_market_cents: number;
  median_hammer_cents: number;
  hammer_p25: number;
  hammer_median: number;
  hammer_p75: number;
  credit_median: number;
  cash_median: number;
  cash_auction_share: number;
  blowout_median?: number;
  negative_share: number;
}

export interface ComcCardRow { display_key: string; name: string; grade: string; n: number; median_market_cents: number; hammer_median: number; credit_median: number }

export interface ComcReport {
  generated_at: string;
  days: number;
  fees: ComcFees;
  no_market: number;
  kinds: Record<"raw" | "graded", { overall: ComcCell; bands: ComcCell[]; cards: ComcCardRow[] | null }>;
  notes: string[];
}

export function fetchComcReport(days = 180): Promise<ComcReport> {
  return get(`/v1/analysis/comc?days=${days}`);
}

export function putComcFees(f: ComcFees): Promise<ComcFees> {
  return adminFetch("/v1/admin/comc-fees", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
}

/** what a consignor keeps from one sale (cents), mirroring the backend:
 * fee = the auction fee (with its minimum) or, for a comc.com fixed-price
 * sale, the fixed-price fee; minus processing */
export function comcPayout(f: ComcFees, saleCents: number, graded: boolean, route: "auction" | "fixed" = "auction") {
  const intake = graded ? f.intake_graded_cents : f.intake_raw_cents;
  const fee = route === "fixed" ? Math.round(saleCents * f.fixed_price_pct) : Math.max(Math.round(saleCents * f.auction_credit_pct), f.auction_credit_min_cents);
  const credit = saleCents - fee - intake;
  const cashViaCredit = Math.round(credit * (1 - f.cash_out_pct)) - (credit < f.cash_out_small_under_cents ? f.cash_out_small_fee_cents : 0);
  const cashAuction = saleCents >= f.cash_auction_high_cents
    ? Math.round(saleCents * f.cash_auction_high_pct) - intake
    : Math.round(saleCents * f.cash_auction_pct) - f.cash_auction_flat_cents - intake;
  const tier = f.blowout_tiers?.[f.blowout_tier];
  const blowout = tier ? Math.round((credit * tier.cert_cents) / tier.credit_cents) : null;
  return { fee, intake, credit, cashViaCredit, cashAuction, blowout };
}

// ---- Hunting: watchlist cards being actively hunted (any game) ----

export interface HuntingCard {
  display_key: string;
  name: string;
  game: string;
  set_code: string;
  printed_number: string;
  image_url?: string;
  raw_cents: number | null; // TCGplayer, else eBay raw median, else PriceCharting
  raw_source?: "tcgplayer" | "ebay" | "pricecharting";
  psa10_cents: number | null;
  live: number;
  gradable: number; // raw eBay copies with 2+ photos
  checked: number; // sent to the pre-grader
  auctions: number;
  ending_24h: number;
}

export interface HuntingCopy {
  source: string;
  listing_id: string;
  marketplace: string;
  grade_key: string;
  price_cents: number;
  shipping_cents: number;
  bid_count: number | null;
  ends_at: string | null;
  title: string | null;
  url: string | null;
  image_url: string | null;
  image_count: number;
  seller: string | null;
  first_seen_at: string;
  display_key: string;
  vs_raw?: number; // all-in ÷ raw market
  review?: HitReview;
  grade_odds?: GradeOdds;
}

export interface HuntingBoard {
  cards: HuntingCard[];
  copies: HuntingCopy[];
  passed: number;
  graded: boolean;
  truncated: boolean;
}

export function fetchHunting(graded = false): Promise<HuntingBoard> {
  return boardFetch(`/v1/admin/watchlist/hunting${graded ? "?graded=1" : ""}`);
}

// Scan eBay now: these hunted cards' live Buy Nows and auctions, searched
// every way (name, number as printed, champion + number). Up to 10 cards.
export interface HuntScanResult {
  cards: number;
  buy_now: { searched: number; listings: number; ended: number; stopped_by: string };
  auctions: { searched: number; auctions: number; ended: number; stopped_by: string };
}
export function scanHunting(displayKeys: string[]): Promise<HuntScanResult> {
  return adminFetch(`/v1/admin/watchlist/hunting/scan`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ display_keys: displayKeys }),
  });
}
// Hunt a card by its TCGplayer link: the product's card joins the hunting
// list and its listings with photos are read now (then every 4 hours); each
// one is pre-graded as one copy from its first two photos.
export interface HuntTCGplayerResult {
  display_key: string; name: string; product_id: string; hunting: boolean;
  tcgplayer: { products: number; listings: number; new: number; ended: number };
  scan_error?: string;
}
export function huntTCGplayer(url: string): Promise<HuntTCGplayerResult> {
  return adminFetch(`/v1/admin/watchlist/hunting/tcgplayer`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }),
  });
}
export async function setHunting(displayKeys: string[], hunting: boolean): Promise<{ updated: number }> {
  const r = await adminFetch<{ updated: number }>(`/v1/admin/watchlist/hunting`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ display_keys: displayKeys, hunting }),
  });
  for (const k of displayKeys) {
    if (hunting) recordEdit({ kind: "star", key: k, on: true });
    recordEdit({ kind: "hunt", key: k, on: hunting });
  }
  return r;
}

// Grade later: the figures behind projection_gradable (cents at the end of
// the hold unless named otherwise).
export interface GradeLater {
  years: number;
  yearly: number;
  then: "grade" | "sell_raw";
  cost_cents: number; // paid today: raw x (1 + sourcing)
  ten_then_cents: number;
  raw_then_cents: number;
  value_cents: number;
  graded_cents: number;
  sold_raw_cents: number;
  ten_growth: number;
  raw_growth: number;
}

// Refresh a set's PriceCharting prices now: read its PriceCharting page
// (no text) or a pasted copy of its table. save false: a preview.
export interface PCRefreshRow {
  display_key: string; name: string; number: string; pc_name: string; url?: string;
  raw_cents?: number; psa9_cents?: number; psa10_cents?: number;
  old_raw_cents?: number; old_psa9_cents?: number; old_psa10_cents?: number; old_as_of?: string;
}
export interface PCRefreshResult {
  set_code: string; source: "pricecharting" | "paste"; page_url?: string; products: number;
  matched: PCRefreshRow[]; unmatched: string[]; variants_skipped: number; cards: number; missing: string[];
  saved: boolean; written?: number; week: string;
}
export function refreshPriceCharting(code: string, opts: { game?: string; text?: string; save: boolean }): Promise<PCRefreshResult> {
  return adminFetch(`/v1/admin/sets/${encodeURIComponent(code)}/pricecharting-refresh`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ game: opts.game ?? "pokemon", text: opts.text ?? "", save: opts.save }),
  });
}

// ---- Pop tables pasted by hand ------------------------------------------------
// A set's pop table copied from a page open in your browser (PSA's pop
// report, PokeInvest, ...) → stored as the set's gem rates. save false: preview.
export interface PastePopRow {
  line: number; text: string; name: string; number: string; total: number; tens: number;
  nine?: number; nine_five?: number; pristine?: number;
}
export interface PastePopMatch extends PastePopRow {
  display_key: string; catalog_name: string; stored_total?: number; stored_tens?: number; stored_week?: string;
}
export interface PastePopResult {
  game: string; set_code: string; grader: "psa" | "cgc"; week: string; as_of: string; catalog_cards: number;
  matched: PastePopMatch[] | null;
  unmatched: (PastePopRow & { why: string; candidates?: { display_key: string; name: string; number: string }[] })[] | null;
  skipped_lines: string[] | null; skipped_count?: number; smaller_than_stored: number; saved: boolean; rows_written?: number;
}
export function pastePop(body: { game: string; set_code: string; grader?: "psa" | "cgc"; as_of?: string; source_url?: string; text: string; save: boolean }): Promise<PastePopResult> {
  return adminFetch(`/v1/admin/graded/paste-pop`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

// ---- Watchlist manager (Tools): rules, audits, suggestions ----
export interface WatchRule {
  rarities: string[]; // empty = any
  min_score: number; // 0-100; 50 = yellow, 70 = green
  score_by: "best" | "psa" | "cgc";
  min_raw_cents: number;
  max_raw_cents: number;
  targets?: string[]; // watch list: raw_grade, raw_invest, psa_10, cgc_10
  regrade_max_ratio?: number; // watch list: PSA 9s when PSA 9 <= raw x this; 0 = never
  enabled: boolean;
  guidance: string;
}
export interface StoredWatchRule { id: number; game: string; list: "watch" | "hunt"; scope: string; rule: WatchRule; default?: boolean; updated_by?: string; updated_at?: string }
export interface WatchRulesResult { game: string; rules: StoredWatchRule[]; rarities: { name: string; cards: number }[]; targets: Record<string, string> }
export function fetchWatchRules(): Promise<WatchRulesResult> {
  return adminFetch("/v1/admin/watch-rules");
}
export function saveWatchRule(list: "watch" | "hunt", scope: string, rule: WatchRule): Promise<{ id: number }> {
  return adminFetch("/v1/admin/watch-rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game: "pokemon", list, scope, rule }) });
}
export function deleteWatchRule(id: number): Promise<{ deleted: number }> {
  return adminFetch(`/v1/admin/watch-rules/${id}`, { method: "DELETE" });
}
export interface WatchSnap {
  rarity: string; raw_cents?: number; psa9_cents?: number; psa10_cents?: number;
  score_grade_psa?: number; score_grade_cgc?: number; targets?: string[]; watched: boolean; hunting: boolean;
}
// A watch-audit suggestion (Tools › Watchlist manager); not the weekly
// WatchSuggestion above.
export interface WatchAuditSuggestion {
  id: number; audit_id: number; display_key: string; name: string; number: string; set_code: string; set_name: string; image_url?: string;
  list: "watch" | "hunt"; action: "add" | "remove" | "add_target" | "remove_target" | "hunt" | "unhunt"; target?: string; reason: string;
  snapshot: WatchSnap; ai_verdict?: "agree" | "disagree" | "unsure"; ai_reason?: string;
  status: "pending" | "accepted" | "rejected" | "superseded"; note?: string; decided_at?: string;
  prior?: { status: string; note?: string; decided_at?: string; snapshot: WatchSnap };
  created_at: string;
}
export interface WatchAuditRun {
  id: number; set_codes: string[]; counts: Record<string, number>; ai_summary?: string; ai_model?: string; ai_done_at?: string;
  ai_state: "none" | "queued" | "running" | "done" | "failed"; ai_error?: string; created_by?: string; created_at: string;
}
export function fetchWatchAudit(status: "pending" | "decided" | "all" = "pending", set = ""): Promise<{ suggestions: WatchAuditSuggestion[]; audits: WatchAuditRun[] }> {
  const q = new URLSearchParams({ status });
  if (set) q.set("set", set);
  return adminFetch(`/v1/admin/watch-audit?${q}`);
}
export function runWatchAudit(opts: { set_codes?: string[]; watched_sets?: boolean; ai: boolean }): Promise<{ audit: { id: number; counts: Record<string, number>; ai_job_id?: number }; ai_error?: string }> {
  return adminFetch("/v1/admin/watch-audit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game: "pokemon", ...opts }) });
}
export function decideWatchSuggestions(ids: number[], decision: "accept" | "reject", note: string): Promise<{ decided: number; status: string; skipped: number }> {
  return adminFetch("/v1/admin/watch-audit/decide", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, decision, note }) });
}

// ---- Sell avenues (Settings): every place to sell and its fees ----
export type AvenueCategory = "raw" | "graded" | "sealed";
export interface AvenueTier { up_to_cents?: number; payout_pct: number; flat_cents?: number }
export interface AvenueTerms {
  accepts: boolean; tiers: AvenueTier[]; buyer_premium_pct?: number; fee_cap_cents?: number;
  processing_pct?: number; processing_cents?: number; processing_small_cents?: number; small_order_max_cents?: number;
  shipping_charged_cents?: number; envelope_cents?: number; envelope_max_cents?: number; tracked_cents?: number;
  listing_fee_cents?: number; unsold_fee_cents?: number; unsold_outcome?: "" | "returned" | "kept" | "relisted"; surcharge_cents?: number;
  ship_in_cents?: number; items_per_shipment?: number; payout_method?: "" | "cash" | "credit"; cash_out_pct?: number;
  realized_pct?: number; use_realized?: boolean; min_item_cents?: number; days_to_cash?: number; notes?: string;
}
export interface SellAvenue {
  key: string; name: string; kind: "consigner" | "marketplace" | "auction_house" | "trade" | "buylist"; format: "auction" | "fixed" | "both";
  status: "active" | "investigate" | "off"; ebay_seller?: string; website?: string; source?: string; checked_on?: string; verified: boolean;
  investigate?: string; capture_channel?: string; terms: Partial<Record<AvenueCategory, AvenueTerms>>; seeded?: boolean; updated_by?: string; updated_at?: string;
}
export interface AvenueBreakdown {
  sale_cents: number; net_cents: number; net_cash_cents?: number; pct_of_sale: number; cash_pct_of_sale?: number;
  lines: { label: string; cents: number }[]; if_unsold?: { label: string; cents: number }[]; notes?: string[];
}
// Capture: sale ÷ market, measured per avenue channel and market band.
export interface CaptureUse { ratio: number; lo: number; hi: number; n: number; band?: string; source: "band" | "channel" | "peers" | "assumed" | "none"; channel?: string }
export interface MarketBreakdown extends AvenueBreakdown {
  market_cents: number; capture: CaptureUse; net_lo_cents: number; net_hi_cents: number; net_pct_of_market: number; cash_pct_of_market?: number;
}
export interface CaptureCell { band: string; label: string; n: number; p25: number; p50: number; p75: number }
export interface AvenueCapture { channel: string; cells: CaptureCell[] }
export interface SellAvenueOut extends SellAvenue {
  examples: Partial<Record<AvenueCategory, AvenueBreakdown[]>>; market_examples?: Partial<Record<AvenueCategory, MarketBreakdown[]>>;
  capture?: Partial<Record<AvenueCategory, AvenueCapture>>; capture_channel_used?: string;
}
export interface SellExpectItem { item_id: string; display_key?: string; category?: AvenueCategory; grade_key?: string; market_cents?: number; quantity?: number }
export interface SellOption {
  avenue: string; name: string; kind: string; bin: string; capture: CaptureUse; sale_cents: number; net_cents: number; net_cash_cents: number;
  net_lo_cents: number; net_hi_cents: number; net_pct_of_market: number; payout_method?: string; days_to_cash?: number; terms_verified: boolean; notes?: string[];
}
export interface SellExpectation {
  item_id: string; display_key?: string; name?: string; category: AvenueCategory; grade_key?: string; quantity: number; market_cents?: number;
  market_source?: string; bin: "bulk" | "store" | "consign" | "list" | "trade" | "unknown"; avenue?: string; expected_net_cents?: number;
  reason: string; options: SellOption[]; error?: string;
}
export function sellExpectation(body: { items: SellExpectItem[]; bulk_below_cents?: number; min_net_cents?: number; credit_at_face?: boolean; allow_trade?: boolean; top?: number }):
  Promise<{ items: SellExpectation[]; bins: Record<string, { items: number; quantity: number; expected_net_cents: number }> }> {
  return adminFetch("/v1/pricing/sell-expectation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
export type CaptureGrade = "" | "psa-10" | "psa-9" | "cgc-10" | "cgc-10-pristine" | "other";
export function fetchSellAvenues(): Promise<{ avenues: SellAvenueOut[]; categories: AvenueCategory[]; example_prices: number[]; capture_method?: string; capture_at?: string }> {
  return adminFetch("/v1/admin/sell-avenues");
}
export function saveSellAvenue(a: SellAvenue): Promise<SellAvenueOut> {
  return adminFetch(`/v1/admin/sell-avenues/${encodeURIComponent(a.key)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(a) });
}
export function deleteSellAvenue(key: string): Promise<{ deleted: number }> {
  return adminFetch(`/v1/admin/sell-avenues/${encodeURIComponent(key)}`, { method: "DELETE" });
}
export function previewSellAvenue(avenue: SellAvenue, category: AvenueCategory, prices: number[]): Promise<{
  breakdowns: AvenueBreakdown[]; market_breakdowns?: MarketBreakdown[]; capture?: AvenueCapture | null; capture_channel_used?: string }> {
  return adminFetch("/v1/admin/sell-avenues/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ avenue, category, prices }) });
}
export function compareSellAvenues(category: AvenueCategory, prices: number[], mode: "market" | "sale" = "market", grade: CaptureGrade = ""): Promise<{
  category: string; mode: "market" | "sale"; prices: number[]; note: string; capture_at?: string;
  avenues: { key: string; name: string; kind: string; verified: boolean; payout_method?: string; capture_channel?: string;
    breakdowns?: AvenueBreakdown[]; market_breakdowns?: MarketBreakdown[] }[] }> {
  return adminFetch(`/v1/admin/sell-avenues/compare?category=${category}&prices=${prices.join(",")}&mode=${mode}${grade ? `&grade=${grade}` : ""}`);
}

// ---- PSA auction vs Buy Now (Sell avenues › PSA auction vs BIN) ----
export interface PsaCompareLine { item_id: string; display_key: string; grade_key: string; market_cents?: number }
export interface PsaHistory {
  auction_sales: number; auction_approx: number; auction_median_pct?: number;
  bin_sales: number; bin_median_pct?: number; bin_median_days_to_sell?: number; bin_days_n: number; ended_no_sale: number;
}
export interface PsaLive {
  partial: boolean; bin: { price_cents: number; ask_pct?: number; days_listed: number; at_least: boolean; url?: string }[];
  bin_copies: number; bin_lowest_cents?: number; bin_median_ask_pct?: number;
  auctions: { bid_cents: number; bids: number; ends_at?: string; url?: string }[];
}
export interface PsaCompareItem {
  item_id: string; display_key?: string; name?: string; grade_key?: string;
  market_cents?: number; market_source?: string; market_as_of?: string;
  auction?: MarketBreakdown; bin?: MarketBreakdown;
  history?: PsaHistory; live?: PsaLive; live_auctions_all?: { tracked: boolean; ebay?: number; fanatics?: number };
  pick?: "auction" | "bin"; diff_cents: number; diff_pct: number; below_ask: boolean; error?: string; reason?: string;
}
export interface PsaTotals {
  auction: { items: number; net_cents: number }; bin: { items: number; net_cents: number };
  all_auction_net_cents: number; all_bin_net_cents: number; errors: number;
}
export interface PsaCompareResponse {
  as_of: string; days: number; premium_pct: number; items: PsaCompareItem[]; totals: PsaTotals;
  store_scan?: StoreScan; limits?: string[]; note?: string; capture_at?: string;
}
export function psaCompare(items: PsaCompareLine[], premium_pct: number): Promise<PsaCompareResponse> {
  return adminFetch("/v1/admin/sell-avenues/psa-compare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items, premium_pct }) });
}

// ---- Outline check: confirm the pre-grader's lines on watchlist listing scans ----
export type OutlineSideName = "front" | "back";
export interface OutlineSide {
  side: OutlineSideName; measurement_id: number; ai: "ok" | "fixed" | "off" | "not_checked";
  engine?: "ok" | "doubts"; doubts?: string[]; // the pre-grader's programmatic checks
  lr?: number; tb?: number; flags?: string[]; editor_url: string;
}
export interface OutlineItem {
  id: number; copy_id: number; display_key: string; name: string; number: string; card_image_url?: string;
  source: string; listing_id: string; title: string; url?: string; price_cents: number; auction: boolean; ends_at?: string;
  hunting: boolean; scanned_at: string; odds_status: string; sides: OutlineSide[]; confirmed: OutlineSideName[]; grid_ok: boolean; editor_url: string;
}
export type OutlineOrder = "newest" | "ending" | "price";
export interface OutlineQueue { items: OutlineItem[]; total: number; one: number; grid: number; order: OutlineOrder; mode: "one" | "grid"; offset: number }
// A board's own listings: the run covers exactly these (watched or not).
export interface OutlineScopeKey { source: string; listing_id: string }
export function fetchOutlineQueue(mode: "one" | "grid", order: OutlineOrder, limit = 50, offset = 0, refresh = false, scope?: OutlineScopeKey[]): Promise<OutlineQueue> {
  if (scope) {
    return adminFetch(`/v1/admin/outline-check/queue`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, order, limit, offset, listings: scope }),
    });
  }
  return adminFetch(`/v1/admin/outline-check/queue?mode=${mode}&order=${order}&limit=${limit}&offset=${offset}${refresh ? "&refresh=1" : ""}`);
}
// An outline run ended: the boards rebuild once, with the confirmed outlines.
export async function outlineRunDone(): Promise<void> {
  await fetch(`${BASE}/v1/admin/outline-check/done`, { method: "POST", headers: await authHeaders() });
}
// The preview's frame for dragging the outline: card mm = px / (h / (card_h + 2·margin)) − margin.
export interface OutlineGeometry {
  side: OutlineSideName; measurement_id: number; status: string;
  inner_mm: { left: number; right: number; top: number; bottom: number } | null;
  card_w_mm: number; card_h_mm: number; margin_mm: number; preview_h_px: number;
  // on the whole listing photo, in its pixels, TL TR BR BL (inner: a 3 mm guess while inner_mm is null)
  outer_quad_px: [number, number][]; inner_quad_px: [number, number][];
  // for the readout's margin of error (#51; optional until the backend has them): mm per pixel of the
  // photo and the engine's confidence in the lines, 0..1 (absent: 1)
  mm_per_px?: number; confidence?: number;
}
export function fetchOutlineGeometry(id: number, side: OutlineSideName): Promise<OutlineGeometry> {
  return adminFetch(`/v1/admin/outline-check/${id}/geometry?side=${side}`);
}
export interface OutlineInnerLines { left: number; right: number; top: number; bottom: number }
export type OutlineAdjustResult = { ok: true; measurement_id: number; warning?: string } | { ok: false; changed: boolean; message: string };
// The quick fix: the card's corners and the inner border's corners (each TL
// TR BR BL), in the preview's card mm, or (frame "photo") on the whole
// listing photo in its pixels. Saved as a person's accepted outline.
export type OutlineFix = { frame: "preview" | "photo"; cut: [number, number][]; inner: [number, number][] };
export async function adjustOutline(id: number, side: OutlineSideName, measurementId: number, fix: OutlineFix): Promise<OutlineAdjustResult> {
  const req = fix.frame === "photo"
    ? { side, measurement_id: measurementId, frame: "photo", cut_px: fix.cut, inner_quad_px: fix.inner }
    : { side, measurement_id: measurementId, cut_mm: fix.cut, inner_quad_mm: fix.inner };
  const res = await fetch(`${BASE}/v1/admin/outline-check/${id}/adjust`, {
    method: "POST", headers: { ...(await authHeaders()), "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, measurement_id: body.measurement_id, warning: body.warning };
  if (res.status === 401) throw new Error("Sign in with Google to do this");
  if (res.status === 409 || res.status === 400) return { ok: false, changed: res.status === 409, message: body.message ?? "refused" };
  throw new Error(`${res.status}: ${body.message ?? "error"}`);
}
// The outline picture as an object URL, kept per scan, side and measurement
// (a new outline is a new measurement, so a fixed side never shows stale).
const outlineURLs = new Map<string, Promise<string>>();
export function outlineImageURL(id: number, side: OutlineSideName, measurementId: number): Promise<string> {
  const key = `${id}|${side}|${measurementId}`;
  let p = outlineURLs.get(key);
  if (!p) {
    p = (async () => {
      const res = await fetch(`${BASE}/v1/admin/outline-check/${id}/outline.png?side=${side}`, { headers: await authHeaders() });
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
      return URL.createObjectURL(await res.blob());
    })();
    p.catch(() => outlineURLs.delete(key));
    outlineURLs.set(key, p);
  }
  return p;
}
// The whole listing photo a side was measured on (for an outline too far
// off for the cropped preview), as an object URL.
const photoURLs = new Map<string, Promise<string>>();
export function outlinePhotoURL(id: number, side: OutlineSideName): Promise<string> {
  const key = `${id}|${side}`;
  let p = photoURLs.get(key);
  if (!p) {
    p = (async () => {
      const res = await fetch(`${BASE}/v1/admin/outline-check/${id}/photo?side=${side}`, { headers: await authHeaders() });
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
      return URL.createObjectURL(await res.blob());
    })();
    p.catch(() => photoURLs.delete(key));
    photoURLs.set(key, p);
  }
  return p;
}
export interface OutlineRefusal { side: OutlineSideName; code: string; reason: string }
export type OutlineValidateResult =
  | { ok: true; validated: { side: OutlineSideName; result: string }[] }
  | { ok: false; sides: OutlineRefusal[]; forceable: boolean; message: string };
export async function validateOutline(id: number, sides: OutlineSideName[], force = false): Promise<OutlineValidateResult> {
  const res = await fetch(`${BASE}/v1/admin/outline-check/${id}/validate`, {
    method: "POST", headers: { ...(await authHeaders()), "Content-Type": "application/json" }, body: JSON.stringify({ sides, force }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, validated: body.validated ?? [] };
  if (res.status === 401) throw new Error("Sign in with Google to do this");
  if (res.status === 409) return { ok: false, sides: body.sides ?? [], forceable: !!body.forceable, message: body.message ?? "refused" };
  throw new Error(`${res.status}: ${body.message ?? "error"}`);
}

// ---- Top-label centering study (FG's 48/52 contender cut) ----
export interface TLSide { lr: number; tb: number; worst: number; outline: "confirmed" | "ok" | "doubted"; doubts?: string[]; err_pp?: number }
export interface TLSubs { centering: number | null; corners: number | null; edges: number | null; surface: number | null }
export interface TLSlab {
  source: string; listing_id: string; url: string; cert?: string; grade_key: string; grader: string; label?: string;
  subgrades?: TLSubs; subgrades_from?: string; groups: string[]; display_key: string; set: string; number: string;
  era: string; design: "bordered" | "full_art"; sale_price_cents?: number; sale_all_in_cents?: number; sold_at?: string; sale_venue?: string;
  image_source: string; front_image: string; back_image: string; front: TLSide | null; back: TLSide | null;
}
export interface TLPct { p25: number; p50: number; p75: number; p90: number }
export interface TLShare { front: number | null; back: number | null; both: number | null; front_lr: number | null; front_tb: number | null; back_lr: number | null; back_tb: number | null }
export interface TLStats {
  group: string; design: string; era: string; n: number; n_front: number; n_back: number; n_confirmed: number;
  front_worst: TLPct | null; back_worst: TLPct | null; within_48_52: TLShare; within_48_5_51_5: TLShare;
}
export interface TLAnswer {
  group: string; design: string; n_front: number; n_back: number; front_needed: number | null; back_needed: number | null;
  front_needed_ci80?: number[]; back_needed_ci80?: number[]; front_verdict: string; back_verdict: string; confidence: string; why: string[];
}
export interface TLBoundary { design: string; side: string; n_centering_10: number; n_centering_9_5: number; cut: number | null; share_10_within: number | null; share_9_5_within: number | null; note?: string }
export interface TLReport {
  version: string; as_of: string; outlines: string; groups: TLStats[]; answers: TLAnswer[]; boundary: TLBoundary[];
  coverage: Record<string, number>; group_titles: Record<string, string>; method: string[];
}
export interface TLGroupCount { group: string; eligible: number; measured: number; limit: number; would_send: number }
export function topLabelCollect(dryRun: boolean): Promise<{ dry_run: boolean; groups: TLGroupCount[]; sending: number; per_click: number; auto_per_day: number }> {
  return adminFetch(`/v1/admin/top-label/collect`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dry_run: dryRun }) });
}
export function fetchTopLabelReport(allOutlines = false): Promise<TLReport> {
  return adminFetch(`/v1/admin/top-label/centering${allOutlines ? "?outlines=all" : ""}`);
}
export function fetchTopLabelQueue(): Promise<{ total: number; slabs: TLSlab[] }> {
  return adminFetch(`/v1/admin/top-label/labels`);
}
export function saveTopLabel(body: { source: string; listing_id: string; label?: string; centering?: number | null; corners?: number | null; edges?: number | null; surface?: number | null; unreadable?: boolean }): Promise<{ ok: boolean }> {
  return adminFetch(`/v1/admin/top-label/labels`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

// ---- AI centering (an on-demand batch job on the pre-grader; the tracker proxies it) ----
export type AICenteringResultMode = "propose" | "apply";
export type AICenteringPrecision = "first_pass" | "precise";
export interface AICenteringOptions {
  skip_confirmed: boolean; skip_past_max_bid: boolean; limit?: number | null;
  result_mode: AICenteringResultMode; precision: AICenteringPrecision;
  /** collectibles-hq#299: copies the photo check would skip that the person includes anyway (this job only) */
  include?: number[];
  /** collectibles-hq#300: this run's token budget (standard tokens per stretch; 0 = off) */
  token_budget_run?: number | null;
  /** collectibles-hq#300: the 20-copy trial (only while there are no token figures) */
  trial?: boolean;
}
// collectibles-hq#300: AI centering's token budgets (standard tokens weighed by model, and the plain total)
export interface AICTokenPair { standard: number; plain: number }
export interface AICSubscription { five_hour_pct?: number | null; seven_day_pct?: number | null; at?: string; stop_5h_pct?: number; stop_7d_pct?: number }
export interface AICTokenEstimate {
  sampled: number; avg_per_copy: AICTokenPair & { usd?: number }; avg_cheapest_quarter: AICTokenPair;
  fit?: number | null; fit_up_to?: number | null;
}
export interface AICTokensPrep {
  decides?: boolean; trial?: boolean; run_budget?: number; day_budget?: number; day_used?: AICTokenPair;
  day_left?: number | null; remaining?: number | null; safety_cap?: number;
  estimate?: AICTokenEstimate | null; trial_offer?: { offered: boolean; copies: number }; subscription?: AICSubscription | null;
}
export interface AICBudgetUse { budget: number; used: AICTokenPair; left?: number | null }
export interface AICModelUse { model: string; jobs: number; standard: number; plain: number; usd?: number }
export interface AICTokenSummary {
  sides: number; copies: number; per_side?: AICTokenPair | null; per_copy?: AICTokenPair | null;
  total?: AICTokenPair & { usd?: number }; by_model?: AICModelUse[]; escalated_sides?: number;
  no_figures_jobs?: number; no_figures_sides?: number; approved?: number; per_approved?: AICTokenPair | null;
}
export interface AICJobTokens {
  trial?: boolean; stretch_started_at?: string; run?: AICBudgetUse; day?: AICBudgetUse;
  safety_cap?: { cap: number; used_today: number }; stopping?: string; subscription?: AICSubscription | null;
  summary?: AICTokenSummary;
}
// collectibles-hq#299: the pre-grader's photo check (a script, no AI) in prepare's answer
export interface AICPhotoCheckEntry {
  copy_id: number; result?: string; reasons?: string[]; included?: boolean;
  source?: string; listing_id?: string; title?: string; // added by the tracker
}
export interface AICPhotoCheckGroup { count: number; would_skip?: boolean; copies: AICPhotoCheckEntry[] }
export interface AICPhotoCheck {
  enabled: boolean; skip: boolean; check_version: string; threshold_stamp: string; copies: number;
  to_run: AICPhotoCheckGroup; without_both_sides: AICPhotoCheckGroup; poor: AICPhotoCheckGroup; not_checked: AICPhotoCheckGroup;
  included: number[]; unavailable: string;
}
/** a copy's photo check, on the photo-inspection status with photo_check=1 (no screen uses it yet) */
export interface PhotoCheckStatus { result: string; reasons: string[]; pairing?: string; check_version?: string; threshold_stamp?: string }
export interface AICenteringBudget { daily_cap: number; used_today: number; left: number; app_used_today?: number; app_cap?: number }
export interface AICenteringItemIn { copy_id: number; side: OutlineSideName; ends_at?: string; source?: string; listing_id?: string }
export interface AICenteringPrep {
  purpose?: string; items?: AICenteringItemIn[]; options?: Record<string, unknown>;
  counts: { copies: number; sides: number; skipped?: Record<string, number> };
  model?: string; escalation_model?: string;
  est_calls: { expected: number; max: number };
  budget: AICenteringBudget; would_exceed: boolean;
  paused?: { purpose: boolean; automatic: boolean };
  apply_enabled?: boolean; token?: string; expires_at?: string;
  photo_check?: AICPhotoCheck;
  tokens?: AICTokensPrep;
}
export interface AICenteringJob {
  id: number; purpose: string; state: "running" | "paused" | "done" | "cancelled"; paused_reason?: string | null;
  options: Record<string, unknown>; started_by: string; started_at: string; finished_at?: string | null;
  counts: Partial<Record<AICenteringState, number>>; total: number; calls: number; cost_usd: number;
  automatic_paused?: boolean; purpose_paused?: boolean;
  tokens?: AICJobTokens;
}
export interface AICenteringStatus {
  purpose_mode: "run" | "paused" | string; automatic_paused: boolean; apply_enabled: boolean;
  budget: { daily_cap: number; used_today: number; left: number }; error?: string;
}
type Quad = [number, number][];
export interface AICenteringReviewItem {
  item_id: number; job_id: number; copy_id: number; side: OutlineSideName; state: AICenteringState; reasons: string[];
  ends_at?: string | null; source?: string | null; listing_id?: string | null; sheets?: string[];
  revision_id: number; revision_status: string;
  old_cut_quad?: Quad | null; new_cut_quad?: Quad | null; old_art_quad?: Quad | null; new_art_quad?: Quad | null;
  centering_before?: { lr?: number; tb?: number } | null; centering_after?: { lr?: number; tb?: number } | null;
  model?: string | null; cost_usd?: number;
  tracker?: { grade_odds_id: number; source: string; listing_id: string; display_key: string; name: string; number: string; title: string; url: string } | null;
}
export type AICenteringFilter = "unreviewed" | "needs_me" | "borderline";

// An error from the AI centering routes, with the pre-grader's or tracker's code.
export class AICenteringError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
async function aicFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}/v1/admin/ai-centering${path}`, {
    ...init, headers: { ...(await authHeaders()), ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = body.code ?? body.error ?? "error";
    throw new AICenteringError(res.status, code, res.status === 401 ? "Sign in with Google to do this" : body.message ?? `${res.status}: ${code}`);
  }
  return body as T;
}
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
export function prepareAICentering(listings: OutlineScopeKey[], options: AICenteringOptions, filterSummary: string): Promise<AICenteringPrep> {
  return aicFetch(`/prepare`, post({ listings, options, filter_summary: filterSummary }));
}
export function startAICentering(prep: AICenteringPrep): Promise<AICenteringJob> {
  return aicFetch(`/jobs`, post({ token: prep.token, items: prep.items, options: prep.options }));
}
export function fetchAICenteringJobs(state = ""): Promise<{ jobs: AICenteringJob[] }> {
  return aicFetch(`/jobs${state ? `?state=${state}` : ""}`);
}
export function fetchAICenteringJob(id: number): Promise<AICenteringJob> {
  return aicFetch(`/jobs/${id}`);
}
export function controlAICenteringJob(id: number, action: "pause" | "resume" | "cancel"): Promise<AICenteringJob> {
  return aicFetch(`/jobs/${id}/${action}`, post({}));
}
export function fetchAICenteringReview(filter: AICenteringFilter, jobId?: number): Promise<{ items: AICenteringReviewItem[]; filter: string }> {
  return aicFetch(`/review?filter=${filter}${jobId ? `&job_id=${jobId}` : ""}`);
}
export function fetchAICenteringStatus(): Promise<AICenteringStatus> {
  return aicFetch(`/status`);
}
export function reviewAIRevision(id: number, action: "approve" | "reject"): Promise<unknown> {
  return aicFetch(`/revisions/${id}/review`, post({ action }));
}
export function restoreAIRevision(id: number, copyId: number): Promise<unknown> {
  return aicFetch(`/revisions/${id}/restore`, post({ copy_id: copyId }));
}
export function bulkApproveAI(jobId: number, dryRun: boolean): Promise<{ count: number; ids: number[]; failed?: Record<string, string> }> {
  return aicFetch(`/revisions/bulk-approve`, post({ job_id: jobId, dry_run: dryRun }));
}
// A measurement sheet as an object URL (the request carries the sign-in).
const sheetURLs = new Map<string, Promise<string>>();
export function aiSheetURL(itemId: number, name: string): Promise<string> {
  const key = `${itemId}|${name}`;
  let p = sheetURLs.get(key);
  if (!p) {
    p = (async () => {
      const res = await fetch(`${BASE}/v1/admin/ai-centering/items/${itemId}/sheet/${encodeURIComponent(name)}`, { headers: await authHeaders() });
      if (!res.ok) throw new Error(`${res.status}`);
      return URL.createObjectURL(await res.blob());
    })();
    p.catch(() => sheetURLs.delete(key));
    sheetURLs.set(key, p);
  }
  return p;
}

// ---- Photo inspection (an on-demand batch job on the pre-grader; the tracker adds its pause and cap) ----
// Results are shown beside the odds only: nothing here feeds odds, EV or max bid.
export type PIVerdict = "skip" | "look_closer" | "cannot_judge" | "no_red_flags";
export type PIDecision = "pass" | "keep_bidding";
export interface PIListingStatus {
  copy_id: number; inspection_id?: number; final_verdict?: PIVerdict | null; headline?: string | null;
  created_at?: string; current?: boolean; decision?: PIDecision | string | null;
  photo_check?: PhotoCheckStatus; // only when asked with photo_check=1 (collectibles-hq#299)
}
export interface PISettings {
  paused: boolean; daily_cap: number; used_today?: number | null; left?: number | null;
  updated_at?: string | null; updated_by?: string;
  pregrader?: { mode: "run" | "paused" | string; daily_cap: number; used_today: number; left: number; app_cap: number; app_used_today: number };
  avg_tokens?: number | null; default_tokens?: number; model?: string; error?: string;
}
export interface PIOptions { include_manual_centering: boolean; rerun: boolean }
export interface PIPrep {
  token?: string; expires_at?: string; items?: unknown[]; options?: Record<string, unknown>;
  counts: { copies: number; sides?: number; skipped?: Record<string, number> };
  tracker?: { daily_cap: number; used_today: number; left: number };
  estimate?: { tokens_per_copy: number; copies: number; tokens: number; is_default: boolean };
  budget?: { daily_cap: number; used_today: number; left: number; app_used_today?: number; app_cap?: number };
  paused?: { purpose: boolean; automatic?: boolean }; model?: string;
}
export type PIItemState = "queued" | "running" | "done" | "skipped" | "failed" | "cancelled";
export interface PIJob {
  id: number; purpose: string; state: "running" | "paused" | "done" | "cancelled"; paused_reason?: string | null;
  options: Record<string, unknown>; started_by: string; started_at: string; finished_at?: string | null;
  counts: Partial<Record<PIItemState | string, number>>; total: number; calls: number; cost_usd: number;
}
export interface PIItem {
  id: number; job_id: number; copy_id: number; state: PIItemState | string; reasons: string[] | null;
  ends_at?: string | null; source?: string | null; listing_id?: string | null;
}
export interface PIFinding {
  side: "front" | "back"; location: string; type: string; severity: "minor" | "major"; confidence: "low" | "medium" | "high";
  seen?: string; could_be?: string | null; other_side?: string; tile_id?: string; box?: [number, number, number, number];
}
export interface PIRawOutput {
  verdict: PIVerdict; headline: string; findings: PIFinding[]; unreadable: { location: string; why: string }[]; look_at_first: string[];
}
export interface PITile {
  id: string; side: "front" | "back" | "peer"; kind: string; position: string; w: number; h: number;
  sheet?: string; x?: number; y?: number; scale_px_per_mm?: number; downscaled?: boolean; peer_copy_id?: number;
}
export interface PICornerMeasure { inward_mm?: number | null; angle_deg?: number | null; unreadable?: boolean; why?: string; confidence?: string; peers?: number }
export interface PIFeedback {
  id: number; inspection_id: number; kind: "finding" | "missed" | "decision" | "outcome" | "grade" | string; finding_index?: number | null;
  label?: string | null; position?: Record<string, unknown> | null; note?: string | null; value?: { grader?: string; grade?: number | string } | null;
  created_by: string; created_at: string;
}
export interface PIInspection {
  id: number; copy_id: number; job_id?: number | null; status: "ok" | "failed" | "cannot_judge"; final_verdict?: PIVerdict | null;
  model_verdict?: PIVerdict | null; headline?: string | null; verdict_reasons?: string[]; rederived?: boolean; model?: string | null;
  px_per_mm?: Record<string, number> | null; raw_output?: PIRawOutput | null; tiles?: PITile[] | null; not_sent?: string[] | null;
  measurements?: { sides?: { back?: Record<string, PICornerMeasure> }; resolution_too_low?: boolean; typical_peer?: Record<string, number> } | null;
  reason?: string | null; tokens_in?: number | null; tokens_out?: number | null; cost_usd?: number | null; started_by?: string | null;
  forced?: boolean; created_at: string; current?: boolean; feedback?: PIFeedback[];
}
export interface PICopyReport { current: PIInspection | null; history: PIInspection[]; feedback: PIFeedback[] }
export interface PIFeedbackIn {
  kind: "finding" | "missed" | "decision" | "outcome" | "grade"; finding_index?: number; label?: string;
  position?: { side?: "front" | "back"; tile?: string; x: number; y: number }; note?: string; value?: { grader: string; grade: number | string };
}

// An error from the photo-inspection routes, with the tracker's or pre-grader's code.
export class PIError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
async function piFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}/v1/admin/photo-inspection${path}`, {
    ...init, headers: { ...(await authHeaders()), ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = body.code ?? body.error ?? "error";
    throw new PIError(res.status, code, res.status === 401 ? "Sign in with Google to do this" : body.message ?? `${res.status}: ${code}`);
  }
  return body as T;
}
export function fetchPIStatus(listings: OutlineScopeKey[]): Promise<{ listings: Record<string, PIListingStatus> }> {
  return piFetch(`/status?listings=${encodeURIComponent(listings.map((l) => `${l.source || "ebay"}:${l.listing_id}`).join(","))}`);
}
export function fetchPISettings(): Promise<PISettings> {
  return piFetch(`/settings`);
}
export function savePISettings(body: { paused?: boolean; daily_cap?: number }): Promise<{ paused: boolean; daily_cap: number }> {
  return piFetch(`/settings`, { method: "PUT", body: JSON.stringify(body) });
}
export function preparePI(listings: OutlineScopeKey[], options: PIOptions, filterSummary: string): Promise<PIPrep> {
  return piFetch(`/prepare`, post({ listings, options, filter_summary: filterSummary }));
}
// the options go back exactly as prepare answered them (the token binds them)
export function startPI(prep: PIPrep): Promise<PIJob> {
  return piFetch(`/jobs`, post({ token: prep.token, items: prep.items, options: prep.options }));
}
export function fetchPIJobs(state = ""): Promise<{ jobs: PIJob[] }> {
  return piFetch(`/jobs${state ? `?state=${state}` : ""}`);
}
export function fetchPIJob(id: number): Promise<PIJob> {
  return piFetch(`/jobs/${id}`);
}
export function fetchPIJobItems(id: number): Promise<{ items: PIItem[] }> {
  return piFetch(`/jobs/${id}/items`);
}
export function cancelPIJob(id: number): Promise<PIJob> {
  return piFetch(`/jobs/${id}/cancel`, post({}));
}
export function fetchPICopy(copyId: number): Promise<PICopyReport> {
  return piFetch(`/copies/${copyId}`);
}
export function postPIFeedback(inspectionId: number, body: PIFeedbackIn): Promise<PIFeedback> {
  return piFetch(`/inspections/${inspectionId}/feedback`, post(body));
}
// An inspection's sheet as an object URL (the request carries the sign-in).
const piFileURLs = new Map<string, Promise<string>>();
export function piFileURL(inspectionId: number, name: string): Promise<string> {
  const key = `${inspectionId}|${name}`;
  let p = piFileURLs.get(key);
  if (!p) {
    p = (async () => {
      const res = await fetch(`${BASE}/v1/admin/photo-inspection/inspections/${inspectionId}/file/${encodeURIComponent(name)}`, { headers: await authHeaders() });
      if (!res.ok) throw new Error(`${res.status}`);
      return URL.createObjectURL(await res.blob());
    })();
    p.catch(() => piFileURLs.delete(key));
    piFileURLs.set(key, p);
  }
  return p;
}

// ---- Profit per graded copy and suggested S/A/B/C tiers (collectibles-hq#53) ----
// Suggestions only: Phil's own tier is never changed. Every field is optional
// until the backend that adds them is deployed.

export interface TierRule {
  min_profit_cents: number;
  min_return: number;
  min_confidence?: "" | "high" | "medium" | "low";
  min_graded?: number;
  min_chance: number;
}

export interface GradeProfitRules {
  reject_rate: number;
  screen_lift: number;
  chance_cap: number;
  prior_weight: number;
  ship_default_cents: number;
  stress_pct: number;
  pay_up_min_return: number;
  pay_up_max_pct: number;
  combined_only_under_cents: number;
  down_one_over_cents: number;
  big_ticket_over_cents: number;
  small_sample_under: number;
  weekly_sale_weeks: number;
  tier_s: TierRule;
  tier_a: TierRule;
  tier_b: TierRule;
  tier_c: TierRule;
  cash_graded_avenue: string;
  cash_raw_avenue: string;
  fancash_graded_avenue: string;
  fancash_raw_avenue: string;
  // Return on cash (#305); optional until the backend ships them.
  selling_days?: number; // from graded to paid, 0 to 90
  billed_when?: BilledWhen;
  roc_min_profit_cents?: number; // the return-on-cash sort keeps cards at or above this profit
  thin_sales_under?: number; // fewer 10 sales in 90 days: thin data
  tier_s_cash?: SCashRule;
}

export type Billed = "sent" | "graded";
export interface BilledWhen { psa_direct: Billed; psa_fanatics: Billed; cgc_direct: Billed; cgc_fanatics: Billed }

// "S: works my cash" (ships off: previews only).
export interface SCashRule {
  on: boolean;
  min_profit_cents: number;
  min_return_on_cash: number;
  min_chance: number;
  min_graded: number;
  need_stress: boolean;
}

export interface GainRow {
  outcome: "pristine" | "10" | "9" | "lower" | "expected" | string;
  chance?: number;
  sale_cents?: number; // after drift, before the selling fee
  net_cents?: number; // after the selling fee
  gain_cents?: number; // net − (card cash + fee)
  gain_pct?: number; // gain ÷ card cash
}

export interface GainTable {
  rows: GainRow[];
  capital_cents?: number; // money tied up
  profit_cents?: number;
}

export interface OverLimit {
  note: string;
  value_cents: number;
  cap_cents: number;
  next_tier?: string;
  next_fee_cents?: number;
  next_days?: number;
  profit_cents?: number;
  return_on_cash?: number;
}

export type RocExcluded = "profit" | "stress" | "thin" | "missing";

export interface GraderProfit {
  grader: "psa" | "cgc" | string;
  service_tier?: string;
  estimate?: boolean; // priced from an estimated CGC price: never decides a tier
  dropped?: string;
  missing?: string;
  buy_cents?: number;
  raw_net_cents?: number;
  reject_cents?: number;
  reject_rate?: number; // the rate reject_cents is charged at
  reject_basis?: RejectBasis;
  grading_cents?: number;
  capital_cents?: number;
  total_cost_cents?: number;
  days?: number;
  chance?: number;
  chance_note?: string;
  ten_at_sale_cents?: number;
  ten_drift?: number;
  miss_value_cents?: number;
  nine_share?: number;
  sell_fee_pct?: number;
  revenue_cents?: number;
  profit_cents?: number;
  return?: number;
  stress_profit_cents?: number;
  miss_result_cents?: number;
  pay_up_to_cents?: number;
  card_cash_cents?: number;
  fee_cents?: number;
  fee_billed?: Billed;
  fee_days?: number;
  selling_days?: number;
  avg_cash_cents?: number;
  return_on_cash?: number;
  return_on_cash_30d?: number;
  gains?: GainTable;
  thin_data?: string[];
  roc_excluded?: RocExcluded[];
  over_limit?: OverLimit;
}

export interface ProfitShip {
  cents: number;
  basis: "default" | "single" | "combined" | string;
  consigner?: string;
  consigner_label?: string;
  note: string;
}

export interface GradeProfit {
  payout: Payout;
  ship_mode: ShipMode;
  ship: ProfitShip;
  grader?: string;
  graders: GraderProfit[];
  best?: GraderProfit;
  suggested_tier?: "S" | "A" | "B" | "C";
  reason: string;
  label?: string;
  confidence?: string;
  graded_copies: number;
  combined_only?: boolean;
  big_ticket?: { miss_cost_cents?: number; a_cards?: number };
  s_rule?: "big_profit" | "works_cash";
  thin_data?: boolean;
  s_cash_preview?: { from: string; to: string };
}

export interface ProfitCard {
  display_key: string;
  name: string;
  number: string;
  set_code: string;
  set_name: string;
  profit: GradeProfit;
}

export interface CombinedOrder {
  consigner: string;
  label: string;
  ship_rule: string;
  display_keys: string[];
  basket?: { items: number; items_cents: number; ship_cents: number; total_cents: number; per_card_cents: number; note: string };
}

export interface ProfitBoard {
  payout: Payout;
  ship_mode: ShipMode;
  route?: Route;
  set?: string;
  cards: ProfitCard[];
  combined_orders: CombinedOrder[];
  a_avg_buy_cents?: number;
  rules: GradeProfitRules;
  note: string;
}

export type Payout = "cash" | "fancash";
export type ShipMode = "single" | "combined";
export type Route = "direct" | "fanatics"; // graded direct or via Fanatics: when the fee is billed

// The watchlist's URLs match the backend's warm list (payout, then ship);
// route=fanatics goes last, only when it isn't direct.
export function gradeProfitPath(payout: Payout, ship: ShipMode, set?: string, route?: Route): string {
  const q = new URLSearchParams({ payout, ship });
  if (set) q.set("set", set);
  if (route === "fanatics") q.set("route", route);
  return `/v1/admin/grade-profit?${q}`;
}

export function fetchGradeProfit(payout: Payout, ship: ShipMode, set?: string, route?: Route): Promise<ProfitBoard> {
  return boardFetch(gradeProfitPath(payout, ship, set, route));
}

// Before/after #305 for the first n cards by profit, as a markdown table.
export interface ProfitCompare {
  rows: { card: string; tier_change?: string }[];
  markdown: string;
}

export function fetchGradeProfitCompare(n = 20, set?: string): Promise<ProfitCompare> {
  const q = new URLSearchParams({ n: String(n) });
  if (set) q.set("set", set);
  return adminFetch(`/v1/admin/grade-profit/compare?${q}`);
}
