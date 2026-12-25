import fs from "node:fs";
import { extractPdfJpegs } from "../src/lib/ingest/pdf";
import { extractPage } from "../src/lib/ingest/extract";
const id = process.argv[2];
const idx = JSON.parse(fs.readFileSync("data/claims_index.json", "utf8")).find((c: any) => c.claim_id === id);
(async () => {
  await Promise.all(idx.files.map(async (f: string) => {
    const b = fs.readFileSync(`data/claims/${id}/${f}`);
    const img = f.endsWith(".pdf") ? extractPdfJpegs(b)[0] : b;
    const t = Date.now();
    try { const r = await extractPage(img, "image/jpeg"); console.log(f, Date.now() - t, "ms", r.data.page_type, r.usage.outputTokens, "out"); } catch (e: any) { console.log(f, Date.now() - t, "ERR", String(e.message).slice(0, 100)); }
  }));
})();
