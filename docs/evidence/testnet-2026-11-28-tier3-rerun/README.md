# The library against Stellar Testnet, tier 3 re-run, 2026-11-28 (`sub1000-rich`)

One case, run again. In the [first tier-3 pass](../testnet-2026-11-28-tier3/README.md), the
case `sub1000-rich` could not be used: its plan transaction reached the network, but the tool
lost the result to a one-off `fetch failed` that it did not retry. The tool was then corrected
so that reads are retried, and this record is the same case run again from the corrected tool.
The first-pass record is left as it was produced.

**The case matched: the library predicted that the transaction would fail with
`too_many_subentries` and a fee of 100 stroops, and the network did exactly that.**

## What was run

- Date and time: 2026-11-28T05:09:39Z to 05:11:05Z.
- Network: Stellar Testnet, protocol **30** at the start and at the end, ledgers
  5963786 to 5963804. Horizon `30.0.1-6f7cff3903be1df4fb980a12910a1313c5d7d8dd`, core
  `stellar-core 30.0.0 (0e49751aa9ddf892302cca02cea7f3f5d97df9f1)`. Base reserve 5,000,000
  stroops and base fee 100 stroops, read at the start and checked by the tool.
- Tool: [`tools/testnet`](../../../tools/testnet/README.md) at commit
  `582e8eb2d5b49abec51ed429c0a942f4b0464e84`, with a clean working tree (recorded in
  `results.json`), which includes the retry fix. `@stellar/stellar-sdk` 17.4.0, Node v24.16.0.
  Keys were generated in memory and are not printed or saved.
- The case is the one in `tools/testnet/cases.mjs`, unchanged: 1000 data entries (a data entry
  is a sub-entry), built in ten transactions of 100 operations, then a plan that adds one
  signer, with a balance of 5,015,001,000 stroops, far more than the reserve needs. The
  expected result is from SignerReach's specification, not from the library.

## What was observed

- **The account reached its exact state**: 1000 sub-entries and the target balance. Had it not,
  the case would have been unusable.
- **The library's prediction was written before the plan was submitted.** It was written at
  05:10:57Z, and the ledger that holds the transaction closed at 05:10:59Z.
- **The network included the transaction in ledger 5963803 and failed it** with `tx_failed` and
  `op_too_many_subentries`, and charged 100 stroops. The account's balance fell by exactly 100,
  from 5,015,001,000 to 5,015,000,900, so the ledger's fee and the balance agree. The account
  still has 1000 sub-entries and the same signers.
- The prediction, the specification and the network agree on the outcome, the reason, the
  failing operation, the fee and the account afterwards.

**What this adds.** With the first pass's `sub1000-low`, both 1000-sub-entry cases now have a
record. With less than a reserve available the limit is reported first (`sub1000-low`), and
with plenty of balance the limit stops the signer all the same (`sub1000-rich`). The limit
applies at 1000 sub-entries whatever the balance.

## What this does not show

- One case, on one network state, run once. It is not confirmation across conditions.
- Anything about Mainnet, a base reserve other than 5,000,000 stroops, surge pricing, or
  protocols other than 30.
- Which of the 20-signer limit and the 1000-sub-entry limit is checked first. That still comes
  from the stellar-core source only.

## Files

| File | Content |
|---|---|
| `results.json` | Everything the run recorded, including the balance before and after the transaction. |
| `predictions.jsonl` | The prediction with the time it was written. |

Testnet is reset from time to time, so the transaction below may not be readable from the
network later. These files are the record.

## All cases

Cases run: 1 of 1. Matched: 1. Differed: 0. Observation only: 0. Unverified: 0. Unusable: 0.

| Case | Tier | Balance (stroops) | Sub-entries | Transaction | Library predicted | Network did | Result codes | Ledger | Comparison |
|---|---|---|---|---|---|---|---|---|---|
| sub1000-rich | 3 | 5015001000 | 1000 | add-d | failed/too_many_subentries fee 100 | failed/too_many_subentries fee 100 | `tx_failed`, `op_too_many_subentries` | 5963803 | match |

## Transaction hashes

| Case | Transaction | Hash |
|---|---|---|
| sub1000-rich | add-d | `4d245350eef4386a9e5178bfe19a96ac27e973550f1282befb4fa1b9963b7435` |
