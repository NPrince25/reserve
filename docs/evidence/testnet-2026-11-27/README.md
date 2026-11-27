# The library against Stellar Testnet, 2026-11-27 (tiers 1 and 2)

> **Run 2, made with the corrected tool, is in
> [`../testnet-2026-11-27-run-2/`](../testnet-2026-11-27-run-2/README.md).** It classifies
> the two own-key cases correctly (rejected at submission, no fee) and repeats the other 29
> results. This note and its files are left as the first run produced them.

Thirty-one cases, each on a fresh account whose balance was set to an exact number of
stroops. For each, the library predicted the plan **from a read of the account**, the
prediction was written down **before** anything was submitted, and then the plan was
submitted. **Twenty-five cases matched, five differed, one was recorded as an
observation, and none was unusable.** The five differences are the most useful part of
this record. They show two things that the library, and SignerReach's specification, get
wrong. They are described below, and neither is fixed yet.

## What was run

- Date and time: 2026-11-27T18:10:21Z to 18:19:57Z.
- Network: Stellar Testnet, protocol **30** at the start and at the end, ledgers
  5955875 to 5955990. Horizon `30.0.1-6f7cff3903be1df4fb980a12910a1313c5d7d8dd`, core
  `stellar-core 30.0.0 (0e49751aa9ddf892302cca02cea7f3f5d97df9f1)`. Base reserve
  5,000,000 stroops and base fee 100 stroops, read from the ledger record at the start
  and checked by the tool. Ledger capacity use was low (0.24 when read earlier that day),
  so no surge pricing is expected, but this run did not measure it.
- Tool: [`tools/testnet`](../../../tools/testnet/README.md) at commit `60d8cec`, with a
  clean working tree (recorded in `results.json`), `@stellar/stellar-sdk` 17.4.0, Node
  v24.16.0. Keys were generated in memory for each case and are not printed or saved. Only
  public addresses, hashes and ledger numbers appear here.
- The expected result of a case that has one comes from the table in section 10 of
  SignerReach's specification, typed into `tools/testnet/cases.mjs`. It is not read from
  the library. The seven fee-bid cases and the below-minimum bid have no expectation: both
  answers are simply recorded.

## How a case works

1. A funder account (Friendbot) creates the account under test with its exact balance.
2. A setup transaction adds the signers the case needs.
3. The account is read back. If its balance or sub-entry count is not what the case needs,
   the case is unusable and does not count. None was.
4. The library's `Account` is built from that read, and `checkPlan` predicts the plan. The
   prediction is appended to `predictions.jsonl` before submission.
5. The plan is submitted one transaction at a time, then the account is read again.
6. The prediction and the network's answer are compared on the outcome, the reason, the
   failing operation, the fee charged, and the balance, sub-entry count and signers
   afterwards.

## What was observed

The table of all 31 cases, with ledgers and result codes, is at the end of this note. In
short:

**Matched (25).** The seven cases SignerReach recorded on 2026-11-23 (FX-10a, 10b, 11a, 11b,
12, 14, 17); the reserve boundary at 0, 2 and 5 sub-entries, exactly enough and one stroop
short; the three fee-bid cases the network rejected; a three-operation transaction at 299 and
300 stroops available; weight 0 for a key that is not a signer; a three-operation transaction that fails at the third operation, after
which the removal and the first addition had **not** taken effect; and the signer limit
(below).

**New network evidence for rules that were from the stellar-core source only.**

- *The signer limit is checked before the reserve.* An account with 20 additional signers
  and less than one reserve available, asked to add a 21st, got `op_too_many_signers`, not
  `op_low_reserve` (`cap-21st-lowbal`). One case. The position of the 1000 sub-entry limit
  in that order was not tested.
- *The 20-signer boundary.* The 20th signer was accepted at exactly one reserve and failed
  by one stroop short (`cap-19-exact`, `cap-19-short`). A swap at 20 signers, remove then
  add, was accepted (`cap-20-swap`). A 21st with plenty of balance failed with
  `op_too_many_signers` (`cap-21st-ample`).

**Difference 1: the network charges 100 stroops for each operation, not the bid.** The
"can the account pay" check is made against the bid. A bid of 101 with 100 available, and a
bid of 1000 with 500 or 999 available, were rejected with `tx_insufficient_balance`, and a
bid of 1000 with exactly 1000 available was accepted. The library predicted all of that
correctly. But in the three accepted fee-bid cases the network charged **100**, not the bid
(`fee-bid-101-avail-101`, `fee-bid-1000-avail-1000`, `fee-bid-1000-avail-1001`), and the
account was left with 1 to 900 stroops more than the library predicted. The library, like
SignerReach's specification, treats a bid as the fee charged. The error makes the library
pessimistic, never optimistic: it predicts a lower balance afterwards, which could make it
reject or fail a later transaction in the same plan that the network would accept. This was
seen on one network state with no surge pricing. Under surge the charge could be higher than
100 for each operation, and that was not tested.

**Difference 2: naming the account's own key as a signer is rejected at submission, not
failed in a ledger.** Adding or removing the account's own key (`own-key-add`,
`own-key-remove`) was refused with `tx_failed` and `op_bad_signer`, was **not** found in a
ledger, and left the balance unchanged (20,001,000 before and after), so **no fee was
charged**. The library, and SignerReach's specification, say such a transaction is included,
fails, and keeps its fee. The verdict, unsafe, is the same either way. The fee accounting and
the account afterwards are not.

**A flaw in the tool, found through difference 2.** The tool treated every `tx_failed` as a
transaction included in a ledger, so it labelled these two as `failed` with the fee
"unverified". The raw submission record in `results.json` shows what happened (no ledger
record, unchanged balance). In the table below their `Comparison` reads `unverified`, while
the case status is `differ` because the balance afterwards does not match. For the same
reason the cross-check inside `results.json` that compares the specification with the network
reports no disagreement, and for these two cases it should. Also, `absence_checks: 4` in
those records is a wrong label: for a `tx_failed` response the tool looked twelve times, two
seconds apart. The unchanged balance is the stronger evidence. The tool will be corrected and
the two cases re-run as a separate record. This record is left as it was produced.

**Observation: a bid of 99 stroops** was refused at submission with `tx_insufficient_fee` and
no ledger record (`fee-bid-below-minimum`). The library says `unknown` for this, so nothing
was compared. It is consistent with a minimum of 100 stroops for each operation on this
network at this time.

## What this does not show

- Anything about Mainnet, any base reserve other than 5,000,000 stroops, surge pricing, or
  protocols other than 30.
- The 1000 sub-entry limit, selling liabilities and sponsorship (tier 3, not run), and where
  the 1000 sub-entry limit sits in the order of checks.
- Any operation other than a signer change.
- That a plan the library calls accepted will succeed in general. This is one pass on one
  day: 31 cases, of which 25 agreed.
- Whether the absence of a ledger record for a rejected transaction can be relied on beyond
  these cases. Absence is cautious evidence. The unchanged balance is what shows that no fee
  was charged.

## Files

| File | Content |
|---|---|
| `results.json` | Everything the run recorded: run information, and for each case the account before and after, the prediction, each submission, and the comparisons. |
| `predictions.jsonl` | Each prediction with the time it was written. In the 23 cases whose plan reached a ledger, the prediction is earlier than that ledger's close time, which can be checked from `results.json`. In the other 8 (all refused at submission, so there is no ledger time), the ordering rests on the tool's code, which writes the prediction before it submits. |

Testnet is reset from time to time, so the transactions below may not be readable from the
network later. These files are the record.

## All cases

Cases run: 31 of 31. Matched: 25. Differed: 5. Observation only: 1. Unverified: 0. Unusable: 0.

| Case | Tier | Balance (stroops) | Sub-entries | Transaction | Library predicted | Network did | Result codes | Ledger | Comparison |
|---|---|---|---|---|---|---|---|---|---|
| sr-fx-10a | 1 | 20000100 | 1 | add-d | accepted fee 100 | accepted fee 100 | none | 5955879 | match |
| sr-fx-10b | 1 | 20000099 | 1 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5955882 | match |
| sr-fx-11a | 1 | 20000200 | 2 | swap | accepted fee 200 | accepted fee 200 | none | 5955885 | match |
| sr-fx-11b | 1 | 20000200 | 2 | swap | failed/low_reserve fee 200 | failed/low_reserve fee 200 | `tx_failed`, `op_low_reserve`, `op_success` | 5955888 | match |
| sr-fx-12 | 1 | 15000100 | 1 | reweight | accepted fee 100 | accepted fee 100 | none | 5955891 | match |
| sr-fx-14 | 1 | 15000099 | 1 | reweight | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| sr-fx-17 | 1 | 15000150 | 1 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5955898 | match |
|  |  |  |  | reweight | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| sweep-n0-exact | 1 | 15000100 | 0 | add-d | accepted fee 100 | accepted fee 100 | none | 5955903 | match |
| sweep-n0-short | 1 | 15000099 | 0 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5955905 | match |
| sweep-n2-exact | 1 | 25000100 | 2 | add-d | accepted fee 100 | accepted fee 100 | none | 5955909 | match |
| sweep-n2-short | 1 | 25000099 | 2 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5955912 | match |
| sweep-n5-exact | 1 | 40000100 | 5 | add-d | accepted fee 100 | accepted fee 100 | none | 5955915 | match |
| sweep-n5-short | 1 | 40000099 | 5 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5955918 | match |
| fee-bid-101-avail-100 | 1 | 15000100 | 1 | reweight (bid 101) | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| fee-bid-101-avail-101 | 1 | 15000101 | 1 | reweight (bid 101) | accepted fee 101 | accepted fee 100 | none | 5955925 | differ (fee_charged) |
| fee-bid-1000-avail-500 | 1 | 15000500 | 1 | reweight (bid 1000) | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| fee-bid-1000-avail-999 | 1 | 15000999 | 1 | reweight (bid 1000) | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| fee-bid-1000-avail-1000 | 1 | 15001000 | 1 | reweight (bid 1000) | accepted fee 1000 | accepted fee 100 | none | 5955936 | differ (fee_charged) |
| fee-bid-1000-avail-1001 | 1 | 15001001 | 1 | reweight (bid 1000) | accepted fee 1000 | accepted fee 100 | none | 5955939 | differ (fee_charged) |
| three-ops-avail-299 | 1 | 15000299 | 1 | three | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| three-ops-avail-300 | 1 | 15000300 | 1 | three | accepted fee 300 | accepted fee 300 | none | 5955946 | match |
| own-key-add | 1 | 20001000 | 1 | own | failed/bad_signer fee 100 | failed/bad_signer fee none | `tx_failed`, `op_bad_signer` | none | unverified |
| own-key-remove | 1 | 20001000 | 1 | own | failed/bad_signer fee 100 | failed/bad_signer fee none | `tx_failed`, `op_bad_signer` | none | unverified |
| weight-0-non-signer | 1 | 15000100 | 1 | noop | accepted fee 100 | accepted fee 100 | none | 5955965 | match |
| rollback-3-ops | 1 | 20000300 | 2 | three | failed/low_reserve fee 300 | failed/low_reserve fee 300 | `tx_failed`, `op_success`, `op_success`, `op_low_reserve` | 5955968 | match |
| fee-bid-below-minimum | 1 | 15001000 | 1 | low (bid 99) | unknown/fee_below_assumed_minimum fee 0 | other/other:tx_insufficient_fee fee none | `tx_insufficient_fee` | none | observed |
| cap-21st-ample | 2 | 115001000 | 20 | add-d | failed/too_many_signers fee 100 | failed/too_many_signers fee 100 | `tx_failed`, `op_too_many_signers` | 5955978 | match |
| cap-21st-lowbal | 2 | 110000100 | 20 | add-d | failed/too_many_signers fee 100 | failed/too_many_signers fee 100 | `tx_failed`, `op_too_many_signers` | 5955981 | match |
| cap-19-exact | 2 | 110000100 | 19 | add-d | accepted fee 100 | accepted fee 100 | none | 5955984 | match |
| cap-19-short | 2 | 110000099 | 19 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5955987 | match |
| cap-20-swap | 2 | 110000200 | 20 | swap | accepted fee 200 | accepted fee 200 | none | 5955990 | match |

## Transaction hashes

| Case | Transaction | Hash |
|---|---|---|
| sr-fx-10a | add-d | `c86f1e3858e7b80cbd4dc3510b11a6b3f669fe5719314eece1e7eb26f1a3027f` |
| sr-fx-10b | add-d | `b88a2bc4e853cd3c3fc3699c3bba49618eda590c278461632fb6841cd001437a` |
| sr-fx-11a | swap | `c751028fe3efeb8fa260e74e2466283b79e1c6dc322fc42498f5c32d4fd9c948` |
| sr-fx-11b | swap | `d765092949b11ff043be33fe767fe347f0426d45f98403b6d8c1d606f9844183` |
| sr-fx-12 | reweight | `a8e59f7266a57b591b16ba42437da13db9706bb3314da4be0f5f0efba12d2faf` |
| sr-fx-14 | reweight | `27f1900d6d25dbbb40cfcc593ee6996a63a8bc901e10cb63425ac4a35fe0ee4b` |
| sr-fx-17 | add-d | `292ffe4b4e05aab9047434e92059376acb73651b3cb493c92b2205eb7c1c791e` |
| sr-fx-17 | reweight | `e42437972b154df7fc6b94f4b8056bd065c602d9478ce0cfbcef1734e39a8cae` |
| sweep-n0-exact | add-d | `cb5e1616e3c9337cb76b3fef99fca7b4288a68d6b49ce4955d039875654d84a6` |
| sweep-n0-short | add-d | `9ad81c0008e3af79aad64a8c0789f658c020cdee4882238cfbd355b0fa931a21` |
| sweep-n2-exact | add-d | `5e9ea47e8b2737c4056f63b11ca918af5c47cd4ba83f405875352a45e1ed8408` |
| sweep-n2-short | add-d | `10cdadc1dd944329a3b6cee1038da5f2c5957b1c2ce6e25a91d49676b29d123f` |
| sweep-n5-exact | add-d | `fbff574129ba3becd59a5c2ed1041bcb705e6998880ae0aa7f376ca96f990d1f` |
| sweep-n5-short | add-d | `8f4c17d41ddbdd94f9fe892ec8579d864764eec922fdee41df0c58c4d5e86315` |
| fee-bid-101-avail-100 | reweight | `3e2361dd5747e99e3efca31a1d679705c66cb2a3dc46acd09afacc2a04385fbd` |
| fee-bid-101-avail-101 | reweight | `43e2a72f411e33ca6de01a5ced31c8cbf16be86662d86749d6183ce02ce90d73` |
| fee-bid-1000-avail-500 | reweight | `4f5e0b0fc512e89c9626548ccea8a9306c9c5e778ce5813c0ca9b56036896a3e` |
| fee-bid-1000-avail-999 | reweight | `91e78d33c6e7ff5dd700baba7a381996f1b5e7c31edd921463459d28214846cc` |
| fee-bid-1000-avail-1000 | reweight | `f1bdeaa3a79b9315a0e394e81210499b55cb03d8cd591ef71aae716ce28a7ad6` |
| fee-bid-1000-avail-1001 | reweight | `ea19568f7217c632b2d5ac390369ab6d55524b190aa407b42d66aa57f5a32710` |
| three-ops-avail-299 | three | `f3e8c5f9b49089825cf82b86d5bddea23adac6ebe46179e5b654857f860fd7ca` |
| three-ops-avail-300 | three | `888f7dfb6a6af3711d10fb922f0bbe33357c9aca07215af79199dbb6d9899a97` |
| own-key-add | own | `89417df67482a2fb4754371027372e1cd7b2fbd0ac8085cd1b219d2b84a19cd7` |
| own-key-remove | own | `69e971333a99a94658a1e641d88e69c0b71cf163352ee099f8b2a54aaf158f50` |
| weight-0-non-signer | noop | `e72e986e82b474e9c2d85de1971f8b5e58329b8954608a1149b6e5f284d8e049` |
| rollback-3-ops | three | `2ce1568a46a47af17f130939639da54dc218e67f7c1f7156576d5b1beb8feacc` |
| fee-bid-below-minimum | low | `d93286f0dc54e7e1279cbb501143238446d3a41826cfd423dea93913f283a0ff` |
| cap-21st-ample | add-d | `acc17b5701264b063121c6af2027b036ca89784d738f731fd9d19d64600de93e` |
| cap-21st-lowbal | add-d | `964b7e8b9e3ec57a2c40d8c9febd6cc4b163574b78847a7d17417936c923c3ae` |
| cap-19-exact | add-d | `648c7b237b3a868b746abea92392db2e8f11d7f410cdf2467089efbbb0b08dbe` |
| cap-19-short | add-d | `493f2d794ef6613564f3f447196991a43bcb5e6cb556ef67db8053148ab0d941` |
| cap-20-swap | swap | `a936b9a8e2e7750c694dc75f5fe2cb1fb074d7db71a5cd604c620626db19e9b7` |
