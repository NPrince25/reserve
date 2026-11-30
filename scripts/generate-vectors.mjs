// Builds vectors/oracle.json by running the PUBLISHED SignerReach v0.1.3 binary
// on many accounts and plans, and recording what it reports. The library's tests
// then have to agree with it field by field.
//
//   node scripts/generate-vectors.mjs           write vectors/oracle.json
//   node scripts/generate-vectors.mjs --check   regenerate and compare, write nothing
//
// The binary comes from SIGNERREACH_BIN, or from .oracle/ (see vectors/README.md).
// Agreement with this binary is a consistency check against an independent
// implementation of the same rules. It is NOT evidence about the Stellar network.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeAddress } from "./strkey.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "vectors", "oracle.json");
const EXPECTED_VERSION = "0.1.3";
const RELEASE_COMMIT = "20ae47564d3a415c48186999cccbbc70084fed9d";
const SEED = 20261127;
const RANDOM_CASES = 600;
const POOL = 32; // key 0 is the account itself

function binaryPath() {
  if (process.env.SIGNERREACH_BIN) return process.env.SIGNERREACH_BIN;
  const candidates = [
    join(ROOT, ".oracle", "signerreach-v0.1.3-x86_64-pc-windows-msvc", "signerreach.exe"),
    join(ROOT, ".oracle", "signerreach-v0.1.3-x86_64-unknown-linux-gnu", "signerreach"),
    join(ROOT, ".oracle", "signerreach-v0.1.3-aarch64-apple-darwin", "signerreach"),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error("no oracle binary found; set SIGNERREACH_BIN (see vectors/README.md)");
  return found;
}

// ---- deterministic randomness ------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const pick = (list) => list[int(0, list.length - 1)];
const chance = (p) => rand() < p;

// ---- keys ----------------------------------------------------------------------
const KEYS = Array.from({ length: POOL }, (_, i) => {
  const bytes = new Uint8Array(32);
  bytes[0] = i + 1; // distinct, deterministic, and a valid 32-byte key
  bytes[31] = 0x5a;
  return encodeAddress(bytes);
});

// ---- cases ---------------------------------------------------------------------
// account: { balance, selling, sub, sponsoring, sponsored, base, signers: [keyIndex...] }
// txs:     [{ fee?: number, ops: [{ k: keyIndex, w: weight }] }]
function toFiles(c) {
  const account = KEYS[0];
  const snapshot = {
    schema: "signerreach.snapshot/1",
    network: "testnet",
    account,
    provenance: {
      as_of_ledger: 5180915,
      captured_at: "2026-11-27T00:00:00Z",
      source: "file",
      protocol_version: 30,
    },
    // Authorization is made trivially satisfiable so that only the balance rules decide.
    master_weight: 255,
    thresholds: { low: 1, medium: 1, high: 1 },
    signers: c.account.signers.map((k) => ({ key: KEYS[k], type: "ed25519", weight: 1 })),
    reserve: {
      balance: c.account.balance,
      selling_liabilities: c.account.selling,
      subentry_count: c.account.sub,
      num_sponsoring: c.account.sponsoring,
      num_sponsored: c.account.sponsored,
      base_reserve: c.account.base,
    },
  };
  const plan = {
    schema: "signerreach.plan/1",
    transactions: c.txs.map((t, i) => ({
      id: `t${i}`,
      ...(t.fee === undefined ? {} : { fee: t.fee }),
      signed_by: [account],
      operations: t.ops.map((o) => ({ op: "set_options", signer: { key: KEYS[o.k], weight: o.w } })),
    })),
  };
  const availability = {
    schema: "signerreach.availability/1",
    signers: Object.fromEntries(KEYS.map((k) => [k, "available"])),
  };
  return { snapshot, plan, availability };
}

function runOracle(bin, c, dir) {
  const files = toFiles(c);
  const paths = {};
  for (const [name, body] of Object.entries(files)) {
    paths[name] = join(dir, `${name}.json`);
    writeFileSync(paths[name], JSON.stringify(body));
  }
  const run = spawnSync(
    bin,
    ["check", "--snapshot", paths.snapshot, "--plan", paths.plan, "--availability", paths.availability, "--format", "json"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (![0, 1, 2].includes(run.status)) {
    throw new Error(
      `oracle refused case ${c.id} (exit ${run.status}): ${(run.stderr || run.stdout).slice(0, 400)}\n${JSON.stringify(c)}`,
    );
  }
  return JSON.parse(run.stdout);
}

function expectedFrom(report) {
  const codes = [...new Set((report.diagnostics ?? []).map((d) => d.code))].sort();
  if (report.verdict === "INCONCLUSIVE" && (report.transactions ?? []).length === 0) {
    // The binary rejects the whole input and evaluates nothing. The only issue
    // these vectors can produce is a fee below the assumed minimum.
    const issues = report.input_issues ?? [];
    const locations = issues.map((i) => /^\/transactions\/(\d+)\/fee$/.exec(i.location ?? ""));
    if (issues.length === 0 || locations.some((m) => m === null)) {
      throw new Error(`unexpected INCONCLUSIVE report: ${JSON.stringify(issues)}`);
    }
    return {
      verdict: report.verdict,
      codes: [...new Set(issues.map((i) => i.code))].sort(),
      first_fee_issue_transaction: Math.min(...locations.map((m) => Number(m[1]))),
    };
  }
  return {
    verdict: report.verdict,
    codes,
    // After an undecided transaction the binary lists the rest as "not_evaluated".
    // They carry no figures, so they are counted, not listed.
    not_evaluated: report.transactions.filter((t) => t.result === "not_evaluated").length,
    transactions: report.transactions.filter((t) => t.result !== "not_evaluated").map((t) => ({
      result: t.result,
      // A transaction refused for naming the account's own key has no fee in the report.
      fee: t.fee === undefined ? null : String(t.fee.stroops),
      fee_assumed: t.fee === undefined ? null : t.fee.assumed,
      available_before: String(t.reserve_before.available),
      codes: [...t.codes].sort(),
    })),
    account_after: {
      balance: String(report.reserve_after.balance),
      subentry_count: report.reserve_after.subentry_count,
      available: String(report.reserve_after.available),
      minimum_balance: String(report.reserve_after.minimum_balance),
    },
  };
}

function vectorInput(c) {
  return {
    account: {
      balance: String(c.account.balance),
      selling_liabilities: String(c.account.selling),
      subentry_count: c.account.sub,
      num_sponsoring: c.account.sponsoring,
      num_sponsored: c.account.sponsored,
      base_reserve: String(c.account.base),
      signers: c.account.signers,
    },
    transactions: c.txs.map((t) => ({
      ...(t.fee === undefined ? {} : { fee: String(t.fee) }),
      operations: t.ops.map((o) => ({ key: o.k, weight: o.w })),
    })),
  };
}

// ---- hand-picked boundary cases (the SignerReach spec's reserve fixtures and more) ----
const base = 5_000_000;
const acct = (o) => ({ balance: 0, selling: 0, sub: 1, sponsoring: 0, sponsored: 0, base, signers: [1], ...o });
const add = (k) => ({ k, w: 1 });
const hand = [
  { id: "fx-10a-exact", account: acct({ balance: 20_000_100 }), txs: [{ ops: [add(2)] }] },
  { id: "fx-10b-one-short", account: acct({ balance: 20_000_099 }), txs: [{ ops: [add(2)] }] },
  { id: "fx-11a-remove-then-add", account: acct({ balance: 20_000_200, sub: 2, signers: [1, 2] }), txs: [{ fee: 200, ops: [{ k: 2, w: 0 }, add(3)] }] },
  { id: "fx-11b-add-then-remove", account: acct({ balance: 20_000_200, sub: 2, signers: [1, 2] }), txs: [{ fee: 200, ops: [add(3), { k: 2, w: 0 }] }] },
  { id: "fx-12-reweight", account: acct({ balance: 15_000_100 }), txs: [{ ops: [{ k: 1, w: 2 }] }] },
  { id: "fx-13-liabilities", account: acct({ balance: 20_000_100, selling: 1 }), txs: [{ ops: [add(2)] }] },
  { id: "fx-14-fee-short", account: acct({ balance: 15_000_099 }), txs: [{ ops: [{ k: 1, w: 2 }] }] },
  { id: "fx-16-subentry-limit", account: acct({ balance: 99_999_999_999, sub: 1000 }), txs: [{ ops: [add(2)] }] },
  { id: "fx-17-failed-keeps-fee", account: acct({ balance: 15_000_150 }), txs: [{ ops: [add(2)] }, { ops: [{ k: 1, w: 2 }] }] },
  { id: "twenty-signers", account: acct({ balance: 99_999_999_999, sub: 20, signers: Array.from({ length: 20 }, (_, i) => i + 1) }), txs: [{ ops: [add(21)] }] },
  { id: "own-key-add", account: acct({ balance: 40_000_000 }), txs: [{ ops: [add(0)] }] },
  { id: "own-key-remove", account: acct({ balance: 40_000_000 }), txs: [{ ops: [{ k: 0, w: 0 }] }] },
  { id: "remove-non-signer", account: acct({ balance: 20_000_100 }), txs: [{ ops: [{ k: 9, w: 0 }] }] },
  { id: "fee-below-minimum", account: acct({ balance: 20_000_100 }), txs: [{ fee: 99, ops: [add(2)] }] },
  { id: "second-tx-fee-below-minimum", account: acct({ balance: 40_000_000 }), txs: [{ ops: [add(2)] }, { fee: 150, ops: [add(3), add(4)] }] },
  { id: "sponsoring-raises-minimum", account: acct({ balance: 20_000_100, sponsoring: 1 }), txs: [{ ops: [add(2)] }] },
  { id: "sponsored-lowers-minimum", account: acct({ balance: 15_000_100, sponsored: 1 }), txs: [{ ops: [add(2)] }] },
  { id: "add-same-key-twice", account: acct({ balance: 25_000_300 }), txs: [{ ops: [add(2), { k: 2, w: 5 }] }] },
  { id: "balance-below-minimum", account: acct({ balance: 14_000_000 }), txs: [{ ops: [{ k: 1, w: 2 }] }] },
  { id: "weight-255-and-0", account: acct({ balance: 25_000_300 }), txs: [{ ops: [{ k: 2, w: 255 }, { k: 1, w: 0 }] }] },
  { id: "zero-balance-zero-fee-room", account: acct({ balance: 15_000_000 }), txs: [{ ops: [{ k: 1, w: 2 }] }] },
  // v0.1.3 (R13 range, R15 own key). The balances sit on the boundaries to the stroop.
  { id: "fx-18-own-key-costs-nothing", account: acct({ balance: 15_000_100 }), txs: [{ ops: [add(0)] }, { ops: [{ k: 1, w: 2 }] }] },
  { id: "own-key-after-failed-op-in-same-tx", account: acct({ balance: 15_000_300 }), txs: [{ fee: 200, ops: [add(2), add(0)] }] },
  { id: "own-key-unaffordable-first", account: acct({ balance: 15_000_099 }), txs: [{ ops: [add(0)] }] },
  { id: "fx-19-bid-decides-next-tx", account: acct({ balance: 15_000_250 }), txs: [{ fee: 200, ops: [{ k: 1, w: 2 }] }, { ops: [{ k: 1, w: 3 }] }] },
  { id: "bid-200-then-100-at-300", account: acct({ balance: 15_000_300 }), txs: [{ fee: 200, ops: [{ k: 1, w: 2 }] }, { ops: [{ k: 1, w: 3 }] }] },
  { id: "bid-200-then-100-at-150", account: acct({ balance: 15_000_150 }), txs: [{ fee: 200, ops: [{ k: 1, w: 2 }] }, { ops: [{ k: 1, w: 3 }] }] },
  { id: "fx-20-bid-1000-undecided", account: acct({ balance: 20_000_500 }), txs: [{ fee: 1000, ops: [add(2)] }] },
  { id: "bid-1000-at-20000099", account: acct({ balance: 20_000_099 }), txs: [{ fee: 1000, ops: [add(2)] }] },
  { id: "bid-1000-at-20000100", account: acct({ balance: 20_000_100 }), txs: [{ fee: 1000, ops: [add(2)] }] },
  { id: "bid-1000-at-20000999", account: acct({ balance: 20_000_999 }), txs: [{ fee: 1000, ops: [add(2)] }] },
  { id: "fx-21-bid-1000-exact", account: acct({ balance: 20_001_000 }), txs: [{ fee: 1000, ops: [add(2)] }] },
  { id: "bid-1000-reweight-affordable", account: acct({ balance: 15_001_000 }), txs: [{ fee: 1000, ops: [{ k: 1, w: 2 }] }] },
  { id: "bid-1000-reweight-unaffordable", account: acct({ balance: 15_000_999 }), txs: [{ fee: 1000, ops: [{ k: 1, w: 2 }] }] },
  { id: "ends-fail-at-different-operations", account: acct({ balance: 20_000_500 }), txs: [{ fee: 1000, ops: [add(2), add(3)] }] },
  { id: "bid-at-minimum-is-unchanged", account: acct({ balance: 20_000_100 }), txs: [{ fee: 100, ops: [add(2)] }] },
  { id: "two-ops-bid-300-minimum-200", account: acct({ balance: 20_000_200 }), txs: [{ fee: 300, ops: [add(2), { k: 1, w: 0 }] }] },
];

// ---- seeded random cases ---------------------------------------------------------
const OFFSETS = (() => {
  const out = [];
  for (const m of [0, 1, 2]) {
    for (const d of [-100, -99, -1, 0, 1, 99, 100, 101, 199, 200, 201, 299, 300, 301]) out.push(m * base + d);
  }
  return out;
})();

function randomCase(n) {
  const baseReserve = chance(0.85) ? base : int(1, 50_000_000);
  const signerCount = chance(0.15) ? pick([19, 20]) : int(0, 6);
  const signers = Array.from({ length: signerCount }, (_, i) => i + 1);
  const extra = chance(0.1) ? int(900, 1000 - signerCount) : int(0, 3);
  const sub = signerCount + extra;
  const sponsoring = chance(0.2) ? int(1, 3) : 0;
  const sponsored = chance(0.2) ? int(0, Math.min(3, 2 + sub + sponsoring)) : 0;
  const minimum = (2 + sub + sponsoring - sponsored) * baseReserve;
  const sellingWanted = chance(0.25) ? int(1, 2 * baseReserve) : 0;
  const offset = chance(0.8) ? pick(OFFSETS.map((o) => (o === 0 ? 0 : o))) : int(-baseReserve, 3 * baseReserve);
  const balance = Math.max(0, minimum + sellingWanted + offset);
  const selling = Math.min(sellingWanted, balance);

  const txs = Array.from({ length: int(1, 3) }, () => {
    const ops = Array.from({ length: int(1, 3) }, () => {
      const roll = rand();
      let k;
      if (roll < 0.05) k = 0;
      else if (roll < 0.5 && signerCount > 0) k = pick(signers);
      else k = int(signerCount + 1, POOL - 1);
      return { k, w: pick([0, 0, 1, 1, 2, 5, 255]) };
    });
    const minFee = 100 * ops.length;
    const feeRoll = rand();
    let fee;
    if (feeRoll < 0.65) fee = undefined;
    else if (feeRoll < 0.95) fee = minFee + pick([0, 0, 1, 100, int(0, 10_000)]);
    else fee = minFee - pick([1, ops.length === 1 ? 1 : 100]);
    return fee === undefined ? { ops } : { fee, ops };
  });
  return {
    id: `random-${String(n).padStart(4, "0")}`,
    account: { balance, selling, sub, sponsoring, sponsored, base: baseReserve, signers },
    txs,
  };
}

// ---- main ------------------------------------------------------------------------
function generate() {
  const bin = binaryPath();
  const probe = spawnSync(bin, ["--version"], { encoding: "utf8" });
  if (probe.error || probe.status !== 0) {
    throw new Error(
      `cannot run the oracle binary at ${bin}: ${probe.error ? probe.error.message : probe.stderr.trim()}`,
    );
  }
  const version = probe.stdout.trim();
  if (version !== `signerreach ${EXPECTED_VERSION}`) {
    throw new Error(`expected "signerreach ${EXPECTED_VERSION}" but ${bin} says "${version}"`);
  }
  const dir = mkdtempSync(join(tmpdir(), "reserve-vectors-"));
  try {
    const cases = [...hand, ...Array.from({ length: RANDOM_CASES }, (_, i) => randomCase(i + 1))];
    const verdicts = {};
    const out = cases.map((c) => {
      const expected = expectedFrom(runOracle(bin, c, dir));
      verdicts[expected.verdict] = (verdicts[expected.verdict] ?? 0) + 1;
      return { id: c.id, input: vectorInput(c), expected };
    });
    const lines = out.map((c) => "  " + JSON.stringify(c));
    const header = {
      schema: "reserve.vectors/1",
      note:
        "Generated by scripts/generate-vectors.mjs from the published SignerReach binary. " +
        "Agreement with it is a consistency check between two implementations of the same rules, not evidence about the Stellar network.",
      oracle: { tool: "signerreach", version: EXPECTED_VERSION, release_commit: RELEASE_COMMIT },
      seed: SEED,
      keys: KEYS,
    };
    const text =
      JSON.stringify(header).slice(0, -1) + ',"cases":[\n' + lines.join(",\n") + "\n]}\n";
    return { text, verdicts, count: out.length };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const { text, verdicts, count } = generate();
if (process.argv.includes("--check")) {
  const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
  if (current !== text) {
    console.error("vectors/oracle.json differs from a fresh run against the published binary");
    process.exit(1);
  }
  console.log(`vectors/oracle.json matches a fresh run (${count} cases)`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote vectors/oracle.json: ${count} cases`, verdicts);
}
