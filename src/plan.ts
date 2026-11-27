import {
  ASSUMED_FEE_PER_OPERATION,
  InputError,
  MAX_ADDITIONAL_SIGNERS,
  MAX_FEE,
  MAX_WEIGHT,
  SUB_ENTRY_LIMIT,
  available,
  minimumBalance,
  validateAccount,
} from "./account.ts";
import type {
  Account,
  FailureReason,
  PlanResult,
  SignerOperation,
  Stroops,
  Transaction,
  TransactionResult,
} from "./types.ts";

function validateTransaction(tx: Transaction, position: number): void {
  if (tx.operations.length === 0) {
    throw new InputError(`transaction ${position}: a transaction needs at least one operation`);
  }
  if (tx.operations.length > 100) {
    throw new InputError(`transaction ${position}: a transaction holds at most 100 operations`);
  }
  if (tx.fee !== undefined) {
    if (typeof tx.fee !== "bigint") {
      throw new InputError(`transaction ${position}: fee must be a bigint number of stroops`);
    }
    if (tx.fee < 1n || tx.fee > MAX_FEE) {
      throw new InputError(`transaction ${position}: fee must be from 1 to 4294967295 stroops`);
    }
  }
  for (const op of tx.operations) {
    if (typeof op.key !== "string" || op.key === "") {
      throw new InputError(`transaction ${position}: a signer key must be a non-empty string`);
    }
    if (!Number.isInteger(op.weight) || op.weight < 0 || op.weight > MAX_WEIGHT) {
      throw new InputError(`transaction ${position}: a signer weight is a whole number from 0 to 255`);
    }
  }
}

interface State {
  balance: Stroops;
  subentryCount: number;
  signers: Set<string>;
}

function snapshot(account: Account, state: State) {
  return {
    balance: state.balance,
    sellingLiabilities: account.sellingLiabilities,
    subentryCount: state.subentryCount,
    numSponsoring: account.numSponsoring,
    numSponsored: account.numSponsored,
    baseReserve: account.baseReserve,
  };
}

/**
 * Applies one operation to `state` or says why it cannot be applied (R10, R11).
 * The caller discards `state` when this returns a reason.
 */
function applyOperation(
  account: Account,
  state: State,
  op: SignerOperation,
): { reason: FailureReason; shortfall: Stroops } | undefined {
  if (op.key === account.accountId) return { reason: "bad_signer", shortfall: 0n };
  const present = state.signers.has(op.key);
  if (op.weight === 0) {
    // R10: weight 0 removes a signer; for a key that is not a signer it changes nothing.
    if (present) {
      state.signers.delete(op.key);
      state.subentryCount -= 1;
    }
    return undefined;
  }
  // R10: a key that is already a signer only changes weight and needs no reserve.
  if (present) return undefined;
  // R11, in this order: signer limit, sub-entry limit, reserve.
  if (state.signers.size >= MAX_ADDITIONAL_SIGNERS) {
    return { reason: "too_many_signers", shortfall: 0n };
  }
  if (state.subentryCount >= SUB_ENTRY_LIMIT) {
    return { reason: "too_many_subentries", shortfall: 0n };
  }
  const room = available(snapshot(account, state));
  if (room < account.baseReserve) {
    return { reason: "low_reserve", shortfall: account.baseReserve - room };
  }
  state.signers.add(op.key);
  state.subentryCount += 1;
  return undefined;
}

/**
 * Evaluates a plan of signer changes against an account's balance, one
 * transaction after another, in the order the network applies them.
 *
 * What it models (rules R10 to R14 of the SignerReach specification):
 * - R13: before a transaction is applied, `available >= fee` must hold, else it
 *   is rejected and nothing is charged.
 * - R12: a transaction that passes and then fails in an operation is included in
 *   a ledger and keeps its fee; none of its operations take effect.
 * - R11, R10: adding a new signer needs one base reserve of available balance;
 *   changing the weight of an existing signer needs none.
 * - R14: operations apply in order against the state earlier ones left.
 *
 * What it does not model: signatures and thresholds (it assumes the plan is
 * authorized), any operation other than a signer change, fee bumps,
 * preconditions, and sponsorship operations. The network's minimum fee is not
 * known to it: a fee below 100 stroops for each operation gives `unknown`.
 */
export function checkPlan(account: Account, transactions: readonly Transaction[]): PlanResult {
  validateAccount(account);
  transactions.forEach((tx, i) => validateTransaction(tx, i));

  const state: State = {
    balance: account.balance,
    subentryCount: account.subentryCount,
    signers: new Set(account.signers),
  };
  const results: TransactionResult[] = [];
  let complete = true;

  for (const [index, tx] of transactions.entries()) {
    const assumedMinimum = ASSUMED_FEE_PER_OPERATION * BigInt(tx.operations.length);
    const feeAssumed = tx.fee === undefined;
    const fee = tx.fee ?? assumedMinimum;
    const availableBefore = available(snapshot(account, state));
    const base = { index, id: tx.id, fee, feeAssumed, availableBefore };

    if (fee < assumedMinimum) {
      results.push({ ...base, outcome: "unknown", reason: "fee_below_assumed_minimum", feeCharged: 0n });
      complete = false;
      break;
    }
    // R13: checked before the transaction is applied; nothing is charged on failure.
    if (availableBefore < fee) {
      results.push({
        ...base,
        outcome: "rejected",
        reason: "insufficient_balance",
        feeCharged: 0n,
        shortfall: fee - availableBefore,
      });
      continue;
    }
    // The fee is charged first, so the operations see the balance after it (R13).
    state.balance -= fee;
    const working: State = {
      balance: state.balance,
      subentryCount: state.subentryCount,
      signers: new Set(state.signers),
    };
    let failure: { reason: FailureReason; shortfall: Stroops; operationIndex: number } | undefined;
    for (const [operationIndex, op] of tx.operations.entries()) {
      const problem = applyOperation(account, working, op);
      if (problem) {
        failure = { ...problem, operationIndex };
        break;
      }
    }
    if (failure) {
      // R12: included in a ledger, keeps its fee, no operation takes effect.
      results.push({ ...base, outcome: "failed", feeCharged: fee, ...failure });
    } else {
      state.subentryCount = working.subentryCount;
      state.signers = working.signers;
      results.push({ ...base, outcome: "accepted", feeCharged: fee });
    }
  }

  const final = snapshot(account, state);
  return {
    transactions: results,
    account: {
      balance: state.balance,
      subentryCount: state.subentryCount,
      signers: [...state.signers],
      minimumBalance: minimumBalance(final),
      available: available(final),
    },
    complete,
    allAccepted: complete && results.every((r) => r.outcome === "accepted"),
  };
}
