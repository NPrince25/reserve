import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  InputError,
  available,
  checkPlan,
  minimumBalance,
  type Account,
  type Transaction,
} from "../src/index.ts";

// The numbers below are the reserve and fee fixtures of docs/SPEC.md section 10
// in the SignerReach repository: account A with one additional signer B,
// subentry_count 1, no sponsorship, base reserve 5,000,000, so minBalance is
// 15,000,000. Keys are plain labels because this library treats keys as opaque.

function account(overrides: Partial<Account> = {}): Account {
  return {
    accountId: "A",
    balance: 20_000_100n,
    sellingLiabilities: 0n,
    subentryCount: 1,
    numSponsoring: 0,
    numSponsored: 0,
    baseReserve: 5_000_000n,
    signers: ["B"],
    ...overrides,
  };
}

const addD: Transaction = { id: "add-d", operations: [{ key: "D", weight: 1 }] };

describe("the formulas", () => {
  it("minimum balance is (2 + subentries + sponsoring - sponsored) * base reserve", () => {
    assert.equal(minimumBalance(account()), 15_000_000n);
    // 2 + 3 + 2 - 1 = 6 reserved entries.
    assert.equal(
      minimumBalance(account({ subentryCount: 3, numSponsoring: 2, numSponsored: 1 })),
      30_000_000n,
    );
  });

  it("available is balance - minimum balance - selling liabilities, and can be negative", () => {
    assert.equal(available(account()), 5_000_100n);
    assert.equal(available(account({ sellingLiabilities: 1n })), 5_000_099n);
    assert.equal(available(account({ balance: 14_999_999n })), -1n);
  });
});

describe("adding a signer (R11)", () => {
  it("FX-10a: exactly enough is accepted, and leaves nothing available", () => {
    const r = checkPlan(account(), [addD]);
    assert.equal(r.transactions[0]?.outcome, "accepted");
    assert.equal(r.account.balance, 20_000_000n);
    assert.equal(r.account.subentryCount, 2);
    assert.equal(r.account.available, 0n);
    assert.deepEqual(r.account.signers, ["B", "D"]);
    assert.equal(r.allAccepted, true);
  });

  it("FX-10b: one stroop short fails, keeps the fee, and changes nothing else", () => {
    const r = checkPlan(account({ balance: 20_000_099n }), [addD]);
    const t = r.transactions[0];
    assert.equal(t?.outcome, "failed");
    assert.ok(t?.outcome === "failed");
    assert.equal(t.reason, "low_reserve");
    assert.equal(t.shortfall, 1n);
    assert.equal(t.feeCharged, 100n);
    assert.equal(r.account.balance, 19_999_999n);
    assert.equal(r.account.subentryCount, 1);
    assert.deepEqual(r.account.signers, ["B"]);
    assert.equal(r.allAccepted, false);
  });

  it("FX-13: selling liabilities take the reserve", () => {
    const r = checkPlan(account({ sellingLiabilities: 1n }), [addD]);
    assert.equal(r.transactions[0]?.outcome, "failed");
  });

  it("FX-16: at 1000 sub-entries a new signer cannot be added, however rich the account", () => {
    const r = checkPlan(
      account({ balance: 99_999_999_999n, subentryCount: 1000 }),
      [addD],
    );
    const t = r.transactions[0];
    assert.ok(t?.outcome === "failed");
    assert.equal(t.reason, "too_many_subentries");
  });

  it("an account at 20 additional signers cannot add another", () => {
    const signers = Array.from({ length: 20 }, (_, i) => `S${i}`);
    const r = checkPlan(
      account({ balance: 99_999_999_999n, subentryCount: 20, signers }),
      [addD],
    );
    const t = r.transactions[0];
    assert.ok(t?.outcome === "failed");
    assert.equal(t.reason, "too_many_signers");
  });

  it("naming the account's own key fails, even to remove it", () => {
    for (const weight of [0, 1]) {
      const r = checkPlan(account(), [{ operations: [{ key: "A", weight }] }]);
      const t = r.transactions[0];
      assert.ok(t?.outcome === "failed");
      assert.equal(t.reason, "bad_signer");
    }
  });
});

describe("changing or removing a signer (R10)", () => {
  it("FX-12: re-weighting an existing signer needs no reserve, only the fee", () => {
    const r = checkPlan(account({ balance: 15_000_100n }), [
      { operations: [{ key: "B", weight: 2 }] },
    ]);
    assert.equal(r.transactions[0]?.outcome, "accepted");
    assert.equal(r.account.subentryCount, 1);
    assert.equal(r.account.available, 0n);
  });

  it("weight 0 removes a signer and lowers the sub-entry count", () => {
    const r = checkPlan(account(), [{ operations: [{ key: "B", weight: 0 }] }]);
    assert.equal(r.transactions[0]?.outcome, "accepted");
    assert.equal(r.account.subentryCount, 0);
    assert.deepEqual(r.account.signers, []);
  });

  it("weight 0 for a key that is not a signer changes nothing but the fee", () => {
    const r = checkPlan(account(), [{ operations: [{ key: "Z", weight: 0 }] }]);
    assert.equal(r.transactions[0]?.outcome, "accepted");
    assert.equal(r.account.subentryCount, 1);
    assert.equal(r.account.balance, 20_000_000n);
  });
});

describe("the fee (R12, R13)", () => {
  it("FX-14: a fee the available balance cannot pay is rejected, and nothing is charged", () => {
    const r = checkPlan(account({ balance: 15_000_099n }), [
      { operations: [{ key: "B", weight: 2 }] },
    ]);
    const t = r.transactions[0];
    assert.ok(t?.outcome === "rejected");
    assert.equal(t.shortfall, 1n);
    assert.equal(t.feeCharged, 0n);
    assert.equal(r.account.balance, 15_000_099n);
  });

  it("FX-17: a failed transaction keeps its fee, so the next one can be rejected", () => {
    const r = checkPlan(account({ balance: 15_000_150n }), [
      addD,
      { id: "reweight", operations: [{ key: "B", weight: 2 }] },
    ]);
    assert.equal(r.transactions[0]?.outcome, "failed");
    assert.equal(r.transactions[1]?.outcome, "rejected");
    assert.equal(r.transactions[1]?.availableBefore, 50n);
    assert.equal(r.account.balance, 15_000_050n);
  });

  it("an explicit fee is used as given, and an assumed one is labelled as such", () => {
    const given = checkPlan(account(), [{ fee: 250n, operations: [{ key: "B", weight: 2 }] }]);
    assert.equal(given.transactions[0]?.fee, 250n);
    assert.equal(given.transactions[0]?.feeAssumed, false);
    const assumed = checkPlan(account(), [{ operations: [{ key: "B", weight: 2 }] }]);
    assert.equal(assumed.transactions[0]?.fee, 100n);
    assert.equal(assumed.transactions[0]?.feeAssumed, true);
  });

  it("the default fee is 100 stroops for each operation", () => {
    const r = checkPlan(account(), [
      { operations: [{ key: "B", weight: 2 }, { key: "B", weight: 3 }, { key: "B", weight: 4 }] },
    ]);
    assert.equal(r.transactions[0]?.fee, 300n);
  });

  it("a fee below 100 stroops for each operation is unknown, and evaluation stops", () => {
    const r = checkPlan(account(), [
      { fee: 99n, operations: [{ key: "B", weight: 2 }] },
      addD,
    ]);
    assert.equal(r.transactions.length, 1);
    assert.equal(r.transactions[0]?.outcome, "unknown");
    assert.equal(r.complete, false);
    assert.equal(r.allAccepted, false);
    assert.equal(r.account.balance, 20_000_100n);
  });
});

describe("order of operations (R14)", () => {
  const swap = (order: "remove-first" | "add-first"): Transaction => ({
    fee: 200n,
    operations:
      order === "remove-first"
        ? [{ key: "C", weight: 0 }, { key: "D", weight: 1 }]
        : [{ key: "D", weight: 1 }, { key: "C", weight: 0 }],
  });
  const full = account({ balance: 20_000_200n, subentryCount: 2, signers: ["B", "C"] });

  it("FX-11a: remove then add fits at the boundary", () => {
    const r = checkPlan(full, [swap("remove-first")]);
    assert.equal(r.transactions[0]?.outcome, "accepted");
    assert.deepEqual(r.account.signers, ["B", "D"]);
    assert.equal(r.account.available, 0n);
  });

  it("FX-11b: add then remove fails at the same balance, and the removal does not rescue it", () => {
    const r = checkPlan(full, [swap("add-first")]);
    const t = r.transactions[0];
    assert.ok(t?.outcome === "failed");
    assert.equal(t.reason, "low_reserve");
    assert.equal(t.operationIndex, 0);
    assert.deepEqual(r.account.signers, ["B", "C"]);
  });

  it("a failure in a later operation undoes the earlier ones in the same transaction", () => {
    // 300 available pays the 300 fee. Removing C frees a reserve, adding D uses
    // it, and adding E has nothing left: the third operation fails, so the
    // removal and the first addition are undone and only the fee is lost.
    const r = checkPlan({ ...full, balance: 20_000_300n }, [
      { fee: 300n, operations: [{ key: "C", weight: 0 }, { key: "D", weight: 1 }, { key: "E", weight: 1 }] },
    ]);
    const t = r.transactions[0];
    assert.ok(t?.outcome === "failed");
    assert.equal(t.reason, "low_reserve");
    assert.equal(t.operationIndex, 2);
    assert.deepEqual(r.account.signers, ["B", "C"]);
    assert.equal(r.account.subentryCount, 2);
    assert.equal(r.account.balance, 20_000_000n);
  });
});

describe("refusing input Stellar could not hold", () => {
  const refused = (a: Partial<Account>) => () => checkPlan(account(a), [addD]);

  it("refuses negative amounts, liabilities above the balance and a zero base reserve", () => {
    assert.throws(refused({ balance: -1n }), InputError);
    assert.throws(refused({ sellingLiabilities: 20_000_101n }), InputError);
    assert.throws(refused({ baseReserve: 0n }), InputError);
  });

  it("refuses more than 1000 sub-entries and fewer sub-entries than signers", () => {
    assert.throws(refused({ subentryCount: 1001 }), InputError);
    assert.throws(refused({ subentryCount: 0, signers: ["B"] }), InputError);
  });

  it("refuses sponsorship counts that leave a negative number of entries", () => {
    assert.throws(refused({ subentryCount: 0, signers: [], numSponsored: 3 }), InputError);
  });

  it("refuses an amount that is not a bigint, so a float can never sneak in", () => {
    assert.throws(refused({ balance: 20_000_100 as unknown as bigint }), InputError);
  });

  it("refuses a weight above 255, a fractional weight and an empty transaction", () => {
    assert.throws(() => checkPlan(account(), [{ operations: [{ key: "D", weight: 256 }] }]), InputError);
    assert.throws(() => checkPlan(account(), [{ operations: [{ key: "D", weight: 1.5 }] }]), InputError);
    assert.throws(() => checkPlan(account(), [{ operations: [] }]), InputError);
  });

  it("refuses a fee outside 1 to 4294967295", () => {
    assert.throws(() => checkPlan(account(), [{ fee: 0n, operations: [{ key: "D", weight: 1 }] }]), InputError);
    assert.throws(
      () => checkPlan(account(), [{ fee: 4294967296n, operations: [{ key: "D", weight: 1 }] }]),
      InputError,
    );
  });

  it("does not change the account it was given", () => {
    const a = account();
    const before = JSON.stringify(a, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    checkPlan(a, [addD]);
    assert.equal(JSON.stringify(a, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), before);
  });
});
