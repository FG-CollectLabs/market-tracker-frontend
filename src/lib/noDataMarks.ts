import type { NoDataReason, NoDataScope, NoDataSetBody } from "./api";

// The No-data days admin page: request building and checks, the same rules
// as the backend's PUT /v1/admin/no-data-days.

export const NOTE_MAX = 500;
export const LIST_MAX_DAYS = 366;
export const SOURCE_RE = /^[a-z0-9_]+$/;
export const KNOWN_SOURCES = ["fanatics"];
export const REASON_LABEL: Record<NoDataReason, string> = { outage: "Outage", false_zero: "False zero", manual: "Manual" };
export const SCOPE_LABEL: Record<NoDataScope, string> = { supply: "Supply (listings)", sales: "Sales" };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Today as YYYY-MM-DD in UTC: the backend's day.
export function utcToday(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function parseDay(s: string): number | null {
  if (!DAY_RE.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s ? null : t;
}

function addDays(day: string, n: number): string {
  return new Date(parseDay(day)! + n * 864e5).toISOString().slice(0, 10);
}

// The last 30 days, today (UTC) included.
export function defaultRange(now: Date = new Date()): { from: string; to: string } {
  const to = utcToday(now);
  return { from: addDays(to, -29), to };
}

export function rangeError(from: string, to: string): string | null {
  const a = parseDay(from);
  const b = parseDay(to);
  if (a == null || b == null) return "Pick a from and a to date";
  if (a > b) return "From must be on or before to";
  if ((b - a) / 864e5 + 1 > LIST_MAX_DAYS) return `At most ${LIST_MAX_DAYS} days at a time`;
  return null;
}

type DayInput = { source: string; scope: NoDataScope; day: string; note: string };
type Built = { body: NoDataSetBody } | { error: string };

function check(i: DayInput, now: Date): { source: string; note: string } | { error: string } {
  const source = i.source.trim();
  const note = i.note.trim();
  if (!SOURCE_RE.test(source)) return { error: "Source: lowercase letters, digits and _" };
  if (i.scope !== "supply" && i.scope !== "sales") return { error: "Pick a kind: supply or sales" };
  if (parseDay(i.day) == null) return { error: "Pick a day" };
  if (i.day > utcToday(now)) return { error: "The day can't be in the future" };
  if (!note) return { error: "Add a note: why this day has no data" };
  if ([...note].length > NOTE_MAX) return { error: `Note is at most ${NOTE_MAX} characters` };
  return { source, note };
}

// Mark a day as no data (reason defaults to manual).
export function buildSet(i: DayInput & { reason?: NoDataReason }, now: Date = new Date()): Built {
  const c = check(i, now);
  if ("error" in c) return c;
  return { body: { source: c.source, scope: i.scope, day: i.day, no_data: true, reason: i.reason ?? "manual", note: c.note } };
}

// Clear a day: no reason is sent.
export function buildClear(i: DayInput, now: Date = new Date()): Built {
  const c = check(i, now);
  if ("error" in c) return c;
  return { body: { source: c.source, scope: i.scope, day: i.day, no_data: false, note: c.note } };
}

// The endpoint's only 409 is migration_pending: the table isn't set up yet.
export function isNotSetUp(e: unknown): boolean {
  return e instanceof Error && e.message.startsWith("409:");
}
