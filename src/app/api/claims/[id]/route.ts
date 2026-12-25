import { after } from "next/server";
import { getClaim, isStale, runClaim } from "@/lib/pipeline";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const c = await getClaim(id);
  if (!c) return Response.json({ error: "not found" }, { status: 404 });
  if (await isStale(c)) after(() => runClaim(id));
  return Response.json(c);
}
