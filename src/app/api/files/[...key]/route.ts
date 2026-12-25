import { getFile } from "@/lib/files";
export async function GET(_: Request, ctx: { params: Promise<{ key: string[] }> }) {
  const { key } = await ctx.params;
  const f = await getFile(key.map(decodeURIComponent).join("/"));
  if (!f) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(f.data), { headers: { "Content-Type": f.contentType, "Cache-Control": "private, max-age=3600" } });
}
