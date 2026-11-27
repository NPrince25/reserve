import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkPlan } from "../../src/index.ts";
import { toLibraryPlan } from "./compare.mjs";
import { buildCases, keyNames } from "./cases.mjs";

const BASE = 5_000_000n;
const cases = buildCases(BASE, 100n);

// A stand-in public key for each name; the library treats keys as opaque strings.
const keyOf = (name) => (name === "A" ? "ACCOUNT" : `KEY-${name}`);

function syntheticAccount(spec) {
  return {
    accountId: "ACCOUNT",
    balance: spec.target,
    sellingLiabilities: 0n,
    subentryCount: spec.signers.length,
    numSponsoring: 0,
    numSponsored: 0,
    baseReserve: BASE,
    signers: spec.signers.map(keyOf),
  };
}

describe("the case table", () => {
  it("has the cases of tiers 1 and 2, with unique ids", () => {
    assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
    assert.equal(cases.filter((c) => c.tier === 1).length, 26);
    assert.equal(cases.filter((c) => c.tier === 2).length, 5);
  });

  it("can be set up: every target covers the minimum balance of its setup, and starting balances are valid", () => {
    for (const c of cases) {
      const minimum = BigInt(2 + c.signers.length) * BASE;
      assert.ok(c.target >= minimum, `${c.id}: target ${c.target} is below its minimum balance ${minimum}`);
      const starting = c.target + 100n * BigInt(c.signers.length);
      assert.ok(starting >= 10_000_000n, `${c.id}: createAccount needs at least 1 XLM`);
      assert.ok(c.signers.length <= 20, `${c.id}: more than 20 signers`);
    }
  });

  it("every explicit bid divides evenly across its operations (the SDK takes a fee per operation)", () => {
    for (const c of cases) {
      for (const t of c.plan) {
        assert.ok(t.ops.length >= 1 && t.ops.length <= 100, `${c.id}/${t.id}: operation count`);
        if (t.bid !== undefined) assert.equal(t.bid % BigInt(t.ops.length), 0n, `${c.id}/${t.id}: bid`);
      }
    }
  });

  it("uses only names it can resolve", () => {
    for (const c of cases) {
      const known = new Set(["A", ...keyNames(c)]);
      for (const t of c.plan) for (const op of t.ops) assert.ok(known.has(op.key), `${c.id}: ${op.key}`);
    }
  });

  it("the library's prediction agrees with what the specification says, case by case", () => {
    for (const c of cases.filter((x) => x.spec)) {
      const result = checkPlan(syntheticAccount(c), toLibraryPlan(c, keyOf));
      assert.equal(result.transactions.length, c.spec.length, `${c.id}: transaction count`);
      c.spec.forEach((want, i) => {
        const got = result.transactions[i];
        assert.equal(got.outcome, want.outcome, `${c.id}[${i}]: outcome`);
        if (want.reason) assert.equal(got.reason, want.reason, `${c.id}[${i}]: reason`);
      });
    }
  });

  it("the observation cases have no specification expectation, so nothing is assumed", () => {
    const observed = cases.filter((c) => !c.spec);
    assert.deepEqual(
      observed.map((c) => c.id).sort(),
      [
        "fee-bid-1000-avail-1000",
        "fee-bid-1000-avail-1001",
        "fee-bid-1000-avail-500",
        "fee-bid-1000-avail-999",
        "fee-bid-101-avail-100",
        "fee-bid-101-avail-101",
        "fee-bid-below-minimum",
      ].sort(),
    );
  });

  it("the below-minimum bid is the one case where the library says unknown", () => {
    const c = cases.find((x) => x.id === "fee-bid-below-minimum");
    const result = checkPlan(syntheticAccount(c), toLibraryPlan(c, keyOf));
    assert.equal(result.transactions[0].outcome, "unknown");
    for (const other of cases.filter((x) => x.id !== c.id)) {
      const r = checkPlan(syntheticAccount(other), toLibraryPlan(other, keyOf));
      assert.ok(r.complete, `${other.id} should be fully evaluated`);
    }
  });

  it("covers both sides of each boundary it names", () => {
    const outcomes = Object.fromEntries(
      cases.map((c) => [c.id, checkPlan(syntheticAccount(c), toLibraryPlan(c, keyOf)).transactions.map((t) => t.outcome)]),
    );
    assert.deepEqual(outcomes["sr-fx-10a"], ["accepted"]);
    assert.deepEqual(outcomes["sr-fx-10b"], ["failed"]);
    assert.deepEqual(outcomes["three-ops-avail-299"], ["rejected"]);
    assert.deepEqual(outcomes["three-ops-avail-300"], ["accepted"]);
    assert.deepEqual(outcomes["fee-bid-101-avail-100"], ["rejected"]);
    assert.deepEqual(outcomes["fee-bid-101-avail-101"], ["accepted"]);
    assert.deepEqual(outcomes["fee-bid-1000-avail-999"], ["rejected"]);
    assert.deepEqual(outcomes["fee-bid-1000-avail-1000"], ["accepted"]);
  });
});
