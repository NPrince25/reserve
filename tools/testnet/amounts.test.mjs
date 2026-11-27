import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stroopsOf, stroopsText } from "./amounts.mjs";

describe("amounts", () => {
  it("round-trips exactly, including the seventh decimal place", () => {
    for (const stroops of [0n, 1n, 99n, 100n, 20_000_099n, 15_000_150n, 99_999_999_999n, 10_000_000n]) {
      assert.equal(stroopsOf(stroopsText(stroops)), stroops);
    }
    assert.equal(stroopsText(20_000_099n), "2.0000099");
    assert.equal(stroopsOf("2.0000100"), 20_000_100n);
  });

  it("refuses text that is not a seven-place amount", () => {
    for (const bad of ["2", "2.5", "2.00000000", "02.0000000", "-1.0000000", "1e3", "", "NaN", " 1.0000000"]) {
      assert.throws(() => stroopsOf(bad), /unexpected amount form/);
    }
  });

  it("refuses a negative amount or a number that is not a bigint", () => {
    assert.throws(() => stroopsText(-1n));
    assert.throws(() => stroopsText(5));
  });
});
