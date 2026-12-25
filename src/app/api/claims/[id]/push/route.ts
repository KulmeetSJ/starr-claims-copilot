import { pushDecision, reconcile } from "@/lib/sync";
export const maxDuration = 120;
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({}));
  try {
    const r = b?.reconcileOnly ? await reconcile(id) : await pushDecision(id, b?.officer ?? "officer");
    return Response.json(r);
  } catch (e) { return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 }); }
}
