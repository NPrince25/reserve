import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withRetries } from "./retry.mjs";

const noSleep = async () => {};

describe("withRetries", () => {
  it("returns at once when the first try works, without waiting", async () => {
    let calls = 0;
    const waits = [];
    const value = await withRetries(async () => { calls += 1; return "ok"; }, { sleep: async (ms) => { waits.push(ms); } });
    assert.equal(value, "ok");
    assert.equal(calls, 1);
    assert.deepEqual(waits, []);
  });

  it("recovers from a transient failure, as when 'fetch failed' appeared on 2026-11-28", async () => {
    let calls = 0;
    const value = await withRetries(
      async () => {
        calls += 1;
        if (calls < 3) throw new TypeError("fetch failed");
        return { status: 200 };
      },
      { sleep: noSleep },
    );
    assert.deepEqual(value, { status: 200 });
    assert.equal(calls, 3);
  });

  it("waits between tries and not after the last one", async () => {
    const waits = [];
    await assert.rejects(
      withRetries(async () => { throw new Error("down"); }, { attempts: 3, delayMs: 7, sleep: async (ms) => { waits.push(ms); } }),
      /down/,
    );
    assert.deepEqual(waits, [7, 7]);
  });

  it("throws the last error when every try fails", async () => {
    let calls = 0;
    await assert.rejects(
      withRetries(async () => { calls += 1; throw new Error(`failure ${calls}`); }, { attempts: 4, sleep: noSleep }),
      /failure 4/,
    );
    assert.equal(calls, 4);
  });

  it("refuses an attempt count below 1", async () => {
    await assert.rejects(withRetries(async () => 1, { attempts: 0 }), /at least 1/);
  });
});
