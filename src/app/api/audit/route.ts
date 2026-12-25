import { readAudit } from "@/lib/audit";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const claim = new URL(req.url).searchParams.get("claim");
  const all = await readAudit();
  return Response.json((claim ? all.filter((a) => a.claimId === claim) : all).slice(-500).reverse());
}
