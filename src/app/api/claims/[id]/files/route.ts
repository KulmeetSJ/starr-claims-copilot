import { getClaim, saveClaim } from "@/lib/pipeline";
import { putFile } from "@/lib/files";
import { sniff } from "@/lib/ingest/pdf";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const c = await getClaim(id);
  if (!c) return Response.json({ error: "not found" }, { status: 404 });
  const form = await req.formData();
  const f = form.get("file");
  if (!(f instanceof File)) return Response.json({ error: "file required" }, { status: 400 });
  const buf = Buffer.from(await f.arrayBuffer());
  if (sniff(buf) === "unknown") return Response.json({ error: "only PDF, JPEG, PNG or WebP" }, { status: 415 });
  const name = f.name.replace(/[^\w.-]/g, "_").slice(0, 80);
  const key = `claims/${id}/upload/${c.inputs.length}-${name}`;
  await putFile(key, buf, f.type || "application/octet-stream");
  c.inputs.push({ name, key });
  await saveClaim(c);
  return Response.json({ ok: true, files: c.inputs.length });
}
