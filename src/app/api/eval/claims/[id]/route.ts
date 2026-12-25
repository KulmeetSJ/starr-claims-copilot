import { after } from "next/server";
import { getClaim, isStale, runClaim } from "@/lib/pipeline";
import { pushDecision } from "@/lib/sync";

export const maxDuration = 300;

export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  if (process.env.EVAL_HOOK !== "1") return Response.json({ error: "eval hook disabled" }, { status: 404 });
  const { id } = await ctx.params;
  const c = await getClaim(decodeURIComponent(id));
  if (!c) return Response.json({ error: "unknown claim" }, { status: 404 });
  // self-heal: the worker that was handling this claim died (deploy, timeout): pick it up again
  if (await isStale(c)) after(() => runClaim(c.claimId));
  if (c.status !== "ready") return Response.json({ status: c.status, ...(c.status === "failed" ? { error: c.error } : {}) });

  const f = c.facts!;
  const flags = [...new Set(c.signals.map((s) => s.flag))];
  // hook claims have no human in the loop: push the system decision to the core once, in the background
  if (c.origin === "hook" && c.coreSync.state === "not_pushed") after(() => pushDecision(c.claimId, "system"));
  return Response.json({
    status: "ready",
    result: {
      decision: c.review.finalDecision ?? c.decision,
      payable_amount: c.review.finalPayable ?? c.payable ?? 0,
      claim_type: c.adjudication?.claimType ?? "inpatient",
      fields: {
        patient_name: f.patient_name.value, admission_date: f.admission_date.value, discharge_date: f.discharge_date.value,
        diagnosis: f.diagnosis.value, total_billed: f.total_billed.value,
      },
      fraud_flags: flags,
    },
  });
}
