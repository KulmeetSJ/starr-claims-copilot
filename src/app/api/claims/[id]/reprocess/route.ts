import { after } from "next/server";
import { getClaim, runClaim, saveClaim } from "@/lib/pipeline";
import { audit } from "@/lib/audit";
export const maxDuration = 300;
/** start (new claim with uploaded files) or re-run extraction from scratch */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const c = await getClaim(id);
  if (!c) return Response.json({ error: "not found" }, { status: 404 });
  if (!c.inputs.length) return Response.json({ error: "no files" }, { status: 400 });
  const b = await req.json().catch(() => ({}));
  c.status = "queued"; c.attempts = 0; c.error = undefined; c.docs = []; c.signals = [];
  c.review = { state: "pending" }; c.progress = { step: "queued", done: 0, total: 0 };
  c.audit.push({ at: new Date().toISOString(), by: b?.officer ?? "officer", action: "reprocess", detail: "claim (re)processed" });
  await saveClaim(c);
  await audit({ claimId: id, actor: b?.officer ?? "officer", kind: "human", action: "reprocess", detail: "claim (re)processed" });
  after(() => runClaim(id));
  return Response.json({ ok: true });
}
