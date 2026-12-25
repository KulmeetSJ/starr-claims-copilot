import { z } from "zod";

export const PAGE_TYPES = ["bill", "discharge", "prescription", "id", "lab", "other"] as const;
export type PageType = (typeof PAGE_TYPES)[number];

const box = z.array(z.number()).describe("[x0,y0,x1,y1] of the value, normalised 0..1 from the top-left of the page");

/** What the vision model returns for ONE page. Everything is transcribed, nothing is decided. */
export const PageExtractionSchema = z.object({
  page_type: z.enum(PAGE_TYPES).describe("bill = hospital bill/invoice; discharge = discharge summary; prescription = doctor's prescription (may be handwritten); id = member ID card or government ID; lab = lab/investigation report; other"),
  legible: z.boolean().default(true).describe("false if the page is too blurry/cropped to read reliably"),
  language: z.string().default("unknown").describe("main language of the text, e.g. English, Hindi, mixed"),
  hospital_name: z.string().nullable(),
  patient_name: z.string().nullable().describe("exactly as written"),
  age: z.number().nullable().describe("age in years as written on THIS page, else null"),
  sex: z.string().nullable(),
  policy_number: z.string().nullable(),
  document_number: z.string().nullable().describe("bill number / invoice number / IP number / report number"),
  document_date: z.string().nullable().describe("date printed on the document (bill date, report date) as YYYY-MM-DD"),
  admission_date: z.string().nullable().describe("YYYY-MM-DD exactly as written, even if it looks wrong"),
  discharge_date: z.string().nullable().describe("YYYY-MM-DD exactly as written, even if it looks wrong"),
  diagnosis: z.string().nullable().describe("diagnosis name only, WITHOUT any ICD code in brackets, e.g. \"Dengue fever\" not \"Dengue fever (A90)\""),
  procedure: z.string().nullable(),
  eyes_operated: z.enum(["left", "right", "both"]).nullable().describe("cataract only"),
  discharge_text: z.string().nullable().describe("for a discharge summary: the free-text course/remarks, verbatim and short. Keep words like 'day care'."),
  dob: z.string().nullable().describe("date of birth YYYY-MM-DD (ID cards)"),
  plan_name: z.string().nullable().describe("insurance plan named on an ID card"),
  sum_insured: z.number().nullable(),
  room: z.object({
    type: z.enum(["normal", "icu"]).describe("ICU/intensive care = icu; any other room/ward = normal"),
    rate_per_day: z.number().nullable(),
    days: z.number().nullable(),
    description: z.string().nullable().describe("room text as printed, e.g. 'Single room @ Rs 5,000/day x 6'"),
  }).nullable(),
  line_items: z.array(z.object({
    description: z.string(),
    amount: z.number().describe("rupees, number only"),
    box: box.nullable().catch(null),
  })).default([]).describe("every charge row on a bill, in order; empty for non-bills"),
  stated_total: z.number().nullable().describe("the TOTAL printed on the bill, not your own sum"),
  boxes: z.array(z.object({
    field: z.enum(["patient_name", "age", "admission_date", "discharge_date", "diagnosis", "stated_total", "document_number", "document_date", "policy_number", "hospital_name", "dob"]),
    box,
  })).catch([]).describe("best-effort location of key printed values"),
  quality_notes: z.array(z.string()).default([]).describe("visible oddities: overwritten digits, different fonts in one line, whiteout, pasted-over amounts, stamps covering text. Empty if none."),
});
export type PageExtraction = z.infer<typeof PageExtractionSchema>;

export const LineClassSchema = z.object({
  items: z.array(z.object({
    index: z.number(),
    category: z.enum(["room_rent", "nursing", "doctor_visit", "surgeon", "anaesthetist", "ot", "pharmacy", "implants", "consumables", "diagnostics", "nonpayable", "other"]),
    why: z.string().describe("one short phrase"),
  })),
});
