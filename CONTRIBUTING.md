# Contributing

Thank you for looking. Please read the status first: this is an experiment with no
demonstrated demand. The most useful contribution right now is telling us whether
you would call it, and what you would need it to cover.

## Setup

Node 22.18 or newer (it runs TypeScript directly), then:

```
npm ci
npm run typecheck
npm test
node scripts/mutation-check.mjs
```

## The rule for changing a rule

The rules come from the
[SignerReach specification](https://github.com/signerreach/signerreach/blob/main/docs/SPEC.md)
(R10 to R15). A change to what counts as accepted or failed lands in this order, or
not at all:

1. The specification and its evidence in SignerReach, with the stellar-core source
   read or a Testnet run at the exact boundary.
2. The same change in SignerReach's code and fixtures.
3. A release of SignerReach, because the vectors here are generated from a
   published binary.
4. Then this library: its code, its rule tests, and regenerated vectors
   (`npm run vectors`, which needs the binary; see [vectors/README.md](vectors/README.md)).

Do not edit `vectors/oracle.json` by hand. CI regenerates it from the published
binary and fails if it differs.

## Adding an operation

A new operation (a trust line, an offer, a data entry) needs a rule written down
first, with its source and what was observed on a network. Until then the README's
"What it does not do" list stays true. A pull request that adds an operation without
that will be asked for it.

## Every bug fix and every new rule needs

- a test in `test/rules.test.ts` with numbers worked out from the specification, not
  copied from the code's output;
- if it changes a check, a bug-injection entry in `scripts/mutation-check.mjs` that
  the new test kills. A result in which every mutant dies on the first try is
  treated as suspect until you have seen one survive.

## Conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
