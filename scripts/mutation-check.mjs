// Bug injection: each mutant puts one deliberate bug into a COPY of src/ and the
// tests must fail. A mutant that no test catches is a gap in the tests.
//
//   node scripts/mutation-check.mjs
//
// Runs the hand-written rule tests and the binary-agreement vectors separately,
// so it is visible what each suite is worth on its own.

import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// [name, file, text to find (must occur exactly once), replacement]
const MUTANTS = [
  ["reserve boundary is strict (< becomes <=)", "plan.ts", "if (room < account.baseReserve)", "if (room <= account.baseReserve)"],
  ["reserve boundary off by one (needs one stroop more)", "plan.ts", "if (room < account.baseReserve)", "if (room < account.baseReserve + 1n)"],
  ["fee boundary is strict (< becomes <=)", "plan.ts", "if (availableBefore < fee)", "if (availableBefore <= fee)"],
  ["a rejected transaction is still charged", "plan.ts", "      continue;\n    }\n    // The fee is charged first", "      state.balance -= fee;\n      continue;\n    }\n    // The fee is charged first"],
  ["a failed transaction does not keep its fee", "plan.ts", "const working: State = {\n      balance: state.balance,", "state.balance += fee;\n    const working: State = {\n      balance: state.balance,"],
  ["re-weighting an existing signer needs a reserve", "plan.ts", "  if (present) return undefined;\n  // R11", "  // R11"],
  ["removal does not lower the sub-entry count", "plan.ts", "      state.signers.delete(op.key);\n      state.subentryCount -= 1;", "      state.signers.delete(op.key);"],
  ["removing a key that is not a signer lowers the count", "plan.ts", "    if (present) {\n      state.signers.delete(op.key);\n      state.subentryCount -= 1;\n    }", "    state.signers.delete(op.key);\n    state.subentryCount -= 1;"],
  ["adding does not raise the sub-entry count", "plan.ts", "  state.signers.add(op.key);\n  state.subentryCount += 1;", "  state.signers.add(op.key);"],
  ["sub-entry limit is 1001", "plan.ts", "if (state.subentryCount >= SUB_ENTRY_LIMIT)", "if (state.subentryCount > SUB_ENTRY_LIMIT)"],
  ["signer limit is 21", "plan.ts", "if (state.signers.size >= MAX_ADDITIONAL_SIGNERS)", "if (state.signers.size > MAX_ADDITIONAL_SIGNERS)"],
  ["the account's own key is accepted as a signer", "plan.ts", "if (op.key === account.accountId) return { reason: \"bad_signer\", shortfall: 0n };", ""],
  ["a failed transaction's operations still take effect", "plan.ts", "    if (failure) {\n      // R12", "    if (failure) {\n      state.subentryCount = working.subentryCount;\n      state.signers = working.signers;\n      // R12"],
  ["default fee is 100 for the whole transaction, not each operation", "plan.ts", "ASSUMED_FEE_PER_OPERATION * BigInt(tx.operations.length)", "ASSUMED_FEE_PER_OPERATION"],
  ["a fee of exactly the assumed minimum is unknown", "plan.ts", "if (fee < assumedMinimum)", "if (fee <= assumedMinimum)"],
  ["the signer limit is checked after the reserve", "plan.ts", "  // R11, in this order: signer limit, sub-entry limit, reserve.\n  if (state.signers.size >= MAX_ADDITIONAL_SIGNERS) {\n    return { reason: \"too_many_signers\", shortfall: 0n };\n  }\n  if (state.subentryCount >= SUB_ENTRY_LIMIT) {\n    return { reason: \"too_many_subentries\", shortfall: 0n };\n  }\n  const room = available(snapshot(account, state));\n  if (room < account.baseReserve) {\n    return { reason: \"low_reserve\", shortfall: account.baseReserve - room };\n  }", "  const room = available(snapshot(account, state));\n  if (room < account.baseReserve) {\n    return { reason: \"low_reserve\", shortfall: account.baseReserve - room };\n  }\n  if (state.signers.size >= MAX_ADDITIONAL_SIGNERS) {\n    return { reason: \"too_many_signers\", shortfall: 0n };\n  }\n  if (state.subentryCount >= SUB_ENTRY_LIMIT) {\n    return { reason: \"too_many_subentries\", shortfall: 0n };\n  }"],
  ["selling liabilities are ignored", "account.ts", "return account.balance - minimumBalance(account) - account.sellingLiabilities;", "return account.balance - minimumBalance(account);"],
  ["sponsoring lowers the minimum balance", "account.ts", "2 + account.subentryCount + account.numSponsoring - account.numSponsored;\n  return BigInt", "2 + account.subentryCount - account.numSponsoring - account.numSponsored;\n  return BigInt"],
  ["sponsored raises the minimum balance", "account.ts", "2 + account.subentryCount + account.numSponsoring - account.numSponsored;\n  return BigInt", "2 + account.subentryCount + account.numSponsoring + account.numSponsored;\n  return BigInt"],
  ["the base reserve is ignored (minimum uses a constant)", "account.ts", "return BigInt(entries) * account.baseReserve;", "return BigInt(entries) * 5_000_000n;"],
  ["the reserve shortfall is reported wrongly", "plan.ts", "shortfall: account.baseReserve - room }", "shortfall: room }"],
  ["a fee shortfall is reported wrongly", "plan.ts", "shortfall: fee - availableBefore,", "shortfall: availableBefore,"],
  ["weight 0 on an existing signer is treated as an add", "plan.ts", "  if (op.weight === 0) {", "  if (op.weight === -1) {"],
];

function runTests(dir, pattern) {
  const run = spawnSync(process.execPath, ["--test", pattern], { cwd: dir, encoding: "utf8" });
  return run.status === 0;
}

const results = [];
for (const [name, file, find, replace] of MUTANTS) {
  const dir = mkdtempSync(join(tmpdir(), "reserve-mut-"));
  try {
    for (const entry of ["src", "test", "vectors", "package.json"]) cpSync(join(ROOT, entry), join(dir, entry), { recursive: true });
    const path = join(dir, "src", file);
    const source = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
    const count = source.split(find).length - 1;
    if (count !== 1) {
      results.push({ name, status: `NOT APPLIED (${count} matches)` });
      continue;
    }
    writeFileSync(path, source.replace(find, () => replace));
    const unit = !runTests(dir, "test/rules.test.ts");
    const vec = !runTests(dir, "test/vectors.test.ts");
    results.push({ name, unit, vec });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

let applied = 0;
let killed = 0;
for (const r of results) {
  if (r.status) {
    console.log(`  ${r.status.padEnd(26)} ${r.name}`);
    continue;
  }
  applied += 1;
  const by = r.unit && r.vec ? "unit+vectors" : r.unit ? "unit only" : r.vec ? "vectors only" : "SURVIVED";
  if (by !== "SURVIVED") killed += 1;
  console.log(`  ${by.padEnd(26)} ${r.name}`);
}
console.log(`\n${killed}/${applied} applied mutants killed; ${results.length - applied} not applied`);
process.exit(killed === applied && applied === results.length ? 0 : 1);
