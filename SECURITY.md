# Security policy

This library tells a program whether a Stellar account can pay for a plan of signer
changes. A wrong "accepted" answer can lead someone to submit a transaction that
fails and still costs them its fee, so correctness problems are treated as security
problems here.

It is experimental and published to npm as a `0.x` package. Only the latest release is
supported.

## What to report privately

- **A false accepted result.** `checkPlan` reports `accepted` for a case where, with
  the same inputs, the Stellar network would reject the transaction or fail it. Please
  include the evidence, such as a Testnet transaction hash and the account's figures
  at that ledger.
- **A crash, an exception of the wrong kind, or unbounded time or memory on crafted
  input.** Input is untrusted.
- **A weakness in the build or CI**, such as a workflow that could run with more
  permissions than it needs.

## What to report in the open

Open an ordinary issue for everything else: unclear wording, a missing operation, or
a result that is too cautious.

## How to report

Use GitHub's private reporting: open the **Security** tab of this repository and
choose **Report a vulnerability**. Please do not open a public issue or pull request
for a vulnerability.

## What this policy does not promise

There is no independent audit, no response-time guarantee and no bounty. The
library does not handle keys, sign, submit transactions or make network requests.
