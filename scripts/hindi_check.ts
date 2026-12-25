import fs from "node:fs";
import { extractPage } from "../src/lib/ingest/extract";
(async () => {
  const r = await extractPage(fs.readFileSync(process.argv[2]), "image/png");
  const d: any = r.data;
  console.log(JSON.stringify({ type: d.page_type, language: d.language, patient: d.patient_name, age: d.patient_age, adm: d.admission_date, dis: d.discharge_date, dx: d.diagnosis, total: d.stated_total, lines: d.line_items?.map((l: any) => `${l.description}=${l.amount}`), notes: d.quality_notes }, null, 1));
})();
