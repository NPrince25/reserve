import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  accountFromHorizon,
  assertTestnetEnvironment,
  classifyNetwork,
  compareState,
  compareTransaction,
  jsonSafe,
  reasonFromOperationCode,
} from "./compare.mjs";

// The Horizon shapes below are the ones SignerReach recorded on Testnet on
// 2026-11-23 (docs/evidence/testnet-2026-11-23-reserve-boundaries in its repo).

describe("classifying what the network did", () => {
  it("an accepted transaction, with the fee Horizon charged", () => {
    const net = classifyNetwork({ outcome: "accepted", record: { fee_charged: "100" } }, 100n);
    assert.deepEqual(net, { class: "accepted", reason: null, operationIndex: null, feeCharged: 100n, balanceDelta: 100n });
  });

  it("a failed transaction is in a ledger and names the failing operation (FX-10b, FX-11b)", () => {
    const one = classifyNetwork({
      outcome: "failed_in_ledger",
      result_codes: { transaction: "tx_failed", operations: ["op_low_reserve"] },
      record: { fee_charged: "100" },
    });
    assert.deepEqual(one, { class: "failed", reason: "low_reserve", operationIndex: 0, feeCharged: 100n, balanceDelta: null });
    const two = classifyNetwork({
      outcome: "failed_in_ledger",
      result_codes: { transaction: "tx_failed", operations: ["op_low_reserve", "op_success"] },
      record: { fee_charged: "200" },
    });
    assert.equal(two.operationIndex, 0);
    assert.equal(two.feeCharged, 200n);
    const third = classifyNetwork({
      outcome: "failed_in_ledger",
      result_codes: { transaction: "tx_failed", operations: ["op_success", "op_success", "op_low_reserve"] },
      record: { fee_charged: "300" },
    });
    assert.equal(third.operationIndex, 2);
  });

  it("tx_failed with no ledger record is a refusal at submission that charges nothing (own key, 2026-11-27)", () => {
    // Seen on Testnet: adding or removing the account's own key returned tx_failed and
    // op_bad_signer, had no ledger record, and left the balance unchanged.
    const net = classifyNetwork(
      { outcome: "rejected_at_submission", result_codes: { transaction: "tx_failed", operations: ["op_bad_signer"] }, record: null },
      0n,
    );
    assert.deepEqual(net, { class: "rejected", reason: "own_key_as_signer", operationIndex: 0, feeCharged: 0n, balanceDelta: 0n });
  });

  it("tx_failed with no record but a balance that fell is not believed to be a refusal", () => {
    const net = classifyNetwork(
      { outcome: "rejected_at_submission", result_codes: { transaction: "tx_failed", operations: ["op_low_reserve"] }, record: null },
      100n,
    );
    assert.equal(net.class, "other");
    assert.equal(net.reason, "fee_charged_but_no_record");
    assert.equal(net.feeCharged, null);
  });

  it("tx_failed with a record is failed in a ledger, whatever the balance says", () => {
    const net = classifyNetwork(
      { outcome: "failed_in_ledger", result_codes: { transaction: "tx_failed", operations: ["op_too_many_signers"] }, record: { fee_charged: "100" } },
      100n,
    );
    assert.equal(net.class, "failed");
    assert.equal(net.reason, "too_many_signers");
    assert.equal(net.feeCharged, 100n);
  });

  it("tx_insufficient_balance is a rejection that charges nothing (FX-14)", () => {
    const net = classifyNetwork({
      outcome: "rejected_at_submission",
      result_codes: { transaction: "tx_insufficient_balance" },
    });
    assert.deepEqual(net, { class: "rejected", reason: "insufficient_balance", operationIndex: null, feeCharged: 0n, balanceDelta: null });
  });

  it("anything else is reported as it is, not forced into a known class", () => {
    const net = classifyNetwork({ outcome: "rejected_at_submission", result_codes: { transaction: "tx_insufficient_fee" } });
    assert.equal(net.class, "other");
    assert.equal(net.reason, "other:tx_insufficient_fee");
    assert.equal(classifyNetwork({ outcome: "unknown" }).class, "other");
    assert.equal(reasonFromOperationCode("op_bad_signer"), "own_key_as_signer");
    assert.equal(reasonFromOperationCode("op_too_many_subentries"), "too_many_subentries");
    assert.equal(reasonFromOperationCode("op_something_new"), "other:op_something_new");
  });
});

describe("comparing the library with the network", () => {
  const libAccepted = { outcome: "accepted", fee: 100n, feeCharged: 100n };
  const libFailed = { outcome: "failed", reason: "low_reserve", operationIndex: 0, fee: 100n, feeCharged: 100n };
  const libRejected = { outcome: "rejected", reason: "insufficient_balance", fee: 100n, feeCharged: 0n };

  it("matches when everything agrees", () => {
    assert.equal(compareTransaction(libAccepted, { class: "accepted", reason: null, operationIndex: null, feeCharged: 100n }).status, "match");
    assert.equal(compareTransaction(libFailed, { class: "failed", reason: "low_reserve", operationIndex: 0, feeCharged: 100n }).status, "match");
    assert.equal(compareTransaction(libRejected, { class: "rejected", reason: "insufficient_balance", operationIndex: null, feeCharged: 0n }).status, "match");
  });

  it("differs on the outcome, the reason, the failing operation and the fee, and names which", () => {
    const base = { class: "failed", reason: "low_reserve", operationIndex: 0, feeCharged: 100n };
    assert.deepEqual(compareTransaction(libFailed, { ...base, class: "accepted", reason: null }).diffs.slice(0, 1), ["outcome"]);
    assert.deepEqual(compareTransaction(libFailed, { ...base, reason: "too_many_signers" }).diffs, ["reason"]);
    assert.deepEqual(compareTransaction(libFailed, { ...base, operationIndex: 2 }).diffs, ["operation_index"]);
    assert.deepEqual(compareTransaction(libFailed, { ...base, feeCharged: 50n }).diffs, ["fee_charged"]);
  });

  it("a fee charged below the bid is a difference unless the range is given", () => {
    const lib = { outcome: "accepted", fee: 1000n, feeCharged: 1000n };
    const net = { class: "accepted", reason: null, operationIndex: null, feeCharged: 100n };
    const strict = compareTransaction(lib, net);
    assert.equal(strict.status, "differ");
    assert.deepEqual(strict.diffs, ["fee_charged"]);
  });

  it("a fee anywhere from the lowest charge to the bid is inside the range (R13), and says so", () => {
    const lib = { outcome: "accepted", fee: 1000n, feeCharged: 1000n };
    const at = (feeCharged) => compareTransaction(lib, { class: "accepted", reason: null, operationIndex: null, feeCharged }, 100n);
    for (const fee of [100n, 500n]) {
      const r = at(fee);
      assert.equal(r.status, "match");
      assert.equal(r.feeInRange, true);
    }
    assert.equal(at(1000n).feeInRange, false);
    // Below the lowest charge, or above the bid, is a difference.
    assert.deepEqual(at(99n).diffs, ["fee_charged"]);
    assert.deepEqual(at(1001n).diffs, ["fee_charged"]);
  });

  it("unknown from the library is an observation, not a match", () => {
    const r = compareTransaction({ outcome: "unknown", fee: 99n, feeCharged: 0n }, { class: "other", reason: "other:tx_insufficient_fee", operationIndex: null, feeCharged: null });
    assert.equal(r.status, "observed");
  });

  it("the own key refused at submission matches a rejection that charged nothing (R15)", () => {
    const lib = { outcome: "rejected", reason: "own_key_as_signer", operationIndex: 0, fee: 100n, feeCharged: 0n };
    const net = { class: "rejected", reason: "own_key_as_signer", operationIndex: 0, feeCharged: 0n, balanceDelta: 0n };
    assert.equal(compareTransaction(lib, net).status, "match");
  });

  it("a library that predicted a failed transaction for the own key would differ in outcome and fee", () => {
    // What v0.1.0 of the library said. Kept so the comparison is known to catch it.
    const lib = { outcome: "failed", reason: "bad_signer", operationIndex: 0, fee: 100n, feeCharged: 100n };
    const net = { class: "rejected", reason: "own_key_as_signer", operationIndex: 0, feeCharged: 0n, balanceDelta: 0n };
    const result = compareTransaction(lib, net);
    assert.equal(result.status, "differ");
    assert.deepEqual(result.diffs, ["outcome", "fee_charged"]);
  });

  it("a ledger fee that disagrees with the balance is unverified, never a match", () => {
    const lib = { outcome: "accepted", fee: 100n, feeCharged: 100n };
    const net = { class: "accepted", reason: null, operationIndex: null, feeCharged: 100n, balanceDelta: 99n };
    const result = compareTransaction(lib, net);
    assert.equal(result.status, "unverified");
    assert.ok(result.diffs.includes("fee_record_vs_balance"));
  });

  it("a fee that was not seen is unverified, never a match", () => {
    const r = compareTransaction(libAccepted, { class: "accepted", reason: null, operationIndex: null, feeCharged: null });
    assert.equal(r.status, "unverified");
  });

  it("compares the account afterwards", () => {
    const predicted = { balance: 20_000_000n, subentryCount: 2, signers: ["K1", "K2"] };
    assert.equal(compareState(predicted, { balance: 20_000_000n, subentryCount: 2, signers: ["K2", "K1"] }).status, "match");
    assert.deepEqual(compareState(predicted, { balance: 19_999_999n, subentryCount: 1, signers: ["K1"] }).diffs, ["balance", "subentry_count", "signers"]);
  });

  it("adds back the fee the network charged below the bid before comparing the balance", () => {
    // The library charged a bid of 1000; the network charged 100, so 900 more is left.
    const predicted = { balance: 20_000_000n, subentryCount: 2, signers: ["K1", "K2"] };
    const observed = { balance: 20_000_900n, subentryCount: 2, signers: ["K1", "K2"] };
    assert.equal(compareState(predicted, observed).status, "differ");
    assert.equal(compareState(predicted, observed, 900n).status, "match");
    assert.deepEqual(compareState(predicted, observed, 899n).diffs, ["balance"]);
  });
});

describe("building the library's account from Horizon", () => {
  const record = {
    id: "GACCOUNT",
    subentry_count: 2,
    num_sponsoring: 1,
    num_sponsored: 0,
    balances: [
      { asset_type: "credit_alphanum4", balance: "5.0000000" },
      { asset_type: "native", balance: "2.0000100", selling_liabilities: "0.0000001" },
    ],
    signers: [
      { key: "GACCOUNT", weight: 1, type: "ed25519_public_key" },
      { key: "GB", weight: 1, type: "ed25519_public_key" },
      { key: "GC", weight: 1, type: "ed25519_public_key" },
    ],
  };

  it("reads amounts exactly and leaves out the account's own key", () => {
    const account = accountFromHorizon(record, 5_000_000n);
    assert.equal(account.balance, 20_000_100n);
    assert.equal(account.sellingLiabilities, 1n);
    assert.equal(account.subentryCount, 2);
    assert.equal(account.numSponsoring, 1);
    assert.equal(account.numSponsored, 0);
    assert.deepEqual(account.signers, ["GB", "GC"]);
  });

  it("defaults missing sponsorship counts to 0 and refuses a signer type it does not model", () => {
    const { num_sponsoring, num_sponsored, ...rest } = record;
    const account = accountFromHorizon(rest, 5_000_000n);
    assert.equal(account.numSponsoring, 0);
    assert.throws(
      () => accountFromHorizon({ ...record, signers: [...record.signers, { key: "XHASH", weight: 1, type: "sha256_hash" }] }, 5_000_000n),
      /not an ed25519 key/,
    );
  });
});

describe("the guards", () => {
  const ok = { passphrase: "Test SDF Network ; September 2015", baseFee: 100n, baseReserve: 5_000_000n, protocol: 30 };

  it("accepts the Testnet this run was planned for", () => {
    assert.doesNotThrow(() => assertTestnetEnvironment(ok));
  });

  it("refuses Mainnet, a different fee or reserve, and another protocol", () => {
    assert.throws(() => assertTestnetEnvironment({ ...ok, passphrase: "Public Global Stellar Network ; September 2015" }), /not Testnet/);
    assert.throws(() => assertTestnetEnvironment({ ...ok, baseFee: 101n }), /base fee/);
    assert.throws(() => assertTestnetEnvironment({ ...ok, baseReserve: 5_000_001n }), /base reserve/);
    assert.throws(() => assertTestnetEnvironment({ ...ok, protocol: 29 }), /protocol/);
  });

  it("writes bigint amounts as strings", () => {
    assert.deepEqual(jsonSafe({ a: 5n, b: [6n], c: "x" }), { a: "5", b: ["6"], c: "x" });
  });
});
