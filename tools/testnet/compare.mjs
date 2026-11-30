// Pure functions: turn what Horizon says into the library's vocabulary, and decide
// whether the library's prediction and the network's answer agree. No network here,
// so all of it is unit tested.

import { stroopsOf } from "./amounts.mjs";

/** BigInt-safe JSON: amounts are written as decimal strings. */
export const jsonSafe = (value) =>
  JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v)));

const OP_REASONS = {
  op_low_reserve: "low_reserve",
  op_too_many_signers: "too_many_signers",
  op_too_many_subentries: "too_many_subentries",
  op_bad_signer: "own_key_as_signer",
};

/** Maps a Horizon operation result code to the library's failure reason. */
export const reasonFromOperationCode = (code) => OP_REASONS[code] ?? `other:${code}`;

/**
 * What the network did, in the library's terms.
 * @param submission one of
 *   { outcome: "accepted", record }
 *   { outcome: "failed_in_ledger" | "rejected_at_submission", result_codes, record? }
 *   { outcome: "unknown" }
 * `record` is the Horizon transaction record (it has `fee_charged`, a decimal string).
 * `balanceDelta` is how far the account's native balance fell across the submission,
 * read from the account before and after. Only fees change it in these plans, so it is
 * the ground truth for whether a fee was charged.
 *
 * `tx_failed` does NOT by itself mean the transaction was included in a ledger. One that
 * failed when applied is included (it has a record and pays its fee); one that failed
 * validation, such as a signer that is the account's own key, is refused at submission
 * with the same code, has no record and pays nothing. The record decides, and the
 * balance must agree with it.
 */
export function classifyNetwork(submission, balanceDelta = null) {
  const feeOf = (record) => (record?.fee_charged === undefined ? null : BigInt(record.fee_charged));
  const done = (cls, reason, operationIndex, feeCharged) => ({ class: cls, reason, operationIndex, feeCharged, balanceDelta });
  if (submission.outcome === "accepted") return done("accepted", null, null, feeOf(submission.record));
  const codes = submission.result_codes ?? null;
  if (!codes) return done("other", "no_result_codes", null, null);
  if (codes.transaction === "tx_failed") {
    const ops = codes.operations ?? [];
    const index = ops.findIndex((c) => c !== "op_success");
    const reason = index === -1 ? "other:no_failing_operation" : reasonFromOperationCode(ops[index]);
    const operationIndex = index === -1 ? null : index;
    if (submission.record) return done("failed", reason, operationIndex, feeOf(submission.record));
    // No ledger record: refused at submission. That is only believed if the balance
    // did not move; if it did, the record is missing for some other reason.
    if (balanceDelta !== null && balanceDelta !== 0n) return done("other", "fee_charged_but_no_record", operationIndex, null);
    return done("rejected", reason, operationIndex, 0n);
  }
  if (codes.transaction === "tx_insufficient_balance") return done("rejected", "insufficient_balance", null, 0n);
  return done("other", `other:${codes.transaction}`, null, null);
}

const LIB_CLASS = { accepted: "accepted", failed: "failed", rejected: "rejected" };

/**
 * Compares the library's prediction for one transaction with what the network did.
 * status: "match" | "differ" | "observed" (the library said unknown, so there is
 * nothing to compare) | "unverified" (the fee the network charged was not seen).
 *
 * The library's `feeCharged` is the whole bid. The network may charge less, down to
 * `lowestCharge` (100 stroops for each operation), so a fee inside that range is not a
 * difference (R13); `feeInRange` says it was below the bid. With no `lowestCharge` the
 * fee has to be exactly the library's, as before.
 */
export function compareTransaction(lib, net, lowestCharge = null) {
  const summary = {
    library: {
      outcome: lib.outcome,
      reason: lib.reason ?? null,
      operationIndex: lib.operationIndex ?? null,
      fee: lib.fee,
      feeCharged: lib.feeCharged,
    },
    network: net,
  };
  if (lib.outcome === "unknown") return { status: "observed", diffs: [], ...summary };
  const diffs = [];
  if (LIB_CLASS[lib.outcome] !== net.class) diffs.push("outcome");
  if (diffs.length === 0 && lib.outcome !== "accepted") {
    if ((lib.reason ?? null) !== net.reason) diffs.push("reason");
    if (lib.outcome === "failed" && net.operationIndex !== null && lib.operationIndex !== net.operationIndex) {
      diffs.push("operation_index");
    }
  }
  if (net.feeCharged === null) {
    return { status: diffs.length === 0 ? "unverified" : "differ", diffs, ...summary };
  }
  // The ledger's fee and the balance must tell the same story, or the evidence itself
  // is in doubt and nothing is counted as a match.
  if (net.balanceDelta !== null && net.balanceDelta !== undefined && net.balanceDelta !== net.feeCharged) {
    return { status: "unverified", diffs: [...diffs, "fee_record_vs_balance"], ...summary };
  }
  let feeInRange = false;
  if (lib.feeCharged !== net.feeCharged) {
    const inRange =
      lowestCharge !== null && net.feeCharged >= lowestCharge && net.feeCharged < lib.feeCharged;
    if (inRange) feeInRange = true;
    else diffs.push("fee_charged");
  }
  return { status: diffs.length === 0 ? "match" : "differ", diffs, feeInRange, ...summary };
}

/**
 * Compares the account the library predicts after the plan with the account read back.
 * The predicted balance has the whole of each bid charged; `feeNotCharged` is how much
 * less the network actually charged in total, so the balance is compared with that added.
 */
export function compareState(predicted, observed, feeNotCharged = 0n) {
  const diffs = [];
  if (predicted.balance + feeNotCharged !== observed.balance) diffs.push("balance");
  if (predicted.subentryCount !== observed.subentryCount) diffs.push("subentry_count");
  const a = [...predicted.signers].sort().join(",");
  const b = [...observed.signers].sort().join(",");
  if (a !== b) diffs.push("signers");
  return { status: diffs.length === 0 ? "match" : "differ", diffs };
}

/**
 * The library's Account, built from a Horizon account record, the way a user's
 * code would build it. Refuses an account that holds anything the library does
 * not model (a signer that is not an ed25519 key).
 */
export function accountFromHorizon(record, baseReserve) {
  const native = record.balances.find((b) => b.asset_type === "native");
  if (!native) throw new Error("no native balance");
  const others = record.signers.filter((s) => s.key !== record.id);
  if (others.some((s) => s.type !== "ed25519_public_key")) throw new Error("a signer that is not an ed25519 key");
  return {
    accountId: record.id,
    balance: stroopsOf(native.balance),
    sellingLiabilities: stroopsOf(native.selling_liabilities ?? "0.0000000"),
    subentryCount: record.subentry_count,
    numSponsoring: record.num_sponsoring ?? 0,
    numSponsored: record.num_sponsored ?? 0,
    baseReserve,
    signers: others.map((s) => s.key),
  };
}

/** The library's plan for a case. `keyOf` maps a key name to a public key. */
export function toLibraryPlan(spec, keyOf) {
  return spec.plan.map((t) => ({
    id: t.id,
    ...(t.bid === undefined ? {} : { fee: t.bid }),
    operations: t.ops.map((op) => ({ key: keyOf(op.key), weight: op.weight })),
  }));
}

/** Refuses to run unless the network is the Testnet this run was planned for. */
export function assertTestnetEnvironment({ passphrase, baseFee, baseReserve, protocol }) {
  if (passphrase !== "Test SDF Network ; September 2015") throw new Error("the server is not Testnet");
  if (baseFee !== 100n) throw new Error("the base fee is not 100 stroops; the cases assume it");
  if (baseReserve !== 5_000_000n) throw new Error("the base reserve is not 5,000,000 stroops; the cases assume it");
  if (protocol !== 30) throw new Error("the protocol is not 30; the cases were planned for it");
}
