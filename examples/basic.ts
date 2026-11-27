import { available, checkPlan, minimumBalance, type Account } from "../src/index.ts";

// An account with one additional signer (B), holding 2.0000100 XLM.
const account: Account = {
  accountId: "GA...OWNER",
  balance: 20_000_100n, // stroops
  sellingLiabilities: 0n,
  subentryCount: 1,
  numSponsoring: 0,
  numSponsored: 0,
  baseReserve: 5_000_000n,
  signers: ["GB...B"],
};

console.log("minimum balance:", minimumBalance(account)); // 15000000n
console.log("available:      ", available(account)); //      5000100n

// One transaction that adds a signer. No fee given, so 100 stroops is assumed.
const result = checkPlan(account, [
  { id: "add-c", operations: [{ key: "GC...C", weight: 1 }] },
]);
console.log(result.allAccepted); // true
console.log(result.account.available); // 0n: nothing is left to spend

// The same plan on an account with one stroop less.
const short = checkPlan({ ...account, balance: 20_000_099n }, [
  { id: "add-c", operations: [{ key: "GC...C", weight: 1 }] },
]);
const [first] = short.transactions;
if (first?.outcome === "failed") {
  // The network would include it in a ledger, fail it, and still charge the fee.
  console.log(first.reason, "short by", first.shortfall, "stroops; fee charged", first.feeCharged);
}
