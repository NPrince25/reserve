# reserve

**Experimental. Not published to npm. No named user yet.**

A small TypeScript library that answers one question before you submit a Stellar
transaction: **can this account pay the fee and afford the reserve for a plan of
signer changes, in the order the network applies them?**

It exists because a plan that adds a signer can pass every authorization check and
still fail with `op_low_reserve`, and the account still pays the fee. It is the
balance-and-fee half of [SignerReach](https://github.com/signerreach/signerreach),
rewritten in TypeScript so it can be called from wallets, bots and scripts without
Rust. Nobody has asked for it yet. It is built on the maintainer's judgement that
the check is small, exact and useful, and it will be dropped if no one uses it.

## What it does

```ts
import { available, checkPlan, minimumBalance, type Account } from "./src/index.ts";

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

minimumBalance(account); // 15000000n
available(account);      //  5000100n

const result = checkPlan(account, [
  { id: "add-c", operations: [{ key: "GC...C", weight: 1 }] },
]);
result.allAccepted;      // true
result.account.available; // 0n: nothing is left to spend

// One stroop less: the network would include the transaction, fail it, and keep the fee.
const short = checkPlan({ ...account, balance: 20_000_099n }, [
  { id: "add-c", operations: [{ key: "GC...C", weight: 1 }] },
]);
short.transactions[0];   // { outcome: "failed", reason: "low_reserve", shortfall: 1n, feeCharged: 100n, ... }
```

(`examples/basic.ts` is this program; run it with `node examples/basic.ts`.)

Every amount is a `bigint` number of stroops. There are no floats anywhere, and a
`number` where an amount is expected is refused.

### The rules

They are rules R10 to R14 of the
[SignerReach specification](https://github.com/signerreach/signerreach/blob/main/docs/SPEC.md):

- `minimumBalance = (2 + subentries + sponsoring - sponsored) * baseReserve`
- `available = balance - minimumBalance - sellingLiabilities` (it can be negative)
- **Fee first (R13):** if `available < fee`, where `fee` is the bid, the transaction is
  `rejected` (`tx_insufficient_balance`). Nothing is charged and nothing changes. (The
  network checks the bid. What it then charges is not the bid: see "Known differences".)
- **Failed transactions keep the fee (R12):** if it passes that check and then fails
  in an operation, it is `failed`: the fee is charged and no operation takes effect.
- **Adding a signer (R11)** needs `available >= baseReserve`, checked after the
  20-signer limit and the 1000-sub-entry limit, in that order.
- **Changing the weight of an existing signer needs no reserve (R10).** Weight 0
  removes a signer and lowers the sub-entry count.
- **In order (R14):** operations apply one after another, so `[remove C, add D]` can
  fit where `[add D, remove C]` does not.
- A fee of less than 100 stroops for each operation gives `unknown`. The network's
  minimum fee is a setting that can change, so the library does not claim to know.
  Evaluation stops at that transaction.

## What it does not do

- **Authorization.** It does not check signatures, thresholds or whether anyone holds
  a key. It assumes the plan is authorized. For that, use SignerReach.
- **Anything but signer changes.** Trust lines, offers, data entries,
  `createAccount`, claimable balances, liquidity pools, sponsorship operations,
  fee bumps and Soroban fees are not modelled. Each would need its own rule read
  from the stellar-core source, a Testnet run at the exact boundary and a test
  before it could be added.
- **Validate addresses.** Keys are compared as plain strings.
- **Fetch an account.** You give it the numbers. Reading them from Horizon is your
  code's job, and the numbers must come from one ledger.
- **Say anything about the account now.** A balance can change between your check
  and the submission.

## How much to trust it

| Claim | What backs it | What it does not show |
|---|---|---|
| The rules match the network at their boundaries | SignerReach ran R10, R11 (exact boundary), R12, R13 and R14 on Stellar Testnet at protocol 30 on 2026-11-23, seven cases at exact balances, all agreeing ([record](https://github.com/signerreach/signerreach/blob/main/docs/evidence/testnet-2026-11-23-reserve-boundaries/README.md)) | Those are SignerReach's runs, not this library's |
| This library's own predictions match the network | Two Testnet runs on 2026-11-27 at protocol 30, 31 cases each: **25 matched, 5 differed, 1 observation only, none unusable, the same in both**. Each prediction was written before the plan was submitted, and the account's balance confirms every fee ([run 1](docs/evidence/testnet-2026-11-27/README.md), [run 2](docs/evidence/testnet-2026-11-27-run-2/README.md)) | The 5 differences are real, and are listed below. Two passes about fifteen minutes apart, on one network state with no surge pricing: repetition, not confirmation across conditions |
| The signer limit is checked before the reserve; the 20-signer boundary | One case each on that run | Only the signer limit. The 1000 sub-entry limit's place in the order was not tested |
| The 1000 sub-entry limit, selling liabilities, sponsorship, base reserves other than 5,000,000 stroops | The stellar-core source only | Not observed on any network |
| This library agrees with SignerReach | `vectors/oracle.json`: 621 cases generated by running the **published v0.1.2 binary**; the library agrees on every result, fee, available balance and code | Two implementations of the same rules by the same author. Agreement is a consistency check, not network evidence |
| The tests would catch a wrong rule | 23 deliberate bugs injected into the rules, all caught (`node scripts/mutation-check.mjs`) | Bugs outside those 23 |

Known difference from the binary: for a fee below the minimum, the binary rejects the
whole input and evaluates nothing, while this library evaluates the earlier
transactions and stops at that one.

## Known differences from the network

Found by the Testnet run of 2026-11-27. They are **not fixed**. They are wrong in the
library and in SignerReach's specification alike. Under this project's contribution rule
(see CONTRIBUTING.md), a rule changes in SignerReach's specification, code and release
first, and only then here, so that the library keeps agreeing with the published binary.

1. **An explicit fee is treated as the amount charged.** On Testnet the "can the account
   pay" check is made against the bid, which the library gets right. But the network
   charged 100 stroops for each operation, not the bid (three cases, bids of 101 and
   1000). The library reports the whole bid as charged, so the balance it predicts
   afterwards is up to 900 stroops too low in those cases. This makes it pessimistic, not
   optimistic: a later transaction in the same plan could be predicted rejected when the
   network would accept it. Seen with no surge pricing; under surge the charge could be
   higher, which was not tested.
2. **The account's own key named as a signer is predicted to fail in a ledger and keep its
   fee.** The network refused it at submission (`op_bad_signer`), with no ledger record
   after twelve lookups and an unchanged balance, so no fee was charged. This was the same
   in both runs, for adding and for removing the key. The verdict, unsafe, is the same; the
   balance afterwards is not.

If you pass the default fee (no `fee` on a transaction), difference 1 does not arise,
because the assumed 100 stroops for each operation is also what the network charged.

Shortfall amounts are checked by the hand-written tests only, because the binary
reports them in message text and not as a field.

## Develop

Node 22.18 or newer (it runs TypeScript directly).

```
npm ci
npm run typecheck
npm test              # 26 rule tests + 621 agreement cases
npm run build
node scripts/mutation-check.mjs
```

To regenerate or re-check the vectors, you need the published binary. See
[vectors/README.md](vectors/README.md).

[tools/testnet](tools/testnet/README.md) is a tool that runs the library's predictions
against Stellar Testnet and records whether the network agrees. Its runs so far:
[run 1](docs/evidence/testnet-2026-11-27/README.md) and, with a corrected tool,
[run 2](docs/evidence/testnet-2026-11-27-run-2/README.md).

## Status and licence

Version `0.0.0`, `"private": true`: nothing here is published. Apache-2.0. Not
audited. Not affiliated with the Stellar Development Foundation.
