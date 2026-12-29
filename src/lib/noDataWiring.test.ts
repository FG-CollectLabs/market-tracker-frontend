// Acceptance tests for the no-data days change (issue #252). Pages have no DOM tests in this repo, so the
// wiring is pinned by reading source; pure logic is covered in noData*.test.ts and fanaticsWeeks.test.ts.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MENUS, searchPages, switchTo, gameOf } from "./nav";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const settings = read("../pages/SettingsPage.tsx");
const api = read("./api.ts");
const app = read("../App.tsx");

describe("nav (R9)", () => {
  it.each(["pokemon", "riftbound", "mtg"] as const)("%s Settings menu lists /no-data-days", (g) => {
    const s = MENUS[g].find((e) => e.label === "Settings")!;
    expect(s.items.map((i) => i.to)).toContain("/no-data-days");
  });
  it.each(["no data", "outage", "false zero"])("Jump finds it with %j", (q) => {
    expect(searchPages(q, "pokemon").map((e) => e.to)).toContain("/no-data-days");
  });
  it("stays on the page when the game switches, like /settings", () => {
    expect(switchTo("/no-data-days", "mtg")).toBeNull();
    expect(gameOf("/no-data-days", "riftbound")).toBe("riftbound");
  });
  it("is a route in App.tsx", () => {
    expect(app).toMatch(/path="\/no-data-days"/);
  });
});

describe("Settings page (R1, R3, R4)", () => {
  it("has the No-data days group after Weekly sales alert", () => {
    const a = settings.indexOf("Weekly sales alert");
    const b = settings.indexOf("No-data days");
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
  });
  it("uses the no_data fields, rules and validation", () => {
    for (const k of ["failed_run_share", "zero_share", "min_cards", "lookback_days", "scan_hour_utc", "noDataError", "noDataRules"]) {
      expect(settings).toContain(k);
    }
  });
});

describe("api helpers (R8, R12)", () => {
  it("AnalysisSettings has optional no_data", () => {
    expect(api).toMatch(/no_data\?:\s*NoDataRules/);
  });
  it("history fields are nullable and no_data_days optional", () => {
    const m = api.match(/export interface FanaticsHistoryWeek \{[\s\S]*?\n\}/)![0];
    expect(m).toMatch(/sold:\s*number \| null/);
    expect(m).toMatch(/auctions:\s*number \| null/);
    expect(m).toMatch(/buy_now:\s*number \| null/);
    expect(m).toMatch(/no_data_days\?:\s*number/);
  });
  it("typed helpers use adminFetch", () => {
    const f = api.match(/export (async )?function fetchNoDataDays[\s\S]*?\n\}/)?.[0] ?? "";
    const s = api.match(/export (async )?function setNoDataDay[\s\S]*?\n\}/)?.[0] ?? "";
    expect(f).toContain("adminFetch");
    expect(f).toContain("/v1/admin/no-data-days");
    expect(s).toContain("adminFetch");
    expect(s).toContain("PUT");
  });
  it("the page makes no direct fetch calls", () => {
    const page = read("../pages/NoDataDaysPage.tsx");
    expect(page).not.toMatch(/\bfetch\(/);
    expect(page).toContain("fetchNoDataDays");
    expect(page).toContain("setNoDataDay");
  });
});

describe("history readers stay null-safe (R5, R6)", () => {
  it("components use the shared helpers", () => {
    expect(read("../components/GradedMarket.tsx")).toContain("fanaticsWeeks");
    expect(read("../components/CardGlance.tsx")).toContain("fanaticsWeeks");
  });
});
