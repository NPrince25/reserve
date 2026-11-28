# reserve

**Experimental companion library to [SignerReach](https://github.com/signerreach/signerreach).
It is published to npm as an experimental `0.x` package so that it can be tried, and external
user demand has not yet been established. The project is being evaluated as a lightweight way
for TypeScript applications to check reserve and fee constraints before submitting supported
signer-change transactions.**

- [The problem](#the-problem)
- [What this project proposes](#what-this-project-proposes)
- [Scope and limitations](#scope-and-limitations)
- [Relationship to SignerReach](#relationship-to-signerreach)
- [Architecture](#architecture)
- [Install](#install)
- [Usage](#usage)
- [The rules, and how fees are modelled](#the-rules-and-how-fees-are-modelled)
- [What it does not do](#what-it-does-not-do)
- [Evidence and how much to trust it](#evidence-and-how-much-to-trust-it)
- [Known differences from the network](#known-differences-from-the-network)
- [Develop](#develop)
- [Status and licence](#status-and-licence)

## The problem

On Stellar, an account must keep a minimum balance that grows with every entry it holds:
signers, trust lines, offers and data entries each add one base reserve, and sponsorship
moves reserves between accounts. A transaction that adds a signer can therefore carry every
signature it needs and still fail, because the account cannot afford the extra reserve. The
network includes such a transaction in a ledger, fails it with `op_low_reserve`, and still
charges its fee.

This is not hypothetical. On Testnet on 2026-11-20, a plan that SignerReach's checker had
called safe failed this way at ledger 5831809 and paid its fee
([record](https://github.com/signerreach/signerreach/blob/main/docs/evidence/testnet-2026-11-20-reserve-gap/README.md)).

Whether a plan will be accepted depends on several figures that interact: the balance, the
minimum balance (sub-entries and sponsorship), selling liabilities, the fee, and the **order**
of the operations inside a transaction, since removing a signer before adding one can fit
where the reverse order does not. The arithmetic has confused people in public:
the Stellar documentation's sponsored-reserves formula was reported in 2026 to differ from
Stellar Core's by a selling-liabilities term
([stellar-docs#2771](https://github.com/stellar/stellar-docs/issues/2771), closed), and a
Freighter user reported 0 XLM available after adding 2 XLM to an account with no trust lines
or offers ([freighter#1879](https://github.com/stellar/freighter/issues/1879), closed). This
README does not claim more about those two reports than that they were made.

## What this project proposes

A small, dependency-free TypeScript function. Given an account's figures, read from one
ledger, and a plan of signer changes, it says for each transaction whether the network would
**accept** it, **reject** it before applying it without charging anything, or **include it and
fail it** while keeping the fee, together with the account that would result. It is meant to be
called before submitting, by wallets, bots and scripts that build signer changes.

That is a proposal, not an established need. No user has been identified, and whether the
check is worth having is what this project is being used to find out. What it can offer today
is a narrow model whose predictions have been compared with Testnet in 73 case runs (two
passes of 31 cases, one of 10, and a re-run of the one case that could not be used the first
time) and whose differences from the network are documented below.

## Scope and limitations

Reserve checks balance, fee, and reserve constraints for a limited set of Stellar
classic-account signer changes. It does not determine whether a transaction has sufficient
signatures, whether its signer configuration is safe, or whether the account will retain
administrative access. For authorization and signer-availability analysis, use SignerReach.
Neither tool guarantees that a transaction will succeed when eventually submitted. Account
state and network conditions can change after a check.

The model is narrow. It has been compared against Testnet observations, it differs from the
network in two documented ways, and some of its rules rest on the stellar-core source alone.
It does not claim to reproduce the network's behaviour in general. Details are in
[Evidence](#evidence-and-how-much-to-trust-it) and
[Known differences](#known-differences-from-the-network).

**Supported:** one classic account's native balance; `SetOptions` signer changes (add a
signer, change a signer's weight, remove a signer with weight 0) in transactions of 1 to 100
operations, with an optional fee bid.

## Relationship to SignerReach

Reserve is a companion TypeScript library implementing the reserve-and-fee portion of the
SignerReach model. SignerReach focuses on authorization and future administrative access,
while Reserve focuses on account balance, fee, and reserve constraints. The two projects have
related but different responsibilities:

| | SignerReach | Reserve |
|---|---|---|
| Question | Will the account stay administrable after this plan, under the signers you say are available? | Can the account pay the fee and the reserve for this plan, in the order the network applies it? |
| Looks at | Signers, weights, thresholds, signatures, availability | Balance, minimum balance, selling liabilities, fee, order of operations |
| Language | Rust (a command-line tool) | TypeScript (a library) |
| Evidence | Its own Testnet and Mainnet records | Agreement with SignerReach's published binary, plus its own Testnet records |

They share rules R10 to R14 of
[SignerReach's specification](https://github.com/signerreach/signerreach/blob/main/docs/SPEC.md).
A change to one of those rules is made there first (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## Architecture

Reserve is a set of pure functions. It makes no network request, holds no key, signs and
submits nothing, and does not change the objects it is given. Everything it needs is passed in.

```mermaid
flowchart LR
  H["Your code reads an account from Horizon, from one ledger"] --> A["Account: balance, liabilities, sub-entries, sponsorship, base reserve, signers"]
  P["Your plan: transactions of signer changes, with an optional fee bid"] --> C
  A --> C["checkPlan"]
  C --> R["Per transaction: accepted, failed, rejected or unknown, plus the account afterwards"]
  R --> D["Your code decides whether to submit"]
```

| File | Responsibility |
|---|---|
| `src/types.ts` | The data types: `Account`, `Transaction`, the four result types, `PlanResult`. |
| `src/account.ts` | The constants (1000 sub-entries, 20 signers, 100 stroops for each operation), `InputError`, `validateAccount`, `minimumBalance` and `available`. |
| `src/plan.ts` | `checkPlan`: evaluates a plan one transaction after another, in the order the network applies them. |
| `src/index.ts` | The public API. |

**What `checkPlan` does with each transaction.** It works on a copy of the account and, for
each transaction in turn:

1. If the fee is below 100 stroops for each operation, it returns `unknown` and stops.
2. If `available` is less than the fee bid, it returns `rejected` and charges nothing.
3. Otherwise it charges the fee, then applies the operations in order on a working copy. An
   operation that cannot be applied makes the whole transaction `failed`: the fee stays
   charged and none of its operations take effect. If every operation applies, the
   transaction is `accepted` and its changes are kept.
4. The next transaction sees the balance and sub-entries the previous one left.

**Inputs are validated** and refused with an `InputError` if Stellar could not hold them:
negative amounts, liabilities above the balance, more than 1000 sub-entries or 20 signers, a
duplicated signer or the account's own key among the signers, a weight above 255, an empty
transaction, a fee outside 1 to 4294967295, or an amount that is not a `bigint`.

**How it is verified.** Each layer checks something the others do not:

| Layer | What it checks | Where |
|---|---|---|
| Rule tests | The rules, at their boundaries, with numbers worked out from the specification | `test/rules.test.ts` |
| Agreement vectors | That the library agrees with SignerReach's published binary, on 621 generated cases | `vectors/`, `test/vectors.test.ts` |
| Bug injection | That the tests would notice a wrong rule: 23 deliberate bugs, all caught | `scripts/mutation-check.mjs` |
| Testnet tool | That predictions match what the network does, with each prediction written before the plan is submitted | `tools/testnet/`, `docs/evidence/` |
| Package check | That the packed package installs and works: it is unpacked into a scratch project, used from JavaScript and type-checked from TypeScript (including a call that must be refused), and it fails if source, tests or anything unreviewed would be published | `scripts/pack-check.mjs` |
| CI | The rule tests and agreement vectors on Node 22 and 24, the bug injection, the vectors regenerated from the published Linux binary, the package check on Node 22 and 24, and the Testnet tool's unit tests and dry run. The Testnet runs themselves are not run in CI | `.github/workflows/ci.yml` |

`tools/testnet/compare.mjs` contains a helper that builds an `Account` from a Horizon account
record. It is part of the Testnet tool, not of the library.

## Install

```
npm install @signerreach/reserve
```

It has no dependencies. It is written in TypeScript and shipped compiled, with its type
declarations, as an ES module (`"type": "module"`), and it needs Node 22 or newer. From
CommonJS, load it with `await import("@signerreach/reserve")`.

It is a `0.x` release: the API may change between releases. The two differences from the
network described under [Known differences](#known-differences-from-the-network) are **not
fixed in 0.1.0**. Read them, and [Scope and limitations](#scope-and-limitations), before
relying on it.

## Usage

```ts
import { available, checkPlan, minimumBalance, type Account } from "@signerreach/reserve";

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

(`examples/basic.ts` is this program, importing from the source tree instead of the package;
run it from a clone with `node examples/basic.ts`.)

Every amount is a `bigint` number of stroops. There are no floats anywhere, and a `number`
where an amount is expected is refused.

## The rules, and how fees are modelled

These are rules R10 to R14 of the
[SignerReach specification](https://github.com/signerreach/signerreach/blob/main/docs/SPEC.md):

- `minimumBalance = (2 + subentries + sponsoring - sponsored) * baseReserve`
- `available = balance - minimumBalance - sellingLiabilities` (it can be negative)
- **Fee first (R13):** if `available` is less than the fee bid, the transaction is `rejected`
  (`tx_insufficient_balance`). Nothing is charged and nothing changes.
- **Failed transactions keep the fee (R12):** if it passes that check and then fails in an
  operation, it is `failed`: the fee is charged and no operation takes effect.
- **Adding a signer (R11)** needs `available >= baseReserve`, checked after the 20-signer limit
  and the 1000-sub-entry limit.
- **Changing the weight of an existing signer needs no reserve (R10).** Weight 0 removes the
  signer and lowers the sub-entry count.
- **In order (R14):** operations apply one after another, so `[remove C, add D]` can fit where
  `[add D, remove C]` does not.

**Fee bid and fee charged are different things.** A transaction states a fee *bid*. The model
does two things with it:

- *The check that the account can pay* is made against the **bid**. The Testnet runs observed
  this: a bid of 101 stroops with 100 available was rejected, and a bid of 1000 stroops was
  rejected with 999 available and accepted with exactly 1000.
- *The amount charged* is modelled as the **bid**, which is **not** what the network did. In
  the three accepted cases whose bid was above the minimum (bids of 101 and 1000), the network
  charged 100 stroops, which is 100 for each operation, not the bid. The library therefore
  predicts a lower remaining balance than the network produced, by up to 900 stroops in those
  cases.

In the cases observed this difference is conservative: the library predicted less balance than
the account had, never more. **Surge pricing was not tested.** Under surge the network could
charge more than 100 stroops for each operation, and whether the difference stays
conservative then has not been checked. With no explicit fee, the model assumes 100 stroops for
each operation, which matched what the network charged in every such case on Testnet.

A fee bid of less than 100 stroops for each operation gives `unknown`: the network's minimum
fee is a setting that can change, so the library does not claim to know, and evaluation stops
at that transaction.

## What it does not do

- **Authorization.** It does not check signatures, thresholds or whether anyone holds a key.
  It assumes the plan is authorized. For that, use SignerReach.
- **Anything but signer changes.** Trust lines, offers, data entries, `createAccount`,
  claimable balances, liquidity pools, sponsorship operations, fee bumps and Soroban fees are
  not modelled. Each would need its own rule read from the stellar-core source, a Testnet run
  at the boundary and a test before it could be added. (Trust lines, offers, data entries and
  sponsorship appear in the Testnet records only as ways to put an account into a state before
  the signer change is tested.)
- **Validate addresses.** Keys are compared as plain strings.
- **Fetch an account.** You give it the numbers. Reading them from Horizon is your code's job,
  and the numbers must come from one ledger.
- **Say anything about the account now.** A balance can change between your check and the
  submission.

## Evidence and how much to trust it

Not every rule has the same level of evidence. This table says which is which.

| Rule or behaviour | Level of evidence |
|---|---|
| The reserve, fee and operation-order rules at their boundaries (R10 to R14) | **Observed on Testnet.** SignerReach ran seven cases on 2026-11-23 ([record](https://github.com/signerreach/signerreach/blob/main/docs/evidence/testnet-2026-11-23-reserve-boundaries/README.md)); this library ran 31 cases twice on 2026-11-27 ([run 1](docs/evidence/testnet-2026-11-27/README.md), [run 2](docs/evidence/testnet-2026-11-27-run-2/README.md)) |
| The 20-signer limit is checked before the reserve | **Observed on Testnet**, one case (`cap-21st-lowbal`), the same result in both runs |
| The 1000-sub-entry limit is checked before the reserve | **Observed on Testnet**, one case with less than a reserve available (`sub1000-low`, 2026-11-28). A second case with plenty of balance (`sub1000-rich`) was unusable the first time because of a fault in the tool, and matched when run again the same day ([re-run](docs/evidence/testnet-2026-11-28-tier3-rerun/README.md)). This was previously from the stellar-core source only |
| The 1000th sub-entry is allowed; selling liabilities reduce the available balance by their amount; sponsorship moves the minimum by one reserve each way | **Observed on Testnet**, one exact-and-one-short pair of cases for each of the first two, and two pairs for sponsorship, one for each direction ([tier 3](docs/evidence/testnet-2026-11-28-tier3/README.md)) |
| Which of the 20-signer limit and the 1000-sub-entry limit is checked first | **Source inspection only.** Not tested on any network |
| Base reserves other than 5,000,000 stroops; sponsorship of more than one entry or of entries other than data entries | **Source inspection only.** Not tested on any network |
| An explicit fee bid is the amount charged | **Contradicted by Testnet**: three cases, the same three in both runs (see below) |
| The account's own key as a signer fails in a ledger and keeps the fee | **Contradicted by Testnet**: two cases (adding and removing the key), the same two in both runs (see below) |

SignerReach's specification still lists some of the tier-3 rules as source-only; it has not
yet been updated to reflect these records.

**What the library's own Testnet runs showed.** Two runs of 31 cases each on 2026-11-27 at
protocol 30: **25 matched, 5 differed, 1 was an observation only, none unusable, the same in
both.** One pass of 10 tier-3 cases on 2026-11-28: **9 matched, none differed, 1 unusable**; the
unusable case was run again the same day and **matched**.
In every run each prediction was written before the plan was submitted. In run 2 and in tier 3
the account's balance also confirmed the fee of every transaction; run 1 did not record it.
These are repetitions on one network state with no surge pricing, not confirmation across
conditions.

**What agreement with SignerReach means.** `vectors/oracle.json` holds 621 cases generated by
running the **published v0.1.2 binary**, and the library agrees with it on every result, fee,
available balance and code. These are two implementations of the same rules by the same
author. Agreement is a consistency check between them. **It is not independent verification
against the network.**

**What the bug injection means.** 23 deliberate bugs injected into the rules were all caught
(`node scripts/mutation-check.mjs`). Bugs outside those 23 may not be.

Known difference from the binary: for a fee below the minimum, the binary rejects the whole
input and evaluates nothing, while this library evaluates the earlier transactions and stops
at that one. Shortfall amounts are checked by the hand-written tests only, because the binary
reports them in message text and not as a field.

## Known differences from the network

Found by the Testnet run of 2026-11-27, and the same in both runs. They are **not fixed**.
They are wrong in the library and in SignerReach's specification alike. Under this project's
contribution rule (see [CONTRIBUTING.md](CONTRIBUTING.md)), a rule changes in SignerReach's
specification, code and release first, and only then here, so that the library keeps agreeing
with the published binary.

1. **An explicit fee bid is treated as the amount charged.** The network checks the bid, as
   the library does, but charged 100 stroops for each operation and not the bid (three cases,
   bids of 101 and 1000). The balance the library predicts afterwards is up to 900 stroops too
   low in those cases. In the cases observed that is the conservative direction: a later
   transaction in the same plan could be predicted rejected when the network would accept it.
   Surge pricing was not tested. With no explicit fee the difference did not arise.
2. **The account's own key named as a signer is predicted to fail in a ledger and keep its
   fee.** The network refused it at submission (`op_bad_signer`), with no ledger record after
   twelve lookups and an unchanged balance, so no fee was charged. This was the same for adding
   and for removing the key, in both runs. The verdict, unsafe, is the same. The balance
   afterwards is not.

## Develop

Node 22.18 or newer (it runs TypeScript directly).

```
npm ci
npm run typecheck
npm test              # 26 rule tests + 621 agreement cases
npm run build
npm run pack:check    # packs it, installs it in a scratch project, uses it from JS and TS
node scripts/mutation-check.mjs
```

To regenerate or re-check the vectors, you need the published binary. See
[vectors/README.md](vectors/README.md).

[tools/testnet](tools/testnet/README.md) runs the library's predictions against Stellar
Testnet and records whether the network agrees. Its records so far:
[run 1](docs/evidence/testnet-2026-11-27/README.md) and, with a corrected tool,
[run 2](docs/evidence/testnet-2026-11-27-run-2/README.md), both tiers 1 and 2;
[tier 3](docs/evidence/testnet-2026-11-28-tier3/README.md); and the
[re-run of its one unusable case](docs/evidence/testnet-2026-11-28-tier3-rerun/README.md).

## Status and licence

Experimental. Version `0.1.0`, published to npm as `@signerreach/reserve`. Unaudited.
Apache-2.0. Not affiliated with the Stellar Development Foundation.
