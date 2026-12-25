import { after } from "next/server";
import { getClaim, saveClaim } from "@/lib/pipeline";
import { audit } from "@/lib/audit";
import { pushDecision } from "@/lib/sync";
import type { Decision } from "@/lib/types";
export const maxDuration = 120;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const c = await getClaim(id);
  if (!c || c.status !== "ready") return Response.json({ error: "claim not ready" }, { status: 409 });
  const b = await req.json().catch(() => null);
  const officer = String(b?.officer ?? "").trim() || "officer";
  const at = new Date().toISOString();
  const before = { decision: c.review.finalDecision ?? c.decision, payable: c.review.finalPayable ?? c.payable };

  if (b?.action === "approve") {
    if (c.decision === "query") return Response.json({ error: "A 'query' claim cannot be approved as is: override with a decision and a reason" }, { status: 422 });
    c.review = { state: "approved", finalDecision: c.decision, finalPayable: c.payable, by: officer, at, reason: b.reason ?? undefined };
    c.audit.push({ at, by: officer, action: "approve", detail: `accepted system decision ${c.decision} ₹${c.payable}`, before });
    await audit({ claimId: id, actor: officer, kind: "human", action: "approve", detail: `accepted ${c.decision} ₹${c.payable}` });
  } else if (b?.action === "override") {
    const decision = b.decision as Decision;
    const payable = Number(b.payable);
    const reason = String(b.reason ?? "").trim();
    if (!["approve", "partial", "reject", "query"].includes(decision) || !Number.isFinite(payable) || payable < 0)
      return Response.json({ error: "valid decision and payable amount required" }, { status: 400 });
    if (reason.length < 8) return Response.json({ error: "an override needs a reason (at least 8 characters)" }, { status: 400 });
    if (decision === "reject" && payable !== 0) return Response.json({ error: "reject means payable 0" }, { status: 400 });
    c.review = { state: "overridden", finalDecision: decision, finalPayable: payable, reason, by: officer, at };
    c.audit.push({ at, by: officer, action: "override", detail: reason, before, after: { decision, payable } });
    await audit({ claimId: id, actor: officer, kind: "human", action: "override", detail: `${before.decision} ₹${before.payable} → ${decision} ₹${payable}: ${reason}`, data: { before, after: { decision, payable } } });
  } else return Response.json({ error: "action must be approve or override" }, { status: 400 });

  await saveClaim(c);
  after(() => pushDecision(id, officer));
  return Response.json({ ok: true, review: c.review });
}
