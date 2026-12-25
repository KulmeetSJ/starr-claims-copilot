import { enqueue, getClaim, listClaimIds, newClaim } from "@/lib/pipeline";
import { getStore } from "@/lib/store";
import type { ClaimRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const ids = await listClaimIds();
  const store = getStore();
  const all = (await Promise.all(ids.map((id) => store.get<ClaimRecord>(`claim:${id}`)))).filter((c): c is ClaimRecord => !!c);
  all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return Response.json(all.map((c) => ({
    claimId: c.claimId, policyNumber: c.policyNumber, origin: c.origin, status: c.status, progress: c.progress,
    decision: c.review.finalDecision ?? c.decision, payable: c.review.finalPayable ?? c.payable, billed: c.facts?.total_billed.value ?? null,
    patient: c.facts?.patient_name.value ?? null, claimType: c.adjudication?.claimType ?? null, network: c.network,
    flags: [...new Set(c.signals.map((s) => s.flag))], review: c.review.state, core: c.coreSync.state,
    createdAt: c.createdAt, finishedAt: c.finishedAt ?? null, ms: c.finishedAt ? Date.parse(c.finishedAt) - Date.parse(c.createdAt) : null,
  })));
}

/** create an empty claim; files are then uploaded one by one (keeps each request under the 4.5 MB body limit) */
export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const policyNumber = String(b?.policyNumber ?? "").trim();
  if (!policyNumber) return Response.json({ error: "policyNumber required" }, { status: 400 });
  const claimId = String(b?.claimId ?? "").trim() || "WB" + Date.now().toString(36).toUpperCase();
  if (!/^[\w.-]{1,64}$/.test(claimId)) return Response.json({ error: "bad claimId" }, { status: 400 });
  if (await getClaim(claimId)) return Response.json({ error: "claim already exists" }, { status: 409 });
  const network = typeof b?.network === "boolean" ? b.network : null;
  const c = newClaim({ claimId, policyNumber, origin: "workbench", network, inputs: [] });
  c.status = "failed"; c.error = "awaiting files"; // not runnable until /reprocess is called with files
  await enqueue(c);
  return Response.json({ claimId }, { status: 201 });
}
