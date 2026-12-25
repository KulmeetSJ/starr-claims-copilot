import { describe, it, expect } from "vitest";
import { fraudSignals, sameName, billFingerprint, type DocFacts } from "@/lib/fraud/signals";

const doc = (o: Partial<DocFacts>): DocFacts => ({
  page: 1, type: "bill", patient_name: "Geeta Menon", age: 52, dob: null, admission_date: "2026-11-21", discharge_date: "2026-11-27",
  document_date: "2026-11-27", document_number: "APO/1", hospital_name: "Apollo Lite", line_items: [{ description: "Pharmacy", amount: 100 }], stated_total: 100, ...o,
});
const core = { memberName: "Geeta Menon", age: 52, dateOfBirth: "1974-03-09", firstPolicyStartDate: "2024-01-20" };
const run = (docs: DocFacts[], dup: any[] = []) => fraudSignals({ docs, core, admissionDate: "2026-11-21", dischargeDate: "2026-11-27", today: "2026-12-25", duplicateOf: dup });

describe("fraud signals", () => {
  it("clean claim raises nothing", () => expect(run([doc({}), doc({ page: 2, type: "discharge", line_items: [], stated_total: null })])).toEqual([]));
  it("total_mismatch when printed total differs from lines", () =>
    expect(run([doc({ stated_total: 150 })]).map((s) => s.flag)).toEqual(["total_mismatch"]));
  it("impossible_dates: discharge before admission", () =>
    expect(run([doc({ admission_date: "2026-10-17", discharge_date: "2026-10-16" })]).map((s) => s.flag)).toContain("impossible_dates"));
  it("impossible_dates: documents disagree", () =>
    expect(run([doc({}), doc({ page: 2, type: "discharge", discharge_date: "2026-11-25", line_items: [], stated_total: null })]).map((s) => s.flag)).toContain("impossible_dates"));
  it("name_age_mismatch: different name on discharge", () =>
    expect(run([doc({}), doc({ page: 2, type: "discharge", patient_name: "Sunita Menon", line_items: [], stated_total: null })]).map((s) => s.flag)).toContain("name_age_mismatch"));
  it("name_age_mismatch: age far from policy age", () =>
    expect(run([doc({ age: 31 })]).map((s) => s.flag)).toContain("name_age_mismatch"));
  it("OCR-level name slips and reordering are tolerated", () => {
    expect(sameName("Geeta Menon", "Menon Geeta")).toBe(true);
    expect(sameName("Geeta Menon", "Geeta Menan")).toBe(true);
    expect(sameName("Geeta Menon", "Dr. Geeta Menon")).toBe(true);
    expect(sameName("Shobha Kulkarni", "Shobha Kulkami")).toBe(true); // rn -> m
    expect(sameName("Anita Iyer", "Anita lyer")).toBe(true); // I -> l
    expect(sameName("Ramesh Pillai", "Ramesh Joshi")).toBe(false);
    expect(sameName("Geeta Menon", "Sunita Menon")).toBe(false);
  });
  it("duplicate_bill from another claim", () =>
    expect(run([doc({})], [{ claimId: "CLM001", billNumber: "APO/1" }]).map((s) => s.flag)).toContain("duplicate_bill"));
  it("fingerprint ignores case and punctuation", () =>
    expect(billFingerprint(doc({ document_number: "apo/1" }))).toBe(billFingerprint(doc({ document_number: "APO-1" }))));
});
