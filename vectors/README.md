# Agreement vectors

`oracle.json` holds 637 cases. Each one is an account, a plan, and what the
**published SignerReach v0.1.3 binary** reported for it:

- 37 hand-picked boundary cases (the reserve and fee fixtures of the SignerReach
  specification, plus own-key, 20-signer, sponsorship and low-fee cases, and the fee-range
  and own-key fixtures of v0.1.3 on their boundaries to the stroop), and
- 600 seeded random cases (seed 20261127). In about four of five, the balance is set
  a few stroops to a few hundred stroops either side of a reserve or fee boundary;
  the rest are random. They cover 81 different base reserves, sponsorship counts,
  selling liabilities, explicit and assumed fees, and sub-entry counts near 1000.

Keys are an index into the `keys` list at the top of the file (index 0 is the
account). Amounts are decimal strings in stroops.

The file records, for each case, the verdict, and for each transaction the result
(`accepted`, `failed_to_apply`, `rejected`, `undecided`), the fee and whether it was assumed
(both `null` for a transaction refused for naming the account's own key, which the report
gives no fee), the available balance before it, and the codes; plus the balance, sub-entry count,
available and minimum balance afterwards. The tests compare all of that.

Authorization is made trivial on purpose (master weight 255, all thresholds 1, the
master signs), so that only the balance rules decide the outcome.

## What this is and is not

It checks that two implementations of the same rules agree. It is not evidence about
the Stellar network. For what has been observed on a network, see the table in the
main README.

## Regenerate or re-check

You need the published binary. Download it from the
[v0.1.3 release](https://github.com/signerreach/signerreach/releases/tag/v0.1.3),
check its SHA-256 against the `.sha256` file beside it, and unpack it under `.oracle/`
(or point `SIGNERREACH_BIN` at it):

```
npm run vectors        # rewrite vectors/oracle.json
npm run vectors:check  # regenerate in memory and fail if the file differs
```

The generator refuses to run unless the binary reports `signerreach 0.1.3`, and it
stops with an error, rather than skipping, if the binary refuses an input.

CI downloads the Linux binary and runs `vectors:check`, with the archive's SHA-256
pinned in the workflow.
