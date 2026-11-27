import type { Account, Stroops } from "./types.ts";

/** The most sub-entries an account can hold. */
export const SUB_ENTRY_LIMIT = 1000;
/** The most additional signers an account can hold. */
export const MAX_ADDITIONAL_SIGNERS = 20;
/** The fee assumed for each operation when a transaction gives none, in stroops. */
export const ASSUMED_FEE_PER_OPERATION: Stroops = 100n;
/** The largest amount Stellar can hold (a signed 64-bit integer). */
export const MAX_AMOUNT: Stroops = 2n ** 63n - 1n;
/** The largest fee a transaction can carry (an unsigned 32-bit integer). */
export const MAX_FEE: Stroops = 4294967295n;
/** The largest signer weight. */
export const MAX_WEIGHT = 255;

/** Thrown for input that Stellar could not hold, or that this library refuses to guess about. */
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 4294967295;
}

/** Refuses an account Stellar could not hold. Returns the account unchanged. */
export function validateAccount(account: Account): Account {
  if (typeof account.accountId !== "string" || account.accountId === "") {
    throw new InputError("accountId must be a non-empty string");
  }
  for (const [name, value] of [
    ["balance", account.balance],
    ["sellingLiabilities", account.sellingLiabilities],
    ["baseReserve", account.baseReserve],
  ] as const) {
    if (typeof value !== "bigint") {
      throw new InputError(`${name} must be a bigint number of stroops`);
    }
    if (value < 0n) throw new InputError(`${name} is negative`);
    if (value > MAX_AMOUNT) throw new InputError(`${name} is more than a signed 64-bit integer`);
  }
  if (account.sellingLiabilities > account.balance) {
    throw new InputError("the selling liabilities are more than the balance");
  }
  if (account.baseReserve < 1n) throw new InputError("the base reserve is not above 0");
  for (const [name, value] of [
    ["subentryCount", account.subentryCount],
    ["numSponsoring", account.numSponsoring],
    ["numSponsored", account.numSponsored],
  ] as const) {
    if (!isCount(value)) throw new InputError(`${name} must be a whole number`);
  }
  if (account.subentryCount > SUB_ENTRY_LIMIT) {
    throw new InputError("the sub-entry count is above 1000");
  }
  if (2 + account.subentryCount + account.numSponsoring - account.numSponsored < 0) {
    throw new InputError("the sponsorship counts leave a negative number of reserved entries");
  }
  if (account.signers.length > MAX_ADDITIONAL_SIGNERS) {
    throw new InputError("an account holds at most 20 additional signers");
  }
  if (account.subentryCount < account.signers.length) {
    throw new InputError("the sub-entry count is below the number of additional signers");
  }
  const seen = new Set<string>();
  for (const key of account.signers) {
    if (typeof key !== "string" || key === "") throw new InputError("a signer key must be a non-empty string");
    if (key === account.accountId) throw new InputError("the account's own key is not an additional signer");
    if (seen.has(key)) throw new InputError("a signer key is listed twice");
    seen.add(key);
  }
  return account;
}

/** `(2 + subentries + sponsoring - sponsored) * baseReserve`. */
export function minimumBalance(
  account: Pick<Account, "subentryCount" | "numSponsoring" | "numSponsored" | "baseReserve">,
): Stroops {
  const entries = 2 + account.subentryCount + account.numSponsoring - account.numSponsored;
  return BigInt(entries) * account.baseReserve;
}

/** `balance - minimumBalance - sellingLiabilities`. Negative when the account is below its minimum. */
export function available(
  account: Pick<
    Account,
    "balance" | "sellingLiabilities" | "subentryCount" | "numSponsoring" | "numSponsored" | "baseReserve"
  >,
): Stroops {
  return account.balance - minimumBalance(account) - account.sellingLiabilities;
}
