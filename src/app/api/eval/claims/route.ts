import { after } from "next/server";
import { enqueue, getClaim, newClaim, runClaim } from "@/lib/pipeline";

export const maxDuration = 300;

/**
 * Test hook used by the automated tests. Enabled only when EVAL_HOOK=1 (env flag).
 * POST {"claim_id","policy_number","files":[url...],"network":true|false} -> {"status_url"}
 */
export async function POST(req: Request) {
  if (process.env.EVAL_HOOK !== "1") return Response.json({ error: "eval hook disabled" }, { status: 404 });
  let b: any;
  try { b = await req.json(); } catch { return Response.json({ error: "invalid JSON" }, { status: 400 }); }
  const claimId = String(b?.claim_id ?? "").trim();
  const policy = String(b?.policy_number ?? "").trim();
  const files: string[] = Array.isArray(b?.files) ? b.files.filter((f: unknown) => typeof f === "string") : [];
  if (!/^[\w.-]{1,64}$/.test(claimId) || !policy || !files.length) return Response.json({ error: "claim_id, policy_number and files[] required" }, { status: 400 });
  for (const f of files) if (!/^https?:\/\//i.test(f)) return Response.json({ error: "files must be http(s) URLs" }, { status: 400 });

  const origin = process.env.PUBLIC_URL ?? `${req.headers.get("x-forwarded-proto") ?? "https"}://${req.headers.get("x-forwarded-host") ?? req.headers.get("host")}`;
  const status_url = `${origin}/api/eval/claims/${encodeURIComponent(claimId)}`;
  const network = typeof b.network === "boolean" ? b.network : null;
  const existing = await getClaim(claimId);
  const same = existing && JSON.stringify(existing.inputs.map((i) => i.url)) === JSON.stringify(files) && existing.policyNumber === policy && existing.network === network;
  if (!same) {
    await enqueue(newClaim({ claimId, policyNumber: policy, origin: "hook", network, inputs: files.map((u) => ({ name: decodeURIComponent(u.split("?")[0].split("/").pop() || "file"), url: u })) }));
    after(() => runClaim(claimId));
  }
  return Response.json({ status_url }, { status: 202 });
}
