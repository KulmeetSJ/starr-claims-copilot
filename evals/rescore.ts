/* Re-run ONLY the deterministic rules over the extracted facts saved by the last run_gold (no LLM, no cost).
   Use after a rules change to see the effect on payable accuracy immediately.  npx tsx evals/rescore.ts */
import fs from "node:fs";
import path from "node:path";
import { adjudicate } from "../src/lib/rules/engine";
const dirs = fs.readdirSync(".data").filter((d) => d.startsWith("eval-1")).map((d) => path.join(".data", d)).sort((a, b) => fs.statSync(path.join(b, "store.json")).mtimeMs - fs.statSync(path.join(a, "store.json")).mtimeMs);
const store = JSON.parse(fs.readFileSync(path.join(dirs[0], "store.json"), "utf8"));
const gold: Record<string, any> = Object.fromEntries(JSON.parse(fs.readFileSync("data/gold_set_20.json", "utf8")).map((g: any) => [g.claim_id, g]));
let exact = 0, n = 0, dec = 0;
for (const [k, c] of Object.entries<any>(store)) {
  if (!k.startsWith("claim:") || !gold[c.claimId] || !c.facts) continue;
  const f = c.facts;
  const a = adjudicate({ plan: c.policy.plan, sumInsured: c.policy.sumInsured, ageAtAdmission: c.ageAtAdmission, firstPolicyStartDate: c.policy.firstPolicyStartDate,
    admissionDate: f.admission_date.value, dischargeDate: f.discharge_date.value, diagnosis: f.diagnosis.value ?? "", procedure: f.procedure ?? undefined, dischargeText: f.dischargeText ?? undefined,
    lines: f.lines.map((l: any) => ({ id: l.id, description: l.description, amount: l.amount, category: l.category })), rooms: f.rooms, network: c.network, eyes: f.eyes });
  const g = gold[c.claimId]; n++;
  const decision = c.signals.length ? "query" : a.outcome;
  if (a.payable === g.payable_amount) exact++; else console.log("DIFF", c.claimId, a.payable, "want", g.payable_amount);
  if (decision === g.decision) dec++; else console.log("DECISION", c.claimId, decision, "want", g.decision, "payable", a.payable, "billed", a.billed);
}
console.log(`payable exact ${exact}/${n}, decision ${dec}/${n}`);
