import { describe, expect, it } from "vitest";
import { outlineMatches } from "../components/OutlineCheck";

// R25, R27: the Outline filter gains AI-adjusted, Needs me and Borderline; the old options keep working.
const o = (outline: string, front?: string, back?: string) =>
  ({ id: 1, source: "ebay", status: "ready", created_at: "x", outline, ai_centering: { front: front ? { ai_state: front } : undefined, back: back ? { ai_state: back } : undefined } }) as never;

describe("outlineMatches", () => {
  it("keeps the existing options", () => {
    expect(outlineMatches(o("confirmed"), "confirmed")).toBe(true);
    expect(outlineMatches(o("open"), "unconfirmed")).toBe(true);
    expect(outlineMatches(o("partial"), "unconfirmed")).toBe(true);
    expect(outlineMatches(o("confirmed"), "unconfirmed")).toBe(false);
    expect(outlineMatches(undefined, "")).toBe(true);
  });
  it("AI-adjusted, not reviewed (R25)", () => {
    expect(outlineMatches(o("ai_adjusted", "applied"), "ai_adjusted" as never)).toBe(true);
    expect(outlineMatches(o("confirmed"), "ai_adjusted" as never)).toBe(false);
    expect(outlineMatches(o("confirmed"), "confirmed")).toBe(true);
  });
  it("an AI-adjusted outline isn't 'confirmed'", () => {
    expect(outlineMatches(o("ai_adjusted", "applied"), "confirmed")).toBe(false);
  });
  it("Needs me and Borderline (R27)", () => {
    expect(outlineMatches(o("open", "needs_me"), "needs_me" as never)).toBe(true);
    expect(outlineMatches(o("open", "proposed", "needs_me"), "needs_me" as never)).toBe(true);
    expect(outlineMatches(o("open", "proposed"), "needs_me" as never)).toBe(false);
    expect(outlineMatches(o("open", "borderline"), "borderline" as never)).toBe(true);
    expect(outlineMatches(o("open", "needs_me"), "borderline" as never)).toBe(false);
  });
});
