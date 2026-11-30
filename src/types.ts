/** Every amount is a whole number of stroops (1 XLM = 10,000,000 stroops). No decimals, no floats. */
export type Stroops = bigint;

/** The balance side of one classic account at one moment. */
export interface Account {
  /**
   * The account's own G address. Used only to refuse a plan that names the
   * account's own key as a signer. Keys are compared as plain strings; this
   * library does not check that an address is well formed.
   */
  readonly accountId: string;
  /** Native balance. */
  readonly balance: Stroops;
  /** Native selling liabilities (open offers). */
  readonly sellingLiabilities: Stroops;
  /** All sub-entries: additional signers, trust lines, offers and data entries. */
  readonly subentryCount: number;
  readonly numSponsoring: number;
  readonly numSponsored: number;
  /** The network's base reserve at the ledger the figures come from. */
  readonly baseReserve: Stroops;
  /** Keys of the account's additional signers (not the account's own key). */
  readonly signers: readonly string[];
}

/** One signer change, as `SetOptions` makes it. Weight 0 removes the signer. */
export interface SignerOperation {
  readonly key: string;
  /** A whole number from 0 to 255. */
  readonly weight: number;
}

export interface Transaction {
  readonly id?: string;
  /**
   * The whole fee of the transaction in stroops, 1 to 4294967295. When absent,
   * 100 stroops for each operation is assumed and the result says so.
   */
  readonly fee?: Stroops;
  readonly operations: readonly SignerOperation[];
}

/** Why an operation cannot be applied (the transaction then fails but keeps its fee). */
export type FailureReason = "too_many_signers" | "too_many_subentries" | "low_reserve";

/** Why a transaction is refused before it is applied, so that no fee is charged. */
export type RejectionReason = "insufficient_balance" | "own_key_as_signer";

interface TransactionResultBase {
  readonly index: number;
  readonly id: string | undefined;
  /**
   * The fee that was used: the given one, or the assumed one. This is the whole
   * bid. The network checks the whole bid against the available balance but may
   * charge less, down to 100 stroops for each operation (R13); every balance in
   * the result assumes the whole bid is charged.
   */
  readonly fee: Stroops;
  readonly feeAssumed: boolean;
  /**
   * `balance - minimumBalance - sellingLiabilities` before the transaction,
   * with every earlier fee charged in full. May be negative.
   */
  readonly availableBefore: Stroops;
}

/** Applied. The fee was charged and every operation took effect. */
export interface AcceptedResult extends TransactionResultBase {
  readonly outcome: "accepted";
  readonly feeCharged: Stroops;
}

/**
 * Included in a ledger, then failed in an operation: nothing took effect
 * except that the fee was charged (`op_low_reserve` and the like).
 */
export interface FailedResult extends TransactionResultBase {
  readonly outcome: "failed";
  readonly feeCharged: Stroops;
  readonly reason: FailureReason;
  /** Index of the operation that failed. */
  readonly operationIndex: number;
  /** For `low_reserve`: stroops short of one base reserve. Otherwise 0n. */
  readonly shortfall: Stroops;
}

/**
 * Refused before it is applied, and nothing is charged:
 * - `insufficient_balance` (`tx_insufficient_balance`): the whole bid is more
 *   than the available balance.
 * - `own_key_as_signer` (`op_bad_signer`): an operation names the account's own
 *   key as a signer. The network refuses it while validating the operation, at
 *   submission, so it never enters a ledger (R15). `shortfall` is 0n.
 */
export interface RejectedResult extends TransactionResultBase {
  readonly outcome: "rejected";
  readonly feeCharged: 0n;
  readonly reason: RejectionReason;
  /** For `insufficient_balance`: `fee - availableBefore`. Otherwise 0n. */
  readonly shortfall: Stroops;
  /** For `own_key_as_signer`: the index of the first operation that names the key. */
  readonly operationIndex?: number;
}

/** What would happen to one transaction at one possible fee charge. */
export type ChargeOutcome =
  | { readonly outcome: "accepted" }
  | {
      readonly outcome: "rejected";
      readonly reason: RejectionReason;
      readonly operationIndex?: number;
    }
  | {
      readonly outcome: "failed";
      readonly reason: FailureReason;
      readonly operationIndex: number;
    };

/**
 * The library does not claim to know. Evaluation stops here; later transactions
 * are not evaluated. Two cases:
 *
 * - `fee_below_assumed_minimum`: a fee below 100 stroops for each operation,
 *   because the network's minimum fee is a setting that can change.
 * - `fee_charge_changes_outcome` (R13): the network checks the whole bid but
 *   charges the lower of the bid and its effective fee, anywhere from 100
 *   stroops for each operation up to the whole bid. The transaction comes out
 *   differently at the two ends, so which it is depends on the charge.
 *   `atLowestCharge` and `atWholeBid` say what each end gives.
 */
export type UnknownResult = FeeBelowMinimumResult | FeeChargeResult;

export interface FeeBelowMinimumResult extends TransactionResultBase {
  readonly outcome: "unknown";
  readonly reason: "fee_below_assumed_minimum";
  readonly feeCharged: 0n;
}

export interface FeeChargeResult extends TransactionResultBase {
  readonly outcome: "unknown";
  readonly reason: "fee_charge_changes_outcome";
  readonly feeCharged: 0n;
  readonly atLowestCharge: ChargeOutcome;
  readonly atWholeBid: ChargeOutcome;
}

export type TransactionResult =
  | AcceptedResult
  | FailedResult
  | RejectedResult
  | UnknownResult;

/** The account after the transactions that were evaluated. */
export interface AccountAfter {
  /** With every fee charged in full (the whole bid). */
  readonly balance: Stroops;
  readonly subentryCount: number;
  readonly signers: readonly string[];
  readonly minimumBalance: Stroops;
  readonly available: Stroops;
}

export interface PlanResult {
  readonly transactions: readonly TransactionResult[];
  readonly account: AccountAfter;
  /** False when evaluation stopped at an `unknown` transaction. */
  readonly complete: boolean;
  /** True only when `complete` and every transaction was accepted. */
  readonly allAccepted: boolean;
}
