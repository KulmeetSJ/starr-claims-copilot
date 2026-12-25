/* Reproducible end-to-end eval on the claims pack.
   Usage: AI_GATEWAY_API_KEY=... npx tsx evals/run_gold.ts [--only CLM001,CLM002] [--all]
   Runs every claim through the real pipeline (vision extraction -> rules -> fraud), scores the 20-claim gold set:
   field-level F1, payable error, decision accuracy, ₹ cost per claim, latency per step. Core push is skipped here. */
import fs from "node:fs";
import path from "node:path";
// evals must never touch the production store or document bucket
delete process.env.KV_REST_API_URL; delete process.env.KV_REST_API_TOKEN; delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; delete process.env.BLOB_READ_WRITE_TOKEN;
process.env.FILES_DIR ??= path.join(process.cwd(), ".data", "eval-files");
process.env.EVAL_STORE_DIR = path.join(process.cwd(), ".data", "eval-" + Date.now());
import { putFile } from "../src/lib/files";
import { enqueue, getClaim, newClaim, runClaim } from "../src/lib/pipeline";

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const index: { claim_id: string; policy_number: string; files: string[] }[] = JSON.parse(fs.readFileSync("data/claims_index.json", "utf8"));
const gold: Record<string, any> = Object.fromEntries(JSON.parse(fs.readFileSync("data/gold_set_20.json", "utf8")).map((g: any) => [g.claim_id, g]));
const norm = (v: any) => (v == null ? "" : String(v).toLowerCase().replace(/[^a-z0-9]/g, ""));
const FIELDS = ["patient_name", "admission_date", "discharge_date", "diagnosis", "total_billed"] as const;

(async () => {
  const todo = index.filter((c) => (only ? only.includes(c.claim_id) : args.includes("--all") ? true : !!gold[c.claim_id]));
  const out: any[] = [];
  for (const c of todo) {
    const inputs = [];
    for (let i = 0; i < c.files.length; i++) {
      const buf = fs.readFileSync(`data/claims/${c.claim_id}/${c.files[i]}`);
      const key = `eval/${c.claim_id}/${i}-${c.files[i]}`;
      await putFile(key, buf, "application/octet-stream");
      inputs.push({ name: c.files[i], key });
    }
    await enqueue(newClaim({ claimId: c.claim_id, policyNumber: c.policy_number, origin: "hook", network: true, inputs }));
    const t0 = Date.now();
    for (let a = 0; a < 3; a++) await runClaim(c.claim_id);
    const r = await getClaim(c.claim_id);
    const ms = Date.now() - t0;
    const g = gold[c.claim_id];
    const row: any = { claim_id: c.claim_id, status: r?.status, error: r?.error, ms, cost_inr: r?.costInr, decision: r?.decision, payable: r?.payable, claim_type: r?.adjudication?.claimType, flags: r?.signals.map((s) => s.flag), steps: r?.steps };
    if (r?.facts) row.fields = Object.fromEntries(FIELDS.map((f) => [f, (r.facts as any)[f].value]));
    if (g) { row.gold = { decision: g.decision, payable: g.payable_amount, fields: Object.fromEntries(FIELDS.map((f) => [f, g[f]])) }; }
    out.push(row);
    console.log(c.claim_id, r?.status, r?.decision, r?.payable, g ? `(gold ${g.decision} ${g.payable_amount})` : "", r?.signals.map((s) => s.flag).join(","), `${(ms / 1000).toFixed(1)}s ₹${r?.costInr?.toFixed(2)}`, r?.error ?? "");
  }
  // ---- scoring (gold claims only) ---------------------------------------------------------
  const scored = out.filter((r) => r.gold);
  const tp: Record<string, number> = {}, fp: Record<string, number> = {}, fn: Record<string, number> = {};
  for (const f of FIELDS) { tp[f] = fp[f] = fn[f] = 0; }
  for (const r of scored) for (const f of FIELDS) {
    const pred = r.fields?.[f], want = r.gold.fields[f];
    const hasPred = pred != null && pred !== "";
    if (hasPred && norm(pred) === norm(want)) tp[f]++; else { if (hasPred) fp[f]++; fn[f]++; }
  }
  const f1 = (f: string) => { const p = tp[f] / Math.max(1, tp[f] + fp[f]), r = tp[f] / Math.max(1, tp[f] + fn[f]); return p + r ? (2 * p * r) / (p + r) : 0; };
  const perField = Object.fromEntries(FIELDS.map((f) => [f, +f1(f).toFixed(3)]));
  const macroF1 = +(FIELDS.reduce((s, f) => s + f1(f), 0) / FIELDS.length).toFixed(3);
  const errs = scored.map((r) => Math.abs((r.payable ?? 0) - r.gold.payable));
  const decAcc = scored.filter((r) => r.decision === r.gold.decision).length / Math.max(1, scored.length);
  const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const stepMs: Record<string, number[]> = {};
  for (const r of out) for (const s of r.steps ?? []) (stepMs[s.name] ??= []).push(s.ms);
  const summary = {
    ran_at: new Date().toISOString(), claims_run: out.length, gold_scored: scored.length, extract_model: process.env.EXTRACT_MODELS ?? "pool: gemini-2.5-flash-lite, gemini-2.5-flash, nova-lite",
    field_f1_macro: macroF1, field_f1: perField,
    payable_mae_inr: +mean(errs).toFixed(1), payable_exact: errs.filter((e) => e === 0).length, payable_within_1: errs.filter((e) => e <= 1).length,
    decision_accuracy: +decAcc.toFixed(3), failed: out.filter((r) => r.status !== "ready").length,
    cost_inr_per_claim: +mean(out.map((r) => r.cost_inr ?? 0)).toFixed(3),
    latency_ms_per_claim: { mean: Math.round(mean(out.map((r) => r.ms))) },
    latency_ms_per_step_mean: Object.fromEntries(Object.entries(stepMs).map(([k, v]) => [k, Math.round(mean(v))])),
  };
  console.log("\n" + JSON.stringify(summary, null, 1));
  fs.mkdirSync("evals/results", { recursive: true });
  const name = args.includes("--all") ? "gold_all60" : "gold20";
  fs.writeFileSync(`evals/results/${name}.json`, JSON.stringify({ summary, rows: out }, null, 1));
  for (const r of scored) if (r.decision !== r.gold.decision || r.payable !== r.gold.payable) console.log("MISS", r.claim_id, `got ${r.decision} ${r.payable} want ${r.gold.decision} ${r.gold.payable}`, JSON.stringify(r.fields), JSON.stringify(r.gold.fields));
})();
