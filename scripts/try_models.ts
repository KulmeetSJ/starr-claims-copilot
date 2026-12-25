import { generateText } from "ai";
import fs from "node:fs";
const img = fs.readFileSync("data/claims/CLM001/IMG_5569.jpg");
const models = process.argv.slice(2);
(async () => {
  for (const m of models) {
    try {
      const r = await generateText({ model: m, abortSignal: AbortSignal.timeout(60000), messages: [{ role: "user", content: [{ type: "text", text: "Read the member name and policy number." }, { type: "file", data: img, mediaType: "image/jpeg" }] }] });
      console.log("OK  ", m, "->", r.text.replace(/\n/g, " ").slice(0, 100));
    } catch (e: any) { console.log("FAIL", m, "->", String(e.message).slice(0, 110)); }
  }
})();
