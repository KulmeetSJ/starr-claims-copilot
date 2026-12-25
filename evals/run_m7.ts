/* M7 evals: our own cases, run under the OLD rules (2026.1) and the NEW rules (2027.1).
   Usage: npx tsx evals/run_m7.ts   -> prints a table and writes evals/results/m7.json */
import fs from "node:fs";
import { adjudicate } from "../src/lib/rules/engine";
const cases = JSON.parse(fs.readFileSync("evals/m7_cases.json", "utf8"));
const rows = cases.map((c: any) => {
  const before = adjudicate({ ...c.input, forceRulesVersion: "2026.1" });
  const after = adjudicate(c.input); // version chosen by admission date, as in production
  return {
    id: c.id, title: c.title, expected: c.expected.payable, expected_type: c.expected.claim_type,
    before_payable: before.payable, before_type: before.claimType,
    after_payable: after.payable, after_type: after.claimType, after_rules: after.rulesVersion,
    before_ok: before.payable === c.expected.payable && before.claimType === c.expected.claim_type,
    after_ok: after.payable === c.expected.payable && after.claimType === c.expected.claim_type,
  };
});
const pad = (s: any, n: number) => String(s).padEnd(n);
console.log(pad("case", 7), pad("expected", 10), pad("BEFORE(old rules)", 24), pad("AFTER(by date)", 24));
for (const r of rows) console.log(pad(r.id, 7), pad(r.expected, 10), pad(`${r.before_payable} ${r.before_type} ${r.before_ok ? "✓" : "✗"}`, 24), pad(`${r.after_payable} ${r.after_type} ${r.after_ok ? "✓" : "✗"}`, 24));
const b = rows.filter((r: any) => r.before_ok).length, a = rows.filter((r: any) => r.after_ok).length;
console.log(`\nbefore the change: ${b}/${rows.length} correct   after the change: ${a}/${rows.length} correct`);
fs.mkdirSync("evals/results", { recursive: true });
fs.writeFileSync("evals/results/m7.json", JSON.stringify({ ran_at: new Date().toISOString(), before_correct: b, after_correct: a, total: rows.length, rows }, null, 1));
if (a !== rows.length) process.exit(1);
