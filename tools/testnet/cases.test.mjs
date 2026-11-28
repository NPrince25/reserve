import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkPlan } from "../../src/index.ts";
import { toLibraryPlan } from "./compare.mjs";
import { buildCases, keyNames, setupFee, stateOf } from "./cases.mjs";

const BASE = 5_000_000n;
const cases = buildCases(BASE, 100n);

// A stand-in public key for each name; the library treats keys as opaque strings.
const keyOf = (name) => (name === "A" ? "ACCOUNT" : `KEY-${name}`);

function syntheticAccount(spec) {
  const state = stateOf(spec);
  return {
    accountId: "ACCOUNT",
    balance: spec.target,
    sellingLiabilities: state.selling,
    subentryCount: state.subentries,
    numSponsoring: state.sponsoring,
    numSponsored: state.sponsored,
    baseReserve: BASE,
    signers: spec.signers.map(keyOf),
  };
}

describe("the case table", () => {
  it("has the cases of tiers 1, 2 and 3, with unique ids", () => {
    assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
    assert.equal(cases.filter((c) => c.tier === 1).length, 26);
    assert.equal(cases.filter((c) => c.tier === 2).length, 5);
    assert.equal(cases.filter((c) => c.tier === 3).length, 10);
  });

  it("can be set up: every target covers the minimum balance of its final state, and starting balances are valid", () => {
    for (const c of cases) {
      const s = stateOf(c);
      const minimum = BigInt(2 + s.subentries + s.sponsoring - s.sponsored) * BASE + s.selling;
      assert.ok(c.target >= minimum, `${c.id}: target ${c.target} is below its minimum balance ${minimum}`);
      assert.ok(c.target + setupFee(c) >= 10_000_000n, `${c.id}: createAccount needs at least 1 XLM`);
      assert.ok(c.signers.length <= 20, `${c.id}: more than 20 signers`);
      assert.ok(s.subentries >= c.signers.length, `${c.id}: fewer sub-entries than signers`);
    }
  });

  it("tier 3 setups say how they reach the state they promise", () => {
    for (const c of cases.filter((x) => x.tier === 3)) {
      const s = stateOf(c);
      const kind = c.setup.kind;
      if (kind === "data") assert.equal(s.subentries, c.setup.count, c.id);
      if (kind === "liabilities") {
        assert.equal(s.subentries, 2, c.id); // a trust line and an offer
        assert.equal(s.selling, c.setup.amount, c.id);
      }
      if (kind === "sponsor") assert.deepEqual([s.subentries, s.sponsoring, s.sponsored], [0, 1, 0], c.id);
      if (kind === "sponsored") assert.deepEqual([s.subentries, s.sponsoring, s.sponsored], [1, 0, 1], c.id);
    }
  });

  it("the sponsored account pays no setup fee, because the sponsor's transaction does", () => {
    assert.equal(setupFee(cases.find((c) => c.id === "spons-sponsored-exact")), 0n);
    assert.equal(setupFee(cases.find((c) => c.id === "spons-sponsor-exact")), 300n);
    assert.equal(setupFee(cases.find((c) => c.id === "liab-exact")), 200n);
    assert.equal(setupFee(cases.find((c) => c.id === "sub999-exact")), 99_900n);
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
