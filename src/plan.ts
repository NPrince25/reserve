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
  ChargeOutcome,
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

/** What the operations change, apart from the balance (the balance is tracked per fee charge). */
interface State {
  subentryCount: number;
  signers: Set<string>;
}

function snapshot(account: Account, balance: Stroops, state: State) {
  return {
    balance,
    sellingLiabilities: account.sellingLiabilities,
    subentryCount: state.subentryCount,
    numSponsoring: account.numSponsoring,
    numSponsored: account.numSponsored,
    baseReserve: account.baseReserve,
  };
}

/**
 * Applies one operation to `state` or says why it cannot be applied (R10, R11).
 * `balance` is the balance after the fee. The caller discards `state` when this
 * returns a reason. The account's own key is not handled here: it is refused
 * before the fee is charged (R15).
 */
function applyOperation(
  account: Account,
  balance: Stroops,
  state: State,
  op: SignerOperation,
): { reason: FailureReason; shortfall: Stroops } | undefined {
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
  const room = available(snapshot(account, balance, state));
  if (room < account.baseReserve) {
    return { reason: "low_reserve", shortfall: account.baseReserve - room };
  }
  state.signers.add(op.key);
  state.subentryCount += 1;
  return undefined;
}

/** What one transaction does when `charged` of its bid is taken as the fee. */
type Attempt =
  | { kind: "unaffordable"; shortfall: Stroops }
  | { kind: "own_key"; operationIndex: number }
  | { kind: "failed"; reason: FailureReason; shortfall: Stroops; operationIndex: number }
  | { kind: "accepted"; after: State };

/**
 * One transaction against `balance`, in the order the network does it
 * (R13, R15, R12): the whole bid must be affordable; an own-key operation is
 * refused with no fee; then `charged` is taken and the operations apply.
 */
function attempt(
  account: Account,
  balance: Stroops,
  state: State,
  tx: Transaction,
  bid: Stroops,
  charged: Stroops,
): Attempt {
  const room = available(snapshot(account, balance, state));
  if (room < bid) return { kind: "unaffordable", shortfall: bid - room };
  const own = tx.operations.findIndex((op) => op.key === account.accountId);
  if (own !== -1) return { kind: "own_key", operationIndex: own };

  const afterFee = balance - charged;
  const working: State = { subentryCount: state.subentryCount, signers: new Set(state.signers) };
  for (const [operationIndex, op] of tx.operations.entries()) {
    const problem = applyOperation(account, afterFee, working, op);
    if (problem) return { kind: "failed", ...problem, operationIndex };
  }
  return { kind: "accepted", after: working };
}

/** The part of an attempt that the two ends of the fee range are compared on. */
function outcomeOf(a: Attempt): ChargeOutcome {
  switch (a.kind) {
    case "accepted":
      return { outcome: "accepted" };
    case "unaffordable":
      return { outcome: "rejected", reason: "insufficient_balance" };
    case "own_key":
      return { outcome: "rejected", reason: "own_key_as_signer", operationIndex: a.operationIndex };
    case "failed":
      return { outcome: "failed", reason: a.reason, operationIndex: a.operationIndex };
  }
}

function sameOutcome(a: ChargeOutcome, b: ChargeOutcome): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Evaluates a plan of signer changes against an account's balance, one
 * transaction after another, in the order the network applies them.
 *
 * What it models (rules R10 to R15 of the SignerReach specification, v0.1.3):
 * - R13: before a transaction is applied, `available >= fee` must hold, where
 *   `fee` is the whole bid, else it is rejected and nothing is charged. The
 *   network then charges the lower of the bid and its effective fee, anywhere
 *   from 100 stroops for each operation to the whole bid, so each transaction is
 *   worked out at both ends. If they give the same outcome, that is the result;
 *   if not, the result is `unknown` (`fee_charge_changes_outcome`) and
 *   evaluation stops. Balances in the result assume the whole bid is charged.
 * - R15: an operation that names the account's own key is refused at submission,
 *   after the fee is found affordable and before any fee is charged.
 * - R12: a transaction that passes and then fails in an operation is included in
 *   a ledger and keeps its fee; none of its operations take effect.
 * - R11, R10: adding a new signer needs one base reserve of available balance;
 *   changing the weight of an existing signer needs none.
 * - R14: operations apply in order against the state earlier ones left.
 *
 * What it does not model: signatures and thresholds (it assumes the plan is
 * authorized), any operation other than a signer change, fee bumps,
 * preconditions, sponsorship operations, and surge pricing (never observed). The
 * network's minimum fee is not known to it: a fee below 100 stroops for each
 * operation gives `unknown` (`fee_below_assumed_minimum`).
 */
export function checkPlan(account: Account, transactions: readonly Transaction[]): PlanResult {
  validateAccount(account);
  transactions.forEach((tx, i) => validateTransaction(tx, i));

  const state: State = {
    subentryCount: account.subentryCount,
    signers: new Set(account.signers),
  };
  // The balance is tracked twice: with the whole of each bid charged, and with
  // only the lowest charge taken. They differ only when a bid is above the minimum.
  let balanceAtBid = account.balance;
  let balanceAtLowest = account.balance;
  const results: TransactionResult[] = [];
  let complete = true;

  for (const [index, tx] of transactions.entries()) {
    const assumedMinimum = ASSUMED_FEE_PER_OPERATION * BigInt(tx.operations.length);
    const feeAssumed = tx.fee === undefined;
    const fee = tx.fee ?? assumedMinimum;
    const availableBefore = available(snapshot(account, balanceAtBid, state));
    const base = { index, id: tx.id, fee, feeAssumed, availableBefore };

    if (fee < assumedMinimum) {
      results.push({ ...base, outcome: "unknown", reason: "fee_below_assumed_minimum", feeCharged: 0n });
      complete = false;
      break;
    }
    // R13: the network charges between the lowest charge and the whole bid.
    const lowest = assumedMinimum;
    const atBid = attempt(account, balanceAtBid, state, tx, fee, fee);
    const atLowest = attempt(account, balanceAtLowest, state, tx, fee, lowest);
    const bidOutcome = outcomeOf(atBid);
    const lowestOutcome = outcomeOf(atLowest);
    if (!sameOutcome(bidOutcome, lowestOutcome)) {
      results.push({
        ...base,
        outcome: "unknown",
        reason: "fee_charge_changes_outcome",
        feeCharged: 0n,
        atLowestCharge: lowestOutcome,
        atWholeBid: bidOutcome,
      });
      complete = false;
      break;
    }

    switch (atBid.kind) {
      case "unaffordable":
        // Refused before it is applied; nothing is charged.
        results.push({
          ...base,
          outcome: "rejected",
          reason: "insufficient_balance",
          feeCharged: 0n,
          shortfall: atBid.shortfall,
        });
        break;
      case "own_key":
        // R15: refused at submission, so no fee is charged either.
        results.push({
          ...base,
          outcome: "rejected",
          reason: "own_key_as_signer",
          feeCharged: 0n,
          shortfall: 0n,
          operationIndex: atBid.operationIndex,
        });
        break;
      case "failed":
        // R12: included in a ledger, keeps its fee, no operation takes effect.
        balanceAtBid -= fee;
        balanceAtLowest -= lowest;
        results.push({
          ...base,
          outcome: "failed",
          feeCharged: fee,
          reason: atBid.reason,
          shortfall: atBid.shortfall,
          operationIndex: atBid.operationIndex,
        });
        break;
      case "accepted":
        balanceAtBid -= fee;
        balanceAtLowest -= lowest;
        state.subentryCount = atBid.after.subentryCount;
        state.signers = atBid.after.signers;
        results.push({ ...base, outcome: "accepted", feeCharged: fee });
        break;
    }
  }

  const final = snapshot(account, balanceAtBid, state);
  return {
    transactions: results,
    account: {
      balance: balanceAtBid,
      subentryCount: state.subentryCount,
      signers: [...state.signers],
      minimumBalance: minimumBalance(final),
      available: available(final),
    },
    complete,
    allAccepted: complete && results.every((r) => r.outcome === "accepted"),
  };
}
