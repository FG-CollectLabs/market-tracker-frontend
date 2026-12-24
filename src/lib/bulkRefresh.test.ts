import { describe, expect, it } from "vitest";
import { BULK_CHUNK, needsConfirm, progressText, runBulk } from "./bulkRefresh";

// Acceptance tests for collectibles-hq#76, Part B (R10-R14). Plain logic only.
// Contract the tests rely on:
//   send(ids) -> Promise<{ results: {id, outcome, error?}[], rows: unknown[], remaining_ids?: number[] }>
//   onChunk(answer, { done, total, failed }) is called as each chunk comes back
//   runBulk(...) resolves { updated, unchanged, failed, failedIds, cancelled }

type Outcome = "updated" | "unchanged" | "failed";
const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

function fakeSend(plan: (id: number) => Outcome = () => "updated") {
  const calls: number[][] = [];
  const send = async (chunk: number[]) => {
    calls.push([...chunk]);
    return {
      results: chunk.map((id) => ({ id, outcome: plan(id), error: plan(id) === "failed" ? "The pre-grader didn't answer within 15 s (tried twice)." : undefined })),
      rows: chunk.filter((id) => plan(id) !== "failed").map((id) => ({ id })),
    };
  };
  return { send, calls };
}

describe("chunking (R12)", () => {
  it("sends chunks of 6, one after another", async () => {
    expect(BULK_CHUNK).toBe(6);
    const { send, calls } = fakeSend();
    await runBulk(ids(8), send, () => {});
    expect(calls).toEqual([ids(6), [7, 8]]);
  });

  it("fills rows in as each chunk lands, not at the end (R12)", async () => {
    const { send } = fakeSend();
    const seen: number[] = [];
    await runBulk(ids(8), send, (ans) => seen.push((ans.rows as unknown[]).length));
    expect(seen).toEqual([6, 2]);
  });

  it("reports progress as 'N of M' (R12)", async () => {
    const { send } = fakeSend();
    const progress: { done: number; total: number }[] = [];
    await runBulk(ids(8), send, (_a, p) => progress.push({ done: p.done, total: p.total }));
    expect(progress).toEqual([{ done: 6, total: 8 }, { done: 8, total: 8 }]);
    expect(progressText(5, 8, 0)).toContain("5 of 8");
  });
});

describe("summary and retry (R11, R12)", () => {
  it("one failing copy of 8 leaves 7 done and names the failed id", async () => {
    const { send } = fakeSend((id) => (id === 3 ? "failed" : id === 5 ? "unchanged" : "updated"));
    const s = await runBulk(ids(8), send, () => {});
    expect(s).toMatchObject({ updated: 6, unchanged: 1, failed: 1, failedIds: [3] });
  });

  it("Retry failed re-runs only the failed ids", async () => {
    const first = fakeSend((id) => (id === 3 ? "failed" : "updated"));
    const s = await runBulk(ids(8), first.send, () => {});
    const retry = fakeSend();
    const s2 = await runBulk(s!.failedIds, retry.send, () => {});
    expect(retry.calls).toEqual([[3]]);
    expect(s2).toMatchObject({ updated: 1, failed: 0, failedIds: [] });
  });

  it("a request that throws marks its chunk failed and later chunks still run", async () => {
    const calls: number[][] = [];
    const send = async (chunk: number[]) => {
      calls.push(chunk);
      if (calls.length === 1) throw new Error("network");
      return { results: chunk.map((id) => ({ id, outcome: "updated" })), rows: chunk.map((id) => ({ id })) };
    };
    const s = await runBulk(ids(8), send, () => {});
    expect(calls).toHaveLength(2);
    expect(s!.failedIds).toEqual(ids(6));
    expect(s!.updated).toBe(2);
  });
});

describe("cancel (R12)", () => {
  it("stops further chunks; the chunk already sent still merges", async () => {
    const ctl = new AbortController();
    const { send, calls } = fakeSend();
    const merged: number[] = [];
    const s = await runBulk(ids(20), send, (ans) => {
      merged.push((ans.rows as unknown[]).length);
      ctl.abort(); // Cancel pressed after the first chunk came back
    }, ctl.signal);
    expect(calls).toHaveLength(1);
    expect(merged).toEqual([6]);
    expect(s!.cancelled).toBe(true);
  });
});

describe("remaining ids (R14)", () => {
  it("ids the server did not read go back in the queue", async () => {
    const calls: number[][] = [];
    const send = async (chunk: number[]) => {
      calls.push(chunk);
      const take = calls.length === 1 ? chunk.slice(0, 4) : chunk;
      const rest = calls.length === 1 ? chunk.slice(4) : [];
      return { results: take.map((id) => ({ id, outcome: "updated" })), rows: take.map((id) => ({ id })), remaining_ids: rest };
    };
    const s = await runBulk(ids(8), send, () => {});
    expect(calls.flat().filter((id) => id === 5)).toHaveLength(2); // sent, not read, sent again
    expect(s).toMatchObject({ updated: 8, failed: 0 });
  });
});

describe("double press (R13)", () => {
  it("a second run while one is active does not start", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const calls: number[][] = [];
    const send = async (chunk: number[]) => {
      calls.push(chunk);
      await gate;
      return { results: chunk.map((id) => ({ id, outcome: "updated" })), rows: chunk.map((id) => ({ id })) };
    };
    const first = runBulk(ids(8), send, () => {});
    const second = runBulk(ids(8), send, () => {});
    release();
    await Promise.all([first, second]);
    expect(calls).toEqual([ids(6), [7, 8]]); // only the first run sent anything
  });

  it("can start again once the run has ended", async () => {
    const { send, calls } = fakeSend();
    await runBulk(ids(2), send, () => {});
    await runBulk(ids(2), send, () => {});
    expect(calls).toHaveLength(2);
  });
});

describe("confirmation (R13)", () => {
  it.each([
    [0, false],
    [8, false],
    [100, false],
    [101, true],
    [250, true],
  ])("%i copies -> confirm %s", (n, want) => {
    expect(needsConfirm(n)).toBe(want);
  });
});
