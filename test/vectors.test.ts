import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { checkPlan, type Account, type Transaction, type TransactionResult } from "../src/index.ts";

// vectors/oracle.json was produced by running the published SignerReach v0.1.3
// binary on each input (scripts/generate-vectors.mjs). This test makes the
// library agree with that binary on every field the binary reports.
// It checks consistency between two implementations of the same rules. It is
// not evidence about the Stellar network.

interface VectorFile {
  schema: string;
  keys: string[];
  cases: VectorCase[];
}
interface VectorCase {
  id: string;
  input: {
    account: {
      balance: string;
      selling_liabilities: string;
      subentry_count: number;
      num_sponsoring: number;
      num_sponsored: number;
      base_reserve: string;
      signers: number[];
    };
    transactions: { fee?: string; operations: { key: number; weight: number }[] }[];
  };
  expected: {
    verdict: "SAFE WITHIN SCOPE" | "UNSAFE" | "INCONCLUSIVE";
    codes: string[];
    first_fee_issue_transaction?: number;
    /** Transactions after an undecided one, which the binary lists without figures. */
    not_evaluated?: number;
    transactions?: {
      result: "accepted" | "failed_to_apply" | "rejected" | "undecided";
      /** Null for a transaction refused for naming the account's own key: the report has no fee for it. */
      fee: string | null;
      fee_assumed: boolean | null;
      available_before: string;
      codes: string[];
    }[];
    account_after?: {
      balance: string;
      subentry_count: number;
      available: string;
      minimum_balance: string;
    };
  };
}

const file = JSON.parse(
  readFileSync(fileURLToPath(new URL("../vectors/oracle.json", import.meta.url)), "utf8"),
) as VectorFile;

function accountOf(c: VectorCase): Account {
  const a = c.input.account;
  return {
    accountId: file.keys[0] as string,
    balance: BigInt(a.balance),
    sellingLiabilities: BigInt(a.selling_liabilities),
    subentryCount: a.subentry_count,
    numSponsoring: a.num_sponsoring,
    numSponsored: a.num_sponsored,
    baseReserve: BigInt(a.base_reserve),
    signers: a.signers.map((i) => file.keys[i] as string),
  };
}

function transactionsOf(c: VectorCase): Transaction[] {
  return c.input.transactions.map((t) => ({
    ...(t.fee === undefined ? {} : { fee: BigInt(t.fee) }),
    operations: t.operations.map((o) => ({ key: file.keys[o.key] as string, weight: o.weight })),
  }));
}

/** The result word and codes the binary uses for what the library reports. */
function asBinary(r: TransactionResult): { result: string; codes: string[] } {
  switch (r.outcome) {
    case "accepted":
      return { result: "accepted", codes: [] };
    case "rejected":
      return {
        result: "rejected",
        codes: [r.reason === "own_key_as_signer" ? "SR-APPLY-01" : "SR-RESERVE-01"],
      };
    case "failed":
      return { result: "failed_to_apply", codes: [r.reason === "low_reserve" ? "SR-RESERVE-01" : "SR-APPLY-01"] };
    case "unknown":
      if (r.reason === "fee_charge_changes_outcome") return { result: "undecided", codes: ["SR-STATE-01"] };
      throw new Error("a fee below the minimum has no counterpart in a report that evaluated the plan");
  }
}

describe("agreement with the published SignerReach v0.1.3 binary", () => {
  it("has the expected file and enough cases", () => {
    assert.equal(file.schema, "reserve.vectors/1");
    assert.ok(file.cases.length >= 600, `only ${file.cases.length} cases`);
  });

  for (const c of file.cases) {
    it(c.id, () => {
      const result = checkPlan(accountOf(c), transactionsOf(c));
      const want = c.expected;

      if (want.first_fee_issue_transaction !== undefined) {
        // The binary rejects the whole input. The library evaluates up to the
        // transaction with the low fee and stops there.
        assert.equal(result.complete, false);
        assert.equal(result.allAccepted, false);
        const stop = want.first_fee_issue_transaction as number;
        assert.equal(result.transactions.length, stop + 1);
        assert.equal(result.transactions[stop]?.outcome, "unknown");
        return;
      }

      // The verdict follows from the transaction results. The binary reports
      // INCONCLUSIVE here only for an undecided transaction (R13), where it stops.
      assert.equal(result.complete, want.verdict !== "INCONCLUSIVE");
      assert.equal(result.allAccepted, want.verdict === "SAFE WITHIN SCOPE");

      const wantTx = want.transactions as NonNullable<typeof want.transactions>;
      assert.equal(result.transactions.length, wantTx.length);
      assert.equal(result.transactions.length + (want.not_evaluated ?? 0), c.input.transactions.length);
      result.transactions.forEach((got, i) => {
        const w = wantTx[i] as (typeof wantTx)[number];
        const mapped = asBinary(got);
        assert.equal(mapped.result, w.result, `transaction ${i}: result`);
        assert.deepEqual(mapped.codes, w.codes, `transaction ${i}: codes`);
        if (w.fee !== null) {
          assert.equal(String(got.fee), w.fee, `transaction ${i}: fee`);
          assert.equal(got.feeAssumed, w.fee_assumed, `transaction ${i}: fee assumed`);
        }
        assert.equal(String(got.availableBefore), w.available_before, `transaction ${i}: available before`);
      });

      const after = want.account_after as NonNullable<typeof want.account_after>;
      assert.equal(String(result.account.balance), after.balance, "balance after");
      assert.equal(result.account.subentryCount, after.subentry_count, "sub-entries after");
      assert.equal(String(result.account.available), after.available, "available after");
      assert.equal(String(result.account.minimumBalance), after.minimum_balance, "minimum balance after");
    });
  }
});
