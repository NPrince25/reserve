// Runs the reserve library's predictions against Stellar Testnet and records
// whether the network agrees. See README.md in this folder.
//
//   node run.mjs --dry-run                  predictions only, no network, no keys
//   node run.mjs [--tier 1,2] [--only id,id] [--out dir]
//
// Testnet only. Keys are generated in memory, used, and never printed or written;
// the output is scanned for anything shaped like a secret key before it is saved.
// For each case the library's prediction is written to predictions.jsonl BEFORE
// anything is submitted. A case whose account does not reach its exact state is
// recorded as unusable and is never counted as a match.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Horizon, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { checkPlan } from "../../src/index.ts";
import { stroopsText } from "./amounts.mjs";
import { buildCases, keyNames } from "./cases.mjs";
import {
  accountFromHorizon,
  assertTestnetEnvironment,
  classifyNetwork,
  compareState,
  compareTransaction,
  jsonSafe,
  toLibraryPlan,
} from "./compare.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const HORIZON = "https://horizon-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const SECRET_SHAPE = /\bS[A-Z2-7]{55}\b/;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : (args[i + 1] ?? null);
};

const tiers = (option("--tier") ?? "1,2").split(",").map(Number);
const only = option("--only")?.split(",") ?? null;
const BASE = 5_000_000n;
const FEE = 100n;
const selected = buildCases(BASE, FEE).filter((c) => tiers.includes(c.tier) && (!only || only.includes(c.id)));
if (selected.length === 0) throw new Error("no case selected");

// ----------------------------------------------------------------------- dry run

function describePrediction(spec, result) {
  return result.transactions
    .map((t) => `${t.outcome}${t.reason ? `/${t.reason}` : ""}${t.outcome === "unknown" ? "" : ` fee ${t.feeCharged}`}`)
    .join(" ; ");
}

function specAgreesWithLibrary(spec, result) {
  if (!spec.spec) return null;
  return spec.spec.every((want, i) => {
    const got = result.transactions[i];
    return got && got.outcome === want.outcome && (!want.reason || got.reason === want.reason);
  });
}

if (flag("--dry-run")) {
  let disagreements = 0;
  for (const spec of selected) {
    const account = {
      accountId: "ACCOUNT",
      balance: spec.target,
      sellingLiabilities: 0n,
      subentryCount: spec.signers.length,
      numSponsoring: 0,
      numSponsored: 0,
      baseReserve: BASE,
      signers: spec.signers.map((n) => `KEY-${n}`),
    };
    const keyOf = (n) => (n === "A" ? "ACCOUNT" : `KEY-${n}`);
    const result = checkPlan(account, toLibraryPlan(spec, keyOf));
    const agrees = specAgreesWithLibrary(spec, result);
    if (agrees === false) disagreements += 1;
    const mark = agrees === null ? "observe" : agrees ? "spec ok" : "SPEC DIFFERS";
    console.log(`${spec.id.padEnd(26)} t${spec.tier} balance ${String(spec.target).padStart(11)}  ${describePrediction(spec, result).padEnd(52)} [${mark}]`);
  }
  console.log(`\n${selected.length} cases; library and specification disagree on ${disagreements}`);
  process.exit(disagreements === 0 ? 0 : 1);
}

// --------------------------------------------------------------------- real run

const server = new Horizon.Server(HORIZON);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...parts) => console.error(...parts);
const hex = (bytes) => Buffer.from(bytes).toString("hex");

async function getJson(path) {
  const response = await fetch(`${HORIZON}${path}`, { signal: AbortSignal.timeout(20_000) });
  return { status: response.status, body: response.status === 200 ? await response.json() : null };
}

async function loadAccount(publicKey, attempts = 25) {
  for (let i = 0; i < attempts; i++) {
    try {
      return await server.loadAccount(publicKey);
    } catch {
      await sleep(1500);
    }
  }
  throw new Error("an account did not become visible");
}

async function lookup(hash, checks) {
  for (let i = 0; i < checks; i++) {
    const found = await getJson(`/transactions/${hash}`);
    if (found.status === 200) {
      const t = found.body;
      return {
        ledger: t.ledger,
        created_at: t.created_at,
        successful: t.successful,
        fee_charged: t.fee_charged,
        max_fee: t.max_fee,
        operation_count: t.operation_count,
      };
    }
    await sleep(2000);
  }
  return null;
}

// Submits a transaction and says what the network did with it. A transaction that
// fails when applied is in a ledger (it pays its fee); one rejected at submission is
// not. Absence is looked for four times and is cautious evidence, not proof.
async function submit(transaction) {
  const hash = hex(transaction.hash());
  try {
    const ok = await server.submitTransaction(transaction);
    const record = await lookup(hash, 6);
    return { hash, outcome: "accepted", ledger: ok.ledger, result_codes: null, record };
  } catch (error) {
    const data = error?.response?.data;
    const codes = data?.extras?.result_codes ?? null;
    if (!codes) return { hash, outcome: "unknown", http_status: error?.response?.status ?? null, result_codes: null, error: String(error?.message ?? error).slice(0, 160) };
    // A transaction that failed when applied may take a few seconds to show, so it is
    // looked for longer than one that was refused outright. The number of looks made is
    // recorded as it was.
    const checks = codes.transaction === "tx_failed" ? 12 : 4;
    const record = await lookup(hash, checks);
    return {
      hash,
      outcome: record ? "failed_in_ledger" : "rejected_at_submission",
      http_status: error.response.status,
      result_codes: codes,
      record,
      absence_checks: record ? 0 : checks,
    };
  }
}

const git = (...a) => execFileSync("git", a, { cwd: REPO, encoding: "utf8" }).trim();
const commit = git("rev-parse", "HEAD");
const dirty = git("status", "--porcelain") !== "";
if (dirty && !flag("--allow-dirty")) {
  throw new Error("the working tree is not clean, so the evidence could not cite a commit; commit first (or --allow-dirty for a trial)");
}

const root = (await getJson("/")).body;
const ledgerNow = (await getJson("/ledgers?order=desc&limit=1")).body._embedded.records[0];
assertTestnetEnvironment({
  passphrase: root.network_passphrase,
  baseFee: BigInt(ledgerNow.base_fee_in_stroops),
  baseReserve: BigInt(ledgerNow.base_reserve_in_stroops),
  protocol: ledgerNow.protocol_version,
});

const stamp = new Date().toISOString().slice(0, 10);
const OUT = resolve(REPO, option("--out") ?? `docs/evidence/testnet-${stamp}`);
mkdirSync(OUT, { recursive: true });
const PREDICTIONS = `${OUT}/predictions.jsonl`;
writeFileSync(PREDICTIONS, "");

const info = {
  started_at: new Date().toISOString(),
  network_passphrase: root.network_passphrase,
  horizon_version: root.horizon_version,
  core_version: root.core_version,
  protocol_at_start: ledgerNow.protocol_version,
  first_ledger: ledgerNow.sequence,
  base_fee_stroops: String(BigInt(ledgerNow.base_fee_in_stroops)),
  base_reserve_stroops: String(BigInt(ledgerNow.base_reserve_in_stroops)),
  tool_commit: commit,
  tool_tree_clean: !dirty,
  node: process.version,
  tiers,
  only,
};

const funder = Keypair.random();
const friendbot = await fetch(`${FRIENDBOT}?addr=${funder.publicKey()}`, { signal: AbortSignal.timeout(60_000) });
info.friendbot_status = friendbot.status;
log("friendbot", friendbot.status);
if (friendbot.status !== 200) throw new Error("friendbot did not fund the funder");
const baseReserve = BigInt(ledgerNow.base_reserve_in_stroops);

const results = [];
let lastLedger = ledgerNow.sequence;
let consecutiveProblems = 0;

for (const spec of selected) {
  const result = { id: spec.id, tier: spec.tier, what: spec.what, observe_only: spec.observeOnly, target_balance: String(spec.target), spec: spec.spec ?? null };
  log(`\n== ${spec.id}: ${spec.what}`);
  try {
    // Fresh keys for this case; never written anywhere. "A" is the account under test.
    const keys = Object.fromEntries(["A", ...keyNames(spec)].map((n) => [n, Keypair.random()]));
    const account = keys.A;
    const keyOf = (name) => keys[name].publicKey();

    // 1. Create the account with the target balance plus the fee of its setup.
    const setupFee = FEE * BigInt(spec.signers.length);
    const funderAccount = await loadAccount(funder.publicKey());
    const create = new TransactionBuilder(funderAccount, { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.createAccount({ destination: account.publicKey(), startingBalance: stroopsText(spec.target + setupFee) }))
      .setTimeout(60)
      .build();
    create.sign(funder);
    result.create = await submit(create);
    if (result.create.outcome !== "accepted") throw new Error("the account was not created");
    await sleep(1500);

    // 2. Setup: add the signers the case needs, in one transaction. Thresholds stay 0,
    //    so the account's own key alone authorizes everything.
    if (spec.signers.length > 0) {
      const current = await loadAccount(account.publicKey());
      const setup = new TransactionBuilder(current, { fee: "100", networkPassphrase: Networks.TESTNET });
      for (const name of spec.signers) {
        setup.addOperation(Operation.setOptions({ signer: { ed25519PublicKey: keyOf(name), weight: 1 } }));
      }
      const setupTx = setup.setTimeout(60).build();
      setupTx.sign(account);
      result.setup = await submit(setupTx);
      if (result.setup.outcome !== "accepted") throw new Error("setup failed");
      await sleep(1500);
    }

    // 3. Read the account back. The library's Account is built from this read, the
    //    way a user's code would build it, and the exact state must have been reached.
    const before = await loadAccount(account.publicKey());
    const libAccount = accountFromHorizon(before, baseReserve);
    if (libAccount.balance !== spec.target || libAccount.subentryCount !== spec.signers.length) {
      throw new Error(`the account did not reach its exact state (balance ${libAccount.balance}, sub-entries ${libAccount.subentryCount})`);
    }
    result.account = account.publicKey();
    result.observed_before = jsonSafe(libAccount);

    // 4. Predict, and write the prediction down BEFORE anything is submitted.
    const prediction = checkPlan(libAccount, toLibraryPlan(spec, keyOf));
    appendFileSync(PREDICTIONS, JSON.stringify({ id: spec.id, written_at: new Date().toISOString(), account: account.publicKey(), prediction: jsonSafe(prediction) }) + "\n");
    result.prediction = jsonSafe(prediction);

    // 5. Submit the plan one transaction at a time.
    result.transactions = [];
    for (const [i, t] of spec.plan.entries()) {
      const current = await loadAccount(account.publicKey());
      const perOperation = t.bid === undefined ? FEE : t.bid / BigInt(t.ops.length);
      const builder = new TransactionBuilder(current, { fee: String(perOperation), networkPassphrase: Networks.TESTNET });
      for (const op of t.ops) {
        builder.addOperation(Operation.setOptions({ signer: { ed25519PublicKey: keyOf(op.key), weight: op.weight } }));
      }
      const planned = builder.setTimeout(60).build();
      planned.sign(account);
      const balanceBefore = accountFromHorizon(current, baseReserve).balance;
      const submission = await submit(planned);
      // How far the balance really fell: the ground truth for whether a fee was charged.
      await sleep(1500);
      const balanceAfter = accountFromHorizon(await loadAccount(account.publicKey()), baseReserve).balance;
      const net = classifyNetwork(submission, balanceBefore - balanceAfter);
      const lib = prediction.transactions[i];
      const comparison = lib ? compareTransaction(lib, net) : { status: "no_prediction", diffs: [] };
      const specWant = spec.spec?.[i];
      result.transactions.push({
        id: t.id,
        bid: t.bid === undefined ? null : String(t.bid),
        submission: jsonSafe(submission),
        network: jsonSafe(net),
        comparison: jsonSafe(comparison),
        spec_agrees_with_network: specWant ? specWant.outcome === net.class && (!specWant.reason || specWant.reason === net.reason) : null,
      });
      if (submission.record?.ledger) lastLedger = Math.max(lastLedger, submission.record.ledger);
      log(`   ${t.id}: ${net.class}${net.reason ? `/${net.reason}` : ""} fee ${net.feeCharged} -> ${comparison.status}${comparison.diffs.length ? ` (${comparison.diffs.join(",")})` : ""}`);
      await sleep(1500);
    }

    // 6. The account afterwards, against the library's prediction for it.
    const after = accountFromHorizon(await loadAccount(account.publicKey()), baseReserve);
    result.observed_after = jsonSafe(after);
    result.state = prediction.complete
      ? compareState({ balance: prediction.account.balance, subentryCount: prediction.account.subentryCount, signers: prediction.account.signers }, after)
      : { status: "observed", diffs: [] };

    const statuses = result.transactions.map((t) => t.comparison.status);
    result.status = spec.observeOnly
      ? "observed"
      : statuses.includes("differ") || result.state.status === "differ"
        ? "differ"
        : statuses.includes("unverified") || statuses.includes("no_prediction")
          ? "unverified"
          : "match";
    consecutiveProblems = 0;
  } catch (error) {
    result.status = "unusable";
    result.problem = String(error?.message ?? error).slice(0, 240);
    log("   unusable:", result.problem);
    consecutiveProblems += 1;
  }
  results.push(result);
  if (consecutiveProblems >= 3) {
    log("three cases in a row were unusable; stopping");
    break;
  }
}

const endLedger = (await getJson("/ledgers?order=desc&limit=1")).body._embedded.records[0];
info.finished_at = new Date().toISOString();
info.last_ledger = Math.max(lastLedger, endLedger.sequence);
info.protocol_at_end = endLedger.protocol_version;

const count = (status) => results.filter((r) => r.status === status).map((r) => r.id);
const summary = {
  cases_run: results.length,
  cases_selected: selected.length,
  match: count("match"),
  differ: count("differ"),
  observed: count("observed"),
  unverified: count("unverified"),
  unusable: count("unusable"),
};

const document = JSON.stringify({ info, summary, cases: results }, null, 2) + "\n";
if (SECRET_SHAPE.test(document)) throw new Error("the output contains something shaped like a secret key; not saved");
writeFileSync(`${OUT}/results.json`, document);
console.log(JSON.stringify({ out: OUT, ...Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, Array.isArray(v) ? v.length : v])) }));
for (const id of summary.differ) console.log(`DIFFERS: ${id}`);
for (const id of summary.unusable) console.log(`UNUSABLE: ${id}`);
process.exit(summary.differ.length === 0 && summary.unusable.length === 0 ? 0 : 1);
