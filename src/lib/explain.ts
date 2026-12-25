import { generateText, Output } from "ai";
import { z } from "zod";
import { policyWording, validClauseIds } from "./policy";
import { THINK_OFF, usageCost } from "./ingest/extract";
import { TEXT_POOL, withPool } from "./ingest/models";
import type { ClaimRecord } from "./types";

/**
 * LLM clause reasoning. The engine has ALREADY fixed every number. The model gets the policy wording,
 * the engine's step list and has to explain it in plain words, citing clause ids. We then verify every
 * citation exists in the wording; an invalid one is dropped (and the whole narrative is rejected if
 * nothing valid remains). It cannot change an amount or a decision.
 */
export async function explain(c: ClaimRecord): Promise<{ narrative: NonNullable<ClaimRecord["narrative"]>; costInr: number }> {
  const adj = c.adjudication!;
  const plan = c.policy!.plan;
  const valid = new Set(validClauseIds(plan));
  const { value: r, model } = await withPool(TEXT_POOL(), (model) => generateText({
    model,
    abortSignal: AbortSignal.timeout(45_000),
    providerOptions: THINK_OFF,
    output: Output.object({ schema: z.object({ text: z.string().describe("3-6 sentences an officer can read in 20 seconds"), citations: z.array(z.string()).describe("clause ids used, e.g. 4.2, 5.1, A2") }) }),
    system: `You explain a health-insurance claim calculation to a claims officer.
Use ONLY the numbers in "calculation". Never recompute or change an amount or the decision. Cite clause ids in brackets like [5.1].
Cite only clauses that appear in the policy wording below (A1/A2 are the 2027 amendments).
Policy wording (${plan}):\n${policyWording(plan)}\nA1 ${"Day-care claims from 1 Jan 2027: no room-rent cap or proportionate deduction; 3.1, 3.2, 4.3, 5.1, 6.1 still apply."}\nA2 Non-network hospital: 15% co-pay after all deductions, on top of age co-pay, total never above 30%.`,
    prompt: JSON.stringify({
      decision: c.decision, payable: c.payable, billed: adj.billed, claimType: adj.claimType, claimTypeReason: adj.claimTypeReason,
      steps: adj.steps, copay: adj.copay, fraudSignals: c.signals.map((s) => s.detail), reasons: adj.reasons,
    }),
  }), "explanation", { maxWaitMs: 0 });
  const cites = [...new Set(r.output.citations.filter((x) => valid.has(x)))];
  const dropped = r.output.citations.filter((x) => !valid.has(x));
  const text = r.output.text.replace(/\[([^\]]+)\]/g, (m, inner: string) => {
    const ids = inner.split(/[,\s]+/).filter(Boolean);
    return ids.every((i) => valid.has(i)) ? m : "";
  }).replace(/\s{2,}/g, " ").trim();
  if (!cites.length && adj.clauses.length) throw new Error("narrative had no valid citations");
  const inT = r.usage?.inputTokens ?? 0, outT = r.usage?.outputTokens ?? 0;
  return { narrative: { text: dropped.length ? text + ` (removed unverifiable citations: ${dropped.join(", ")})` : text, citations: cites, model }, costInr: usageCost(model, inT, outT) };
}
