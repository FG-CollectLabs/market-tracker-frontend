import { describe, expect, it } from "vitest";
import { errorText, initialLoad, runLoad, view, type LoadState } from "./loadState";

// Acceptance tests for the Bought view's load error and Retry (collectibles-hq#74, R10, R11).

function harness<T>(start: LoadState<T> = initialLoad<T>()) {
  const box = { s: start, seen: [] as LoadState<T>[] };
  const set = (f: (s: LoadState<T>) => LoadState<T>) => {
    box.s = f(box.s);
    box.seen.push(box.s);
  };
  return { box, set };
}

describe("runLoad (R10)", () => {
  it("a failing load ends in the error view with no data", async () => {
    const { box, set } = harness<string[]>();
    await runLoad(() => Promise.reject(new Error("500: boom")), set);
    expect(box.s.error).toContain("boom");
    expect(box.s.data).toBeNull();
    expect(box.s.loading).toBe(false);
    expect(view(box.s)).toBe("error");
  });

  it("Retry runs the fetcher again and renders normally on success", async () => {
    const { box, set } = harness<string[]>();
    let calls = 0;
    const fetcher = () => {
      calls++;
      return calls === 1 ? Promise.reject(new Error("500: boom")) : Promise.resolve(["copy"]);
    };
    await runLoad(fetcher, set);
    expect(view(box.s)).toBe("error");
    await runLoad(fetcher, set);
    expect(calls).toBe(2);
    expect(box.s).toMatchObject({ data: ["copy"], error: null, loading: false });
    expect(view(box.s)).toBe("ready");
  });

  it("shows the spinner only while loading with no data", async () => {
    const { box, set } = harness<string[]>();
    let during: LoadState<string[]> | undefined;
    await runLoad(() => { during = box.s; return Promise.resolve(["x"]); }, set);
    expect(during?.loading).toBe(true);
    expect(view(during!)).toBe("spinner");
    expect(view(initialLoad<string[]>())).toBe("spinner");
  });

  it("while loading, clears the error and keeps earlier data", async () => {
    const { box, set } = harness<string[]>({ data: ["old"], error: "boom", loading: false });
    let during: LoadState<string[]> | undefined;
    await runLoad(() => { during = box.s; return Promise.resolve(["new"]); }, set);
    expect(during).toMatchObject({ data: ["old"], error: null, loading: true });
  });
});

describe("a reload that fails after data was shown (R11)", () => {
  it("keeps the list and sets the error; the view stays ready", async () => {
    const { box, set } = harness<string[]>({ data: ["old"], error: null, loading: false });
    await runLoad(() => Promise.reject(new Error("500: boom")), set);
    expect(box.s.data).toEqual(["old"]);
    expect(box.s.error).toContain("boom");
    expect(view(box.s)).toBe("ready");
  });
});

describe("errorText", () => {
  it.each([
    [new Error("500: boom"), "500: boom"],
    ["plain string", "plain string"],
    [new Error("Sign in with Google"), "Sign in with Google"],
  ])("%s", (e, want) => expect(errorText(e)).toBe(want));
});
