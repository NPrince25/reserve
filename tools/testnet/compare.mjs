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
  op_bad_signer: "bad_signer",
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
 */
export function classifyNetwork(submission) {
  const feeOf = (record) => (record?.fee_charged === undefined ? null : BigInt(record.fee_charged));
  if (submission.outcome === "accepted") {
    return { class: "accepted", reason: null, operationIndex: null, feeCharged: feeOf(submission.record) };
  }
  const codes = submission.result_codes ?? null;
  if (!codes) return { class: "other", reason: "no_result_codes", operationIndex: null, feeCharged: null };
  if (codes.transaction === "tx_failed") {
    // By definition a tx_failed transaction was included in a ledger and paid its fee.
    const ops = codes.operations ?? [];
    const index = ops.findIndex((c) => c !== "op_success");
    return {
      class: "failed",
      reason: index === -1 ? "other:no_failing_operation" : reasonFromOperationCode(ops[index]),
      operationIndex: index === -1 ? null : index,
      feeCharged: feeOf(submission.record),
    };
  }
  if (codes.transaction === "tx_insufficient_balance") {
    return { class: "rejected", reason: "insufficient_balance", operationIndex: null, feeCharged: 0n };
  }
  return { class: "other", reason: `other:${codes.transaction}`, operationIndex: null, feeCharged: null };
}

const LIB_CLASS = { accepted: "accepted", failed: "failed", rejected: "rejected" };

/**
 * Compares the library's prediction for one transaction with what the network did.
 * status: "match" | "differ" | "observed" (the library said unknown, so there is
 * nothing to compare) | "unverified" (the fee the network charged was not seen).
 */
export function compareTransaction(lib, net) {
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
  if (lib.feeCharged !== net.feeCharged) diffs.push("fee_charged");
  return { status: diffs.length === 0 ? "match" : "differ", diffs, ...summary };
}

/** Compares the account the library predicts after the plan with the account read back. */
export function compareState(predicted, observed) {
  const diffs = [];
  if (predicted.balance !== observed.balance) diffs.push("balance");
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
