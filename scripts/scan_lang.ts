import fs from "node:fs";
import path from "node:path";
import { generateText, Output } from "ai";
import { z } from "zod";
import { EXTRACT_POOL, withPool } from "../src/lib/ingest/models";
import { THINK_OFF } from "../src/lib/ingest/extract";
const S = z.object({ language: z.string(), handwritten: z.boolean(), hindi_snippet: z.string() });
(async () => {
  const root = "data/claims";
  const files: string[] = [];
  for (const c of fs.readdirSync(root).sort()) for (const f of fs.readdirSync(path.join(root, c))) if (/\.jpe?g$/i.test(f)) files.push(path.join(root, c, f));
  const pick = files.filter((_, i) => i % 5 === 0).slice(0, 30);
  const out: any[] = [];
  for (const f of pick) {
    try {
      const { value: r } = await withPool(EXTRACT_POOL(), (model) => generateText({ model, providerOptions: THINK_OFF, abortSignal: AbortSignal.timeout(50000), output: Output.object({ schema: S }),
        messages: [{ role: "user", content: [{ type: "text", text: "Main language of the text on this page (English/Hindi/mixed), is it handwritten, and copy up to 8 Devanagari words if any (else empty)." }, { type: "file", data: fs.readFileSync(f), mediaType: "image/jpeg" }] }] }), "scan");
      out.push({ f, ...(r as any).output }); console.log(f, JSON.stringify((r as any).output));
    } catch (e: any) { console.log(f, "ERR", String(e.message).slice(0, 80)); }
  }
  fs.writeFileSync(process.env.OUT ?? "/tmp/lang.json", JSON.stringify(out, null, 1));
})();
