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
export type FailureReason =
  | "bad_signer"
  | "too_many_signers"
  | "too_many_subentries"
  | "low_reserve";

interface TransactionResultBase {
  readonly index: number;
  readonly id: string | undefined;
  /** The fee that was used: the given one, or the assumed one. */
  readonly fee: Stroops;
  readonly feeAssumed: boolean;
  /** `balance - minimumBalance - sellingLiabilities` before the transaction. May be negative. */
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
 * Refused before it is applied (`tx_insufficient_balance`): the fee is more
 * than the available balance. Nothing is charged and nothing changes.
 */
export interface RejectedResult extends TransactionResultBase {
  readonly outcome: "rejected";
  readonly feeCharged: 0n;
  readonly reason: "insufficient_balance";
  /** `fee - availableBefore`. */
  readonly shortfall: Stroops;
}

/**
 * The library does not claim to know. Only one case: a fee below 100 stroops
 * for each operation, because the network's minimum fee is a setting that can
 * change. Evaluation stops here; later transactions are not evaluated.
 */
export interface UnknownResult extends TransactionResultBase {
  readonly outcome: "unknown";
  readonly reason: "fee_below_assumed_minimum";
  readonly feeCharged: 0n;
}

export type TransactionResult =
  | AcceptedResult
  | FailedResult
  | RejectedResult
  | UnknownResult;

/** The account after the transactions that were evaluated. */
export interface AccountAfter {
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
