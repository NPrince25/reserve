# The library against Stellar Testnet, tiers 1 and 2, after 0.1.1 (2026-11-30)

The 31 cases of tiers 1 and 2, run again with the predictions of 0.1.1, which follow SignerReach v0.1.3 (the fee is a range, R13; the account's own key is refused at submission, R15).

**Result: 30 matched, 0 differed, 1 was an observation only, 0 were unusable.** The two earlier runs of 2026-11-27, made with the 0.1.0 predictions, had 25 matched and 5 differed.

## What was run

- Time: 2026-11-30T08:19:49Z to 08:31:00Z.
- Network: Stellar Testnet, protocol **30** at the start and at the end, ledgers 6000628 to 6000762 (the 32 submitted transactions are in 6000633 to 6000762). Horizon `30.0.1-6f7cff3903be1df4fb980a12910a1313c5d7d8dd`, core `stellar-core 30.0.0 (0e49751aa9ddf892302cca02cea7f3f5d97df9f1)`. Base reserve 5,000,000 stroops and base fee 100 stroops, read at the start and checked by the tool.
- Tool: [`tools/testnet`](../../../tools/testnet/README.md) at commit `bc9436ae3ad55bc75814ea9d8e74d88eb371e049`, clean working tree (recorded in `results.json`), Node v24.16.0. Keys were generated in memory and are not printed or saved. Each prediction was written to `predictions.jsonl` before its plan was submitted.
- Files: `predictions.jsonl`, `results.json`.

## The five cases that differed in 0.1.0

| Case | 0.1.0 predicted | 0.1.1 predicts | Network | Result |
|---|---|---|---|---|
| `fee-bid-101-avail-101` | accepted, fee 101 | accepted, fee 101 (the whole bid; the range is 100 to 101) | accepted, fee **100** | match, fee inside the range |
| `fee-bid-1000-avail-1000` | accepted, fee 1000 | accepted, fee 1000 (range 100 to 1000) | accepted, fee **100** | match, fee inside the range |
| `fee-bid-1000-avail-1001` | accepted, fee 1000 | accepted, fee 1000 (range 100 to 1000) | accepted, fee **100** | match, fee inside the range |
| `own-key-add` | failed `bad_signer`, fee 100 | rejected `own_key_as_signer`, fee 0 | refused at submission (`tx_failed`, `op_bad_signer`), fee 0 | match |
| `own-key-remove` | failed `bad_signer`, fee 100 | rejected `own_key_as_signer`, fee 0 | refused at submission, fee 0 | match |

The balance afterwards also matched in each case, with the amount the network charged below the bid added back (the library's balance assumes the whole bid).

## What this does and does not show

- It shows that 0.1.1 agrees with Testnet on the cases that 0.1.0 got wrong. The other 25 matched cases still match, and the one observation is unchanged.
- **It is not independent of the fix.** The 0.1.1 predictions for these five cases were written after the 2026-11-27 results were known, and the cases are the same cases. This is a replication of the behaviour already seen, not a test of a prediction made blind.
- **The new `unknown` result was not exercised.** No case in tiers 1 and 2 has an outcome that differs between the lowest charge and the whole bid. A case such as adding a signer with a bid of 1000 at 20,000,500 stroops would be `unknown`; the network would most likely charge 100 and accept it, which would be consistent with `unknown` but would not test it.
- **Still not observed:** a surge-priced ledger, so no charge above 100 stroops for each operation. The own-key check's order against the fee check is from the source only.
- The one observation is `fee-bid-below-minimum` (a bid of 99): the library says `unknown`, and the network refused it with `tx_insufficient_fee`.
- One network state, one run.
