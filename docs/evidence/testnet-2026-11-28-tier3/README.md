# The library against Stellar Testnet, tier 3, 2026-11-28 (first pass)

> **The one unusable case, `sub1000-rich`, was run again from the corrected tool, and it
> matched.** That record is in
> [`../testnet-2026-11-28-tier3-rerun/`](../testnet-2026-11-28-tier3-rerun/README.md). This
> note and its files are left as the first pass produced them.

Ten cases for rules that, until now, came from the stellar-core source only: the 1000
sub-entry limit, selling liabilities and sponsorship. For each, the library predicted the
plan **from a read of the account**, the prediction was written down **before** anything
was submitted, and then the plan was submitted. **Nine cases matched, none differed, and one
was unusable** because of a fault in the tool, described below. The library agreed with the
network in every case that produced a record.

## What was run

- Date and time: 2026-11-28T04:41:08Z to 04:49:59Z.
- Network: Stellar Testnet, protocol **30** at the start and at the end, ledgers
  5963444 to 5963551. Horizon `30.0.1-6f7cff3903be1df4fb980a12910a1313c5d7d8dd`, core
  `stellar-core 30.0.0 (0e49751aa9ddf892302cca02cea7f3f5d97df9f1)`. Base reserve 5,000,000
  stroops and base fee 100 stroops, read at the start and checked by the tool.
- Tool: [`tools/testnet`](../../../tools/testnet/README.md) at commit `41de839`, with a clean
  working tree (recorded in `results.json`), `@stellar/stellar-sdk` 17.4.0, Node v24.16.0.
  Keys were generated in memory for each case and are not printed or saved.
- The expected result of each case is from SignerReach's specification, typed into
  `tools/testnet/cases.mjs`, not read from the library.

## How the state was built

Each account was created with an exact balance, then brought to the state its case needs with
ordinary operations, and read back. **The case counts only if every figure it promises is
exactly right** (balance, sub-entries, selling liabilities, number sponsoring, number
sponsored). All ten reached their state.

| Cases | How the state was built |
|---|---|
| `sub1000-rich`, `sub1000-low` | 1000 data entries, in ten transactions of 100 operations. A data entry is a sub-entry. |
| `sub999-exact`, `sub999-short` | 999 data entries. |
| `liab-exact`, `liab-short` | A trust line to an asset of a throwaway issuer, and an offer to sell 0.1 lumens for it. The offer cannot match anything, so it stays open, and its amount, 1,000,000 stroops, is the account's native selling liabilities. The account has 2 sub-entries. |
| `spons-sponsor-*` | The account under test sponsors a data entry of another account, inside a sandwich of begin and end operations that both accounts sign. It then has 0 sub-entries and sponsors 1. |
| `spons-sponsored-*` | A sponsor creates a data entry for the account under test inside the same kind of sandwich. The account then has 1 sub-entry, sponsored, and pays no setup fee. |

## What was observed

**The 1000 sub-entry limit is checked before the reserve.** An account with 1000 sub-entries
and less than one reserve available, asked to add a signer, got `op_too_many_subentries`, not
`op_low_reserve` (`sub1000-low`). One case. Together with the 20-signer case of the earlier
runs, both limits were seen to come before the reserve. **Which limit comes first was not
tested**, because it needs an account with 20 signers and 980 other entries.

**The 1000th sub-entry is allowed.** With 999 sub-entries, a new signer at exactly one
reserve plus the 100-stroop fee above the minimum was accepted, and one stroop less failed with `op_low_reserve`
(`sub999-exact`, `sub999-short`). The limit stops an account from going above 1000, not from
reaching it.

**Selling liabilities come out of the available balance, stroop for stroop.** With selling
liabilities of 1,000,000 stroops, a new signer was accepted at exactly the minimum plus those
liabilities plus one reserve plus the fee, and failed by one stroop less (`liab-exact`,
`liab-short`).

**Sponsorship moves the minimum balance by one reserve each way.** An account that sponsors
one entry needed one reserve more, and an account whose entry is sponsored needed one reserve
less, to add a signer, at the exact boundary and one stroop short, in all four cases
(`spons-sponsor-*`, `spons-sponsored-*`). This was one sponsored data entry in each
direction; it does not show that the formula holds for other counts or for other kinds of
sponsored entries.

**The balance confirms the fee in every transaction.** All 9 transactions that were submitted
have a fee in the ledger, and in all 9 it equals how far the balance fell. No mismatches.
In all 9, the prediction was written before the ledger that holds the transaction closed.
There was no difference between the library and the network, and none between the
specification and the network.

## The unusable case: `sub1000-rich`

The setup reached 1000 sub-entries, the library predicted `failed` with `too_many_subentries`
and a fee of 100, and that prediction was written at 04:43:06Z, **before** the plan
transaction was sent. The plan transaction was then sent and **was included in ledger
5963470 and failed**, but the tool never recorded the network's answer. After the network
returned its error, the tool looked the transaction up with a plain read that failed once
(`fetch failed`), and the failure was not retried, so the case was aborted. The record holds
the prediction and the state before, and no transaction.

**This is a fault in the tool, not in the library or the network, and the case counts as
unusable.** For information only, I read the transaction from Horizon afterwards, and it is
not part of the tool's record: hash
`158c8f30425ac2c406d69e6785bdc2e985d70bc175da26cfc73dd0f5c1c33994`, ledger 5963470,
`fee_charged` 100, not successful, and the result decoded with the SDK is `tx_failed` with
`op_too_many_subentries`; the account's balance was 100 stroops below its target. That is what
the library predicted. Because it was recovered by hand and not by the tool, it is not counted
as a match.

The tool has been corrected: reads are retried, a read that still fails no longer throws
away a case after its transaction was sent, and the final reading can no longer stop the
results from being saved. The case will be run again, from the corrected tool, as a separate
record. This record is left as it was produced.

## What this does not show

- Anything about Mainnet, any base reserve other than 5,000,000 stroops, surge pricing, or
  protocols other than 30.
- Which of the signer limit and the sub-entry limit is checked first.
- Sponsorship counts above 1, sponsored entries other than data entries, or a signer added
  inside a sponsorship sandwich.
- Selling liabilities from anything other than one native-selling offer, and no buying
  liabilities.
- That a plan the library calls accepted will succeed in general: this is one pass on one
  network state.

## Files

| File | Content |
|---|---|
| `results.json` | Everything the run recorded: run information, and for each case the account before and after, the prediction, each submission, and the comparisons. |
| `predictions.jsonl` | Each prediction with the time it was written. |

Testnet is reset from time to time, so the transactions below may not be readable from the
network later. These files are the record.

## All cases

Cases run: 10 of 10. Matched: 9. Differed: 0. Observation only: 0. Unverified: 0. Unusable: 1.

| Case | Tier | Balance (stroops) | Sub-entries | Transaction | Library predicted | Network did | Result codes | Ledger | Comparison |
|---|---|---|---|---|---|---|---|---|---|
| sub1000-rich | 3 | 5015001000 | - | - | - | - | - | - | unusable (fetch failed) |
| sub1000-low | 3 | 5010000100 | 1000 | add-d | failed/too_many_subentries fee 100 | failed/too_many_subentries fee 100 | `tx_failed`, `op_too_many_subentries` | 5963490 | match |
| sub999-exact | 3 | 5010000100 | 999 | add-d | accepted fee 100 | accepted fee 100 | none | 5963505 | match |
| sub999-short | 3 | 5010000099 | 999 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5963520 | match |
| liab-exact | 3 | 26000100 | 2 | add-d | accepted fee 100 | accepted fee 100 | none | 5963525 | match |
| liab-short | 3 | 26000099 | 2 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5963530 | match |
| spons-sponsor-exact | 3 | 20000100 | 0 | add-d | accepted fee 100 | accepted fee 100 | none | 5963535 | match |
| spons-sponsor-short | 3 | 20000099 | 0 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5963540 | match |
| spons-sponsored-exact | 3 | 15000100 | 1 | add-d | accepted fee 100 | accepted fee 100 | none | 5963545 | match |
| spons-sponsored-short | 3 | 15000099 | 1 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5963550 | match |

## Transaction hashes

| Case | Transaction | Hash |
|---|---|---|
| sub1000-low | add-d | `fdd818bc4d8049aa0373344e586fa71d50ad4b43dcf2e94ad82b6f3c56d78867` |
| sub999-exact | add-d | `d1848e6283289a6e6e255d3895e83acc854a6c5acd45c040db5520553af6e207` |
| sub999-short | add-d | `fb925ec2a0f44b3853571b61c31624145a05124a31c6b3bab5a1babdbbaef39c` |
| liab-exact | add-d | `92bbfbc7a11ffa227408f892edf063257b690d59e83e7208e00e04951944cc2a` |
| liab-short | add-d | `a32d140c5162b7e316d794f287cb03b0a404c5fa2566631d66c9ff69d3fc3eeb` |
| spons-sponsor-exact | add-d | `cf81fb522fb249eb0124ac9295e7f89900d1d94bb4a7733c7e165b6711493088` |
| spons-sponsor-short | add-d | `77f42681339289a315f715c4c7c2eb78e4d5a9ac9812188bd4e830600938bdef` |
| spons-sponsored-exact | add-d | `9aea3b5cef0e1aa2af5f3f6d6a054792409b7f7e13f95a742f72f7ea19eb3453` |
| spons-sponsored-short | add-d | `f11fada46b8fbe948c2851292599584bbd3f590ab8a9ce80f5cb9488d96bb48c` |
