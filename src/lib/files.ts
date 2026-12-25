import fs from "node:fs";
import path from "node:path";
import { put, get } from "@vercel/blob";

/**
 * Page images / originals. Vercel Blob (PRIVATE) when BLOB_READ_WRITE_TOKEN is set,
 * otherwise the local disk (dev / docker compose volume). Files are served only through
 * /api/files so documents are never on a public URL.
 */
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const localDir = () => process.env.FILES_DIR ?? (process.env.VERCEL ? "/tmp/starr-files" : path.join(process.cwd(), ".data", "files"));

export async function putFile(key: string, data: Buffer, contentType: string): Promise<void> {
  if (useBlob()) {
    await put(key, data, { access: "private", contentType, allowOverwrite: true, addRandomSuffix: false });
    return;
  }
  const p = path.join(localDir(), key);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
  fs.writeFileSync(p + ".type", contentType);
}

export async function getFile(key: string): Promise<{ data: Buffer; contentType: string } | null> {
  if (key.includes("..")) return null;
  if (useBlob()) {
    const r = await get(key, { access: "private" });
    if (!r || r.statusCode !== 200) return null;
    const data = Buffer.from(await new Response(r.stream).arrayBuffer());
    return { data, contentType: r.blob.contentType };
  }
  const p = path.join(localDir(), key);
  if (!fs.existsSync(p)) return null;
  return { data: fs.readFileSync(p), contentType: fs.existsSync(p + ".type") ? fs.readFileSync(p + ".type", "utf8") : "application/octet-stream" };
}
