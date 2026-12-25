import { getClaim, decide, saveClaim } from "@/lib/pipeline";
import { rememberNetwork } from "@/lib/hospitals";
import { audit } from "@/lib/audit";

/** Officer sets network status (when unknown or wrong). Re-runs only the deterministic rules; no LLM. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const c = await getClaim(id);
  if (!c || c.status !== "ready" || !c.facts || !c.policy) return Response.json({ error: "claim not ready" }, { status: 409 });
  const b = await req.json().catch(() => null);
  if (typeof b?.network !== "boolean") return Response.json({ error: "network must be true or false" }, { status: 400 });
  const officer = String(b?.officer ?? "officer");
  const before = { network: c.network, decision: c.decision, payable: c.payable };
  c.network = b.network; c.networkSource = "officer";
  if (b.remember && c.facts.hospital_name.value) await rememberNetwork(c.facts.hospital_name.value, b.network);
  await decide(c, c.policy, c.facts);
  c.review = { state: "pending" };
  c.audit.push({ at: new Date().toISOString(), by: officer, action: "set_network", detail: `network=${b.network}`, before, after: { decision: c.decision, payable: c.payable } });
  await saveClaim(c);
  await audit({ claimId: id, actor: officer, kind: "human", action: "set_network", detail: `network ${before.network} → ${b.network}; ${before.decision} ₹${before.payable} → ${c.decision} ₹${c.payable}` });
  return Response.json({ ok: true, decision: c.decision, payable: c.payable });
}
