// Acceptance tests for "Return part of shipping" per grader (collectibles-hq#283).
// Pages have no DOM tests here, so wiring is pinned by reading source (like noDataWiring.test.ts).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { returnShipError, withReturnShip } from "./returnShip";
import { settingsDiff } from "./settingsDiff";
import type { Grader } from "./api";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const g = (ship: number, ret?: number, name = "PSA"): Grader =>
  ({ name, ship_cents: ship, tiers: [], ...(ret === undefined ? {} : { return_ship_cents: ret }) }) as Grader;

describe("returnShipError (R3, R4)", () => {
  it.each([
    ["within limit", 500, 200],
    ["equal to shipping", 500, 500],
    ["zero", 500, 0],
    ["absent", 500, undefined],
  ])("%s -> null", (_n, ship, ret) => {
    expect(returnShipError({ psa: g(ship, ret) })).toBeNull();
  });

  it("over limit names the grader (R4)", () => {
    expect(returnShipError({ psa: g(500, 600) })).toMatch(/PSA/);
  });
  it("shipping lowered below a saved return is caught (R4)", () => {
    expect(returnShipError({ psa: g(100, 200) })).toMatch(/PSA/);
  });
  it("names only the bad grader; falls back to upper-cased id", () => {
    const m = returnShipError({ psa: g(500, 200), cgc: g(300, 400, "") });
    expect(m).toMatch(/CGC/);
    expect(m).not.toMatch(/PSA/);
    expect(returnShipError({ psa: g(500, 200), bgs: g(300, 400, "Beckett") })).toMatch(/Beckett/);
  });
  it.each([-1, 1.5, NaN])("invalid %s -> error", (v) => {
    expect(returnShipError({ psa: g(500, v) })).toMatch(/PSA/);
  });
  it("no graders -> null", () => {
    expect(returnShipError({})).toBeNull();
  });
});

describe("withReturnShip (R3, R6)", () => {
  it("sets cents when above 0", () => {
    expect(withReturnShip(g(500), 200).return_ship_cents).toBe(200);
  });
  it.each([0, -5, NaN])("%s drops the key", (c) => {
    expect("return_ship_cents" in withReturnShip(g(500, 200), c)).toBe(false);
    expect("return_ship_cents" in withReturnShip(g(500), c)).toBe(false);
  });
  it("keeps other fields and does not mutate", () => {
    const orig = { ...g(500, 200), tiers: [{ name: "Bulk" }] } as unknown as Grader;
    const snap = JSON.stringify(orig);
    const out = withReturnShip(orig, 300);
    expect(out.name).toBe("PSA");
    expect(out.ship_cents).toBe(500);
    expect(out.tiers).toEqual(orig.tiers);
    expect(JSON.stringify(orig)).toBe(snap);
  });
});

describe("settingsDiff return_ship_cents (R7)", () => {
  const mk = (ret?: number) => ({ graders: { psa: g(500, ret) } });
  it("saved 200 vs default absent -> one row", () => {
    const rows = settingsDiff(mk(200) as never, mk() as never).filter((r) => r.path === "graders.psa.return_ship_cents");
    expect(rows).toHaveLength(1);
    expect(rows[0].saved).toBe(200);
    expect(rows[0].default).toBe(0);
  });
  it.each([[undefined, undefined], [0, undefined], [undefined, 0]])("%s vs %s -> no row", (a, b) => {
    expect(settingsDiff(mk(a) as never, mk(b) as never)).toEqual([]);
  });
});

describe("wiring (R1, R5, R6, R8)", () => {
  const page = read("../pages/SettingsPage.tsx");
  const api = read("./api.ts");
  it("Grader type has optional return_ship_cents", () => {
    expect(api).toMatch(/return_ship_cents\?:\s*number/);
  });
  it("card has the labelled field with a hint, after the shipping field", () => {
    const a = page.indexOf("Shipping & logistics per card");
    const b = page.indexOf("Return part of shipping");
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
    expect(page).toMatch(/title="[^"]*trip back[^"]*PSA vault/);
  });
  it("save() runs returnShipError before saving", () => {
    expect(page).toMatch(/returnShipError\(s\.graders\)/);
    expect(page.indexOf("returnShipError(s.graders)")).toBeLessThan(page.indexOf("saveSettings("));
  });
  it("still shows tracker errors", () => {
    expect(page).toMatch(/\.catch\(\(e: Error\)\s*=>\s*setError\(e\.message\)/);
  });
});
