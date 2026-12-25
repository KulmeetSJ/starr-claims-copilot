import fs from "node:fs";
import { extractPdfJpegs } from "../src/lib/ingest/pdf";
import { extractPage } from "../src/lib/ingest/extract";
(async () => {
  const pdf = fs.readFileSync("data/claims/CLM003/scan_01.pdf");
  const img = extractPdfJpegs(pdf)[0];
  console.log("image bytes", img.length, "model", process.env.EXTRACT_MODEL ?? "default");
  for (let i = 0; i < 2; i++) {
    const t = Date.now();
    try { const r = await extractPage(img, "image/jpeg"); console.log("ok", Date.now() - t, "ms", r.usage.inputTokens, "in", r.usage.outputTokens, "out", r.data.page_type, r.data.line_items.length, "lines"); } catch (e: any) { console.log("err", Date.now() - t, String(e.message).slice(0, 150)); }
  }
})();
