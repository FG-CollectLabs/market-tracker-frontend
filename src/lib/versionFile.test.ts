import { describe, expect, it } from "vitest";
import { versionJson } from "./versionFile";

// collectibles-hq#192 R9, R12: version.json holds only the commit, "unknown" without a usable one.
const sha = "0123456789abcdef0123456789abcdef01234567";

describe("versionJson", () => {
  it("writes a 40-hex commit as the only key", () => {
    const parsed = JSON.parse(versionJson(sha));
    expect(parsed).toEqual({ commit: sha });
    expect(Object.keys(parsed)).toHaveLength(1);
  });

  it.each([undefined, "", "not-a-sha", "abc123", "z".repeat(40), sha + "0"])(
    "writes unknown for %j",
    (bad) => {
      expect(JSON.parse(versionJson(bad))).toEqual({ commit: "unknown" });
    },
  );

  it("lower-cases and trims", () => {
    expect(JSON.parse(versionJson(`  ${sha.toUpperCase()} `))).toEqual({ commit: sha });
  });
});
