import { ageAt, daysBetween } from "../rules/engine";

/**
 * Fraud / quality signals. 100% deterministic code over extracted fields:
 * the LLM transcribes, this file decides. Each signal carries evidence for the officer.
 */
export type FraudFlag = "duplicate_bill" | "impossible_dates" | "total_mismatch" | "name_age_mismatch";
export interface Signal { flag: FraudFlag; detail: string; evidence: { page?: number; field?: string }[] }

export interface DocFacts {
  page: number; type: string;
  patient_name: string | null; age: number | null; dob: string | null;
  admission_date: string | null; discharge_date: string | null; document_date: string | null;
  document_number: string | null; hospital_name: string | null;
  line_items: { description: string; amount: number }[]; stated_total: number | null;
}

export interface FraudInput {
  docs: DocFacts[];
  core: { memberName: string; age: number; dateOfBirth: string; firstPolicyStartDate: string } | null;
  admissionDate: string | null; dischargeDate: string | null;
  today: string;
  /** other claims that already used this bill fingerprint */
  duplicateOf: { claimId: string; billNumber: string }[];
}

/** fold the confusions OCR makes between look-alike glyphs (rn/m, I/l/1, vv/w, 0/o) so a misread is not called a different person */
const ocrFold = (s: string) => s.replace(/rn/g, "m").replace(/vv/g, "w").replace(/[il1|]/g, "l").replace(/[0]/g, "o");
const norm = (s: string) =>
  ocrFold(s.toLowerCase().replace(/\b(mr|mrs|ms|dr|shri|smt|late)\b\.?/g, "")).replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();

function lev(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function sameName(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  if (!x || !y) return true;
  if (x === y) return true;
  const sx = x.split(" ").sort().join(" "), sy = y.split(" ").sort().join(" ");
  if (sx === sy) return true;
  // tolerate 1 OCR slip per ~8 characters, but a different first or last name is a mismatch
  return 1 - lev(sx, sy) / Math.max(sx.length, sy.length) >= 0.85;
}

export function fraudSignals(inp: FraudInput): Signal[] {
  const out: Signal[] = [];
  const bills = inp.docs.filter((d) => d.type === "bill");

  // total_mismatch: printed total vs sum of its own lines
  for (const b of bills) {
    if (b.stated_total != null && b.line_items.length) {
      const sum = b.line_items.reduce((s, l) => s + l.amount, 0);
      if (Math.abs(sum - b.stated_total) > 1)
        out.push({ flag: "total_mismatch", detail: `Bill total ₹${b.stated_total.toLocaleString("en-IN")} does not match the sum of its line items ₹${sum.toLocaleString("en-IN")} (difference ₹${(b.stated_total - sum).toLocaleString("en-IN")}) (clause 7.4)`, evidence: [{ page: b.page, field: "stated_total" }] });
    }
  }

  // impossible_dates
  const dateEv: Signal["evidence"] = [];
  const problems: string[] = [];
  for (const d of inp.docs) {
    if (d.admission_date && d.discharge_date && d.discharge_date < d.admission_date) {
      problems.push(`discharge ${d.discharge_date} is before admission ${d.admission_date} (page ${d.page})`);
      dateEv.push({ page: d.page, field: "discharge_date" });
    }
    for (const k of ["admission_date", "discharge_date", "document_date"] as const) {
      const v = d[k];
      if (v && v > inp.today) { problems.push(`${k.replace("_", " ")} ${v} is in the future (page ${d.page})`); dateEv.push({ page: d.page, field: k }); }
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) { problems.push(`${k} "${v}" is not a valid date (page ${d.page})`); dateEv.push({ page: d.page, field: k }); }
    }
    if (d.type === "bill" && d.document_date && d.admission_date && d.document_date < d.admission_date) {
      problems.push(`bill dated ${d.document_date} before admission ${d.admission_date} (page ${d.page})`);
      dateEv.push({ page: d.page, field: "document_date" });
    }
  }
  // dates that disagree between documents
  const adm = [...new Set(inp.docs.map((d) => d.admission_date).filter(Boolean))];
  const dis = [...new Set(inp.docs.map((d) => d.discharge_date).filter(Boolean))];
  if (adm.length > 1) problems.push(`documents disagree on admission date (${adm.join(" vs ")})`);
  if (dis.length > 1) problems.push(`documents disagree on discharge date (${dis.join(" vs ")})`);
  if (inp.core && inp.admissionDate && inp.admissionDate < inp.core.firstPolicyStartDate)
    problems.push(`admission ${inp.admissionDate} is before policy start ${inp.core.firstPolicyStartDate}`);
  if (inp.admissionDate && inp.dischargeDate && daysBetween(inp.admissionDate, inp.dischargeDate) > 120)
    problems.push(`implausible stay of ${daysBetween(inp.admissionDate, inp.dischargeDate)} days`);
  if (problems.length)
    out.push({ flag: "impossible_dates", detail: `${problems.join("; ")} (clause 7.4)`, evidence: dateEv });

  // name_age_mismatch: across documents and against the core record
  const named = inp.docs.filter((d) => d.patient_name);
  const refName = inp.core?.memberName ?? named[0]?.patient_name ?? null;
  const na: string[] = [];
  const naEv: Signal["evidence"] = [];
  if (refName) {
    for (const d of named) {
      if (!sameName(refName, d.patient_name!)) {
        na.push(`name "${d.patient_name}" on page ${d.page} (${d.type}) differs from "${refName}"${inp.core ? " on the policy" : ""}`);
        naEv.push({ page: d.page, field: "patient_name" });
      }
    }
  }
  const refAge = inp.core && inp.admissionDate ? ageAt(inp.core.dateOfBirth, inp.admissionDate) : inp.core?.age ?? null;
  for (const d of inp.docs) {
    const a = d.age ?? (d.dob && inp.admissionDate ? ageAt(d.dob, inp.admissionDate) : null);
    if (a != null && refAge != null && Math.abs(a - refAge) > 1) {
      na.push(`age ${a} on page ${d.page} (${d.type}) differs from policy age ${refAge}`);
      naEv.push({ page: d.page, field: "age" });
    }
  }
  const ages = [...new Set(inp.docs.map((d) => d.age).filter((a): a is number => a != null))];
  if (!inp.core && ages.length > 1 && Math.max(...ages) - Math.min(...ages) > 1) na.push(`documents disagree on age (${ages.join(" vs ")})`);
  if (na.length) out.push({ flag: "name_age_mismatch", detail: `${na.join("; ")} (clause 7.4)`, evidence: naEv });

  // duplicate_bill: same bill already used by another claim
  if (inp.duplicateOf.length)
    out.push({
      flag: "duplicate_bill",
      detail: `Bill ${inp.duplicateOf.map((d) => `${d.billNumber} already submitted on claim ${d.claimId}`).join("; ")} (clause 7.4)`,
      evidence: bills.map((b) => ({ page: b.page, field: "document_number" })),
    });
  return out;
}

/** stable fingerprint of a bill, used to detect the same bill on a different claim */
export function billFingerprint(b: Pick<DocFacts, "document_number" | "stated_total" | "hospital_name" | "line_items">): string {
  const total = b.stated_total ?? b.line_items.reduce((s, l) => s + l.amount, 0);
  return `${(b.hospital_name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")}|${(b.document_number ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")}|${total}`;
}
