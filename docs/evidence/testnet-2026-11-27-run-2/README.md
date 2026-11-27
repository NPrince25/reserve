# The library against Stellar Testnet, run 2, 2026-11-27 (tiers 1 and 2, corrected tool)

The same 31 cases as [run 1](../testnet-2026-11-27/README.md), run again about
fifteen minutes later with the corrected tool. Run 1 found that the tool mislabelled two
cases (see its note), so this record exists to correct them, to check that the other 29
results repeat, and to add one thing run 1 did not have: for **every** transaction, how far
the account's balance actually fell. Run 1 is left as it was produced.

**Twenty-five cases matched, five differed, one was recorded as an observation, and none was
unusable. Every case has the same status as in run 1, and the library's 31 predictions are
identical to run 1's.**

## What was run

- Date and time: 2026-11-27T18:36:15Z to 18:47:15Z.
- Network: Stellar Testnet, protocol **30** at the start and at the end, ledgers
  5956186 to 5956318. Horizon `30.0.1-6f7cff3903be1df4fb980a12910a1313c5d7d8dd`, core
  `stellar-core 30.0.0 (0e49751aa9ddf892302cca02cea7f3f5d97df9f1)`. Base reserve 5,000,000
  stroops and base fee 100 stroops, read at the start and checked by the tool.
- Tool: [`tools/testnet`](../../../tools/testnet/README.md) at commit
  `7fd31d59b1286edc69893b162bf076b98180fd1e`, with a clean working tree (recorded in
  `results.json`), `@stellar/stellar-sdk` 17.4.0, Node v24.16.0. Keys were generated in
  memory for each case and are not printed or saved.
- How a case works is the same as in run 1. What changed in the tool: a `tx_failed` with no
  ledger record, and a balance that did not move, is a refusal at submission and not a
  failure in a ledger; the balance before and after each transaction is recorded and must
  agree with the ledger's fee, or the case is counted as unverified; and the number of
  lookups recorded is the number made.

## What this run adds

**The two own-key cases are now classified correctly.** Adding or removing the account's own
key (`own-key-add`, `own-key-remove`) was refused at submission with `tx_failed` and
`op_bad_signer`. No ledger record appeared after twelve lookups, two seconds apart, and the
balance did not move (20,001,000 before and after). They are therefore **rejected, not failed
in a ledger, and no fee was charged**. The library predicted that they would fail in a ledger
and keep the fee, so these two differ on the outcome and on the fee charged. Run 1's raw
data showed the same thing (an unchanged balance); its tool labelled it wrongly.
This is the only place where SignerReach's specification, whose expectation for these cases
is "fails when applied", disagrees with the network: 2 of the 24 cases that have an
expectation. The cross-check that reported no disagreement in run 1 reports these two now.

**The balance confirms the fee in every transaction.** Of the 32 transactions, 31 have a
fee figure in the ledger, and in all 31 it equals how far the balance fell. There are no
mismatches. The remaining one is the bid of 99 stroops, refused outright with no ledger
record, whose balance fell by 0. In particular, the three accepted fee-bid cases
(`fee-bid-101-avail-101`, `fee-bid-1000-avail-1000`, `fee-bid-1000-avail-1001`) were each
charged **100** stroops by the ledger and by the balance, while the library predicted 101,
1000 and 1000. That is difference 1 of run 1, now confirmed by the balance and not only by
the ledger's record.

**Repeatability.** For 29 of the 31 cases the network's answer (outcome, reason, fee) is
identical in the two runs. The other two are the own-key cases, where the network behaved
identically and only the tool's label changed. The library's predictions are the same in both
runs for all 31 cases. For the 23 cases whose plan reached a ledger, the prediction was
written before that ledger's close time. The other 8 were refused at submission, so there is
no ledger time, and the ordering rests on the tool's code.

## What this does not show

The same as run 1:

- Anything about Mainnet, any base reserve other than 5,000,000 stroops, surge pricing, or
  protocols other than 30. Two runs about fifteen minutes apart on one network state are
  repetition, not confirmation across conditions.
- The 1000 sub-entry limit, selling liabilities and sponsorship (tier 3, not run).
- Any operation other than a signer change.
- That a plan the library calls accepted will succeed in general.

## Files

| File | Content |
|---|---|
| `results.json` | Everything the run recorded, including the balance before and after each transaction. |
| `predictions.jsonl` | Each prediction with the time it was written. |

Testnet is reset from time to time, so the transactions below may not be readable from the
network later. These files are the record.

## All cases

Cases run: 31 of 31. Matched: 25. Differed: 5. Observation only: 1. Unverified: 0. Unusable: 0.

| Case | Tier | Balance (stroops) | Sub-entries | Transaction | Library predicted | Network did | Result codes | Ledger | Comparison |
|---|---|---|---|---|---|---|---|---|---|
| sr-fx-10a | 1 | 20000100 | 1 | add-d | accepted fee 100 | accepted fee 100 | none | 5956190 | match |
| sr-fx-10b | 1 | 20000099 | 1 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5956194 | match |
| sr-fx-11a | 1 | 20000200 | 2 | swap | accepted fee 200 | accepted fee 200 | none | 5956198 | match |
| sr-fx-11b | 1 | 20000200 | 2 | swap | failed/low_reserve fee 200 | failed/low_reserve fee 200 | `tx_failed`, `op_low_reserve`, `op_success` | 5956201 | match |
| sr-fx-12 | 1 | 15000100 | 1 | reweight | accepted fee 100 | accepted fee 100 | none | 5956205 | match |
| sr-fx-14 | 1 | 15000099 | 1 | reweight | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| sr-fx-17 | 1 | 15000150 | 1 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5956213 | match |
|  |  |  |  | reweight | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| sweep-n0-exact | 1 | 15000100 | 0 | add-d | accepted fee 100 | accepted fee 100 | none | 5956218 | match |
| sweep-n0-short | 1 | 15000099 | 0 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5956221 | match |
| sweep-n2-exact | 1 | 25000100 | 2 | add-d | accepted fee 100 | accepted fee 100 | none | 5956225 | match |
| sweep-n2-short | 1 | 25000099 | 2 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5956229 | match |
| sweep-n5-exact | 1 | 40000100 | 5 | add-d | accepted fee 100 | accepted fee 100 | none | 5956233 | match |
| sweep-n5-short | 1 | 40000099 | 5 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5956236 | match |
| fee-bid-101-avail-100 | 1 | 15000100 | 1 | reweight (bid 101) | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| fee-bid-101-avail-101 | 1 | 15000101 | 1 | reweight (bid 101) | accepted fee 101 | accepted fee 100 | none | 5956245 | differ (fee_charged) |
| fee-bid-1000-avail-500 | 1 | 15000500 | 1 | reweight (bid 1000) | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| fee-bid-1000-avail-999 | 1 | 15000999 | 1 | reweight (bid 1000) | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| fee-bid-1000-avail-1000 | 1 | 15001000 | 1 | reweight (bid 1000) | accepted fee 1000 | accepted fee 100 | none | 5956258 | differ (fee_charged) |
| fee-bid-1000-avail-1001 | 1 | 15001001 | 1 | reweight (bid 1000) | accepted fee 1000 | accepted fee 100 | none | 5956261 | differ (fee_charged) |
| three-ops-avail-299 | 1 | 15000299 | 1 | three | rejected/insufficient_balance fee 0 | rejected/insufficient_balance fee 0 | `tx_insufficient_balance` | none | match |
| three-ops-avail-300 | 1 | 15000300 | 1 | three | accepted fee 300 | accepted fee 300 | none | 5956270 | match |
| own-key-add | 1 | 20001000 | 1 | own | failed/bad_signer fee 100 | rejected/bad_signer fee 0 | `tx_failed`, `op_bad_signer` | none | differ (outcome, fee_charged) |
| own-key-remove | 1 | 20001000 | 1 | own | failed/bad_signer fee 100 | rejected/bad_signer fee 0 | `tx_failed`, `op_bad_signer` | none | differ (outcome, fee_charged) |
| weight-0-non-signer | 1 | 15000100 | 1 | noop | accepted fee 100 | accepted fee 100 | none | 5956289 | match |
| rollback-3-ops | 1 | 20000300 | 2 | three | failed/low_reserve fee 300 | failed/low_reserve fee 300 | `tx_failed`, `op_success`, `op_success`, `op_low_reserve` | 5956293 | match |
| fee-bid-below-minimum | 1 | 15001000 | 1 | low (bid 99) | unknown/fee_below_assumed_minimum fee 0 | other/other:tx_insufficient_fee fee none | `tx_insufficient_fee` | none | observed |
| cap-21st-ample | 2 | 115001000 | 20 | add-d | failed/too_many_signers fee 100 | failed/too_many_signers fee 100 | `tx_failed`, `op_too_many_signers` | 5956302 | match |
| cap-21st-lowbal | 2 | 110000100 | 20 | add-d | failed/too_many_signers fee 100 | failed/too_many_signers fee 100 | `tx_failed`, `op_too_many_signers` | 5956306 | match |
| cap-19-exact | 2 | 110000100 | 19 | add-d | accepted fee 100 | accepted fee 100 | none | 5956310 | match |
| cap-19-short | 2 | 110000099 | 19 | add-d | failed/low_reserve fee 100 | failed/low_reserve fee 100 | `tx_failed`, `op_low_reserve` | 5956313 | match |
| cap-20-swap | 2 | 110000200 | 20 | swap | accepted fee 200 | accepted fee 200 | none | 5956317 | match |

## Transaction hashes

| Case | Transaction | Hash |
|---|---|---|
| sr-fx-10a | add-d | `04c66eb9c53a6d66b62b55eca7dfe366f339f69094a471417e6a6c5b8e812982` |
| sr-fx-10b | add-d | `42dac730ba27af2f2965b297a971361d65b7a071f32f31a222628753077e42c4` |
| sr-fx-11a | swap | `c68c0e9313cc9f676ccbb1f9ba4478a670bc5922aa25d7a5f2523b505d13f7e7` |
| sr-fx-11b | swap | `d513cae4737bfb51ec9a292e4465e6ad920fe07d8516b4d3314482644379598e` |
| sr-fx-12 | reweight | `522b776b7d7b8b63716afac79d629c69b789ad59f4ff362788dc0be4d054fca8` |
| sr-fx-14 | reweight | `5d09290892511cbb6bbe0e30b1c0450e7eb477450114e0b7b0255e67b1784be2` |
| sr-fx-17 | add-d | `57172a44898c19a4d5ad54f80587e092fa3ff3b08ee47e4cb5d814504b0c7796` |
| sr-fx-17 | reweight | `2ed2e81604dbf8de5bacfe5fde6cf959411fc9e9300a71a14e386d1302b48db9` |
| sweep-n0-exact | add-d | `72c84d7346827f0ff60beee6c632061233f68b5c38e9f60e001c7bd0fd8d9b91` |
| sweep-n0-short | add-d | `412a0e5a4f9d50b56b3f0eaa70a3fd32e239a115e8c5c71ca1192942f5c307f1` |
| sweep-n2-exact | add-d | `dac5eb1c874cb95e7e3e7bc87bab18028f06aef02afe824f01eae2cfffdb1e15` |
| sweep-n2-short | add-d | `c022ab0f8aa9c5f7aaeba4b3aa958f2fd0a164fdc0960868fdd50854dbaf12e5` |
| sweep-n5-exact | add-d | `bc939a855d9c2f58cb21331d18094f588a5482461b88cdf768c0b8e806000d79` |
| sweep-n5-short | add-d | `56397686fba1d39ae15907d4603873766b1a86996bb0378965e7c97d69843426` |
| fee-bid-101-avail-100 | reweight | `c2a225270cbf75c02054ada5502b9f5782372109604eb46f99ef2a3a1f226191` |
| fee-bid-101-avail-101 | reweight | `e1b37c022da23a2bd03509fab7fe41972fb410e251fb1d163651bc530922231f` |
| fee-bid-1000-avail-500 | reweight | `c6f58e68d04868d528d9590845ef3cc6dac405ca19014c9b97afffac445d55fc` |
| fee-bid-1000-avail-999 | reweight | `a4cddafd1b20e85c980012893802ed56b0f4beb318f8e7539d0dab65cb0333cb` |
| fee-bid-1000-avail-1000 | reweight | `b58e694fba7a5e81b680ade2f44c0d76e550283f4e695d4966c875d25bb9d33e` |
| fee-bid-1000-avail-1001 | reweight | `c57d78228beff0ec8ecb15ac06c3004c097b613f62b3046b3190c0ccd5e5a543` |
| three-ops-avail-299 | three | `1fa5b6876b28fcb2e73f2b48ed08fe1e0feac1f10071ec42f9f35e802853a9d9` |
| three-ops-avail-300 | three | `cb1087eab8f2ab65d5f02224ba9aa3ba911af2b5ef8494ad2a36ec153625cbd4` |
| own-key-add | own | `516b40fd8db0f7f2bd2510545bf167570b7a5bd2dd9c1493d7920aa504dfa7cd` |
| own-key-remove | own | `ca3837ad14bbaa38f0bbb86ee2be47e581f4c8e3e647b6653928e01c2bc4cbc6` |
| weight-0-non-signer | noop | `fbd33711a879177bdf2446b59322621343f134719d493a2c0d6afa2c4cab2478` |
| rollback-3-ops | three | `65829834dac0f92e4c2cb027d1268180f64eb0e5386b1daa65484701f24ca359` |
| fee-bid-below-minimum | low | `f8cccc6707539c2a02341ec79a11707799acad4f3295899b6368185f6578ba79` |
| cap-21st-ample | add-d | `8e0da6b68ed9223248316b4dba93ac803a95e21ffc042fbe278495155c09087b` |
| cap-21st-lowbal | add-d | `857c447c9695f79c34d39f775127e6b3a91d5e02e1c8a44aa2d965e0dc2ea487` |
| cap-19-exact | add-d | `b01c0f4331ea8d6b54e3d28965f3e3804508d6a69f666e5d82e0d17f53c7a73c` |
| cap-19-short | add-d | `248ef15d636b878d2d5b0b71fdc57ff6b73ee1cbd4561f75c6ad05733bc5546c` |
| cap-20-swap | swap | `54fdc3382017f4b83eedfc4b427db9bae93eb088b3f5ff857390e1c4b3ce8917` |
