export type Plan = "SMART" | "FAMILY" | "SENIOR";

export type LineCategory =
  | "room_rent"
  | "nursing"
  | "doctor_visit"
  | "surgeon"
  | "anaesthetist"
  | "ot"
  | "pharmacy"
  | "implants"
  | "consumables"
  | "diagnostics"
  | "nonpayable"
  | "other";

export type ClaimType = "inpatient" | "daycare";

export interface BillLine {
  /** stable id so the workbench can link the line back to its source page */
  id?: string;
  description: string;
  amount: number;
  /** set by the categoriser (keywords first, LLM only for what keywords cannot place) */
  category?: LineCategory;
}

export interface RoomStay {
  type: "normal" | "icu";
  ratePerDay: number;
  days: number;
}

export interface AdjudicationInput {
  plan: Plan;
  sumInsured: number;
  /** Age at admission. Computed from DOB by the caller when the core system has it. */
  ageAtAdmission: number;
  firstPolicyStartDate: string; // YYYY-MM-DD
  admissionDate: string; // YYYY-MM-DD
  dischargeDate: string; // YYYY-MM-DD
  diagnosis: string;
  procedure?: string;
  /** Free text of the discharge summary: used for the "day care" signal. */
  dischargeText?: string;
  lines: BillLine[];
  rooms: RoomStay[];
  /** true / false from the hospital master (or test hook); null = unknown. */
  network: boolean | null;
  /** number of eyes operated (cataract sub-limit is per eye). */
  eyes?: number;
  /** evals only: run a claim under a specific rules version instead of the one its admission date selects */
  forceRulesVersion?: "2026.1" | "2027.1";
}

export interface LineResult {
  id?: string;
  description: string;
  category: LineCategory;
  billed: number;
  payable: number;
  /** clause that decided the line, e.g. "5.1" */
  clause: string | null;
  reason: string;
}

export interface Step {
  key: string;
  label: string;
  clause: string | null;
  /** running payable after this step */
  amountAfter: number;
  /** change this step caused (negative = deduction) */
  delta: number;
}

export interface Citation {
  clause: string;
  /** verbatim text from the policy wording (or the dated amendment) */
  text: string;
  source: "policy_wording" | "amendment_2027";
}

export interface Adjudication {
  rulesVersion: string;
  claimType: ClaimType;
  claimTypeReason: string;
  billed: number;
  payable: number;
  /** approve | partial | reject from the money alone. Fraud / data issues turn it into query later. */
  outcome: "approve" | "partial" | "reject";
  lines: LineResult[];
  steps: Step[];
  copay: { agePct: number; networkPct: number; totalPct: number; cappedAt: number | null };
  reasons: string[];
  clauses: string[];
  citations: Citation[];
  /** things an officer must resolve before this number can be trusted */
  blockers: string[];
}
