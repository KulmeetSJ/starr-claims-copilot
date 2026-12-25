import type { PageExtraction } from "./ingest/schema";
import type { Adjudication } from "./rules/types";
import type { Signal } from "./fraud/signals";
import type { CorePolicy } from "./core/soap";

export type ClaimStatus = "queued" | "processing" | "ready" | "failed";
export type Decision = "approve" | "partial" | "reject" | "query";

export interface PageRef { n: number; fileIdx: number; fileName: string; key: string; contentType: string; sha256: string }
export interface PageDoc { page: number; fileName: string; data: PageExtraction }

export interface Step { name: string; ms: number; costInr?: number; note?: string }

export interface Fact<T = string | number | null> { value: T; page: number | null; field?: string; box?: number[] | null }

export interface Facts {
  patient_name: Fact<string | null>; admission_date: Fact<string | null>; discharge_date: Fact<string | null>;
  diagnosis: Fact<string | null>; total_billed: Fact<number | null>; hospital_name: Fact<string | null>;
  bill_number: Fact<string | null>;
  lines: { id: string; description: string; amount: number; page: number; box?: number[] | null; category?: string; categorySource?: "keyword" | "llm" }[];
  rooms: { type: "normal" | "icu"; ratePerDay: number; days: number; page: number }[];
  stated_total: number | null; lines_sum: number;
  procedure: string | null; eyes: number; dischargeText: string | null;
}

export interface ReviewEvent { at: string; by: string; action: "approve" | "override" | "set_network" | "reprocess" | "push"; detail: string; before?: unknown; after?: unknown }

export interface CoreSync {
  state: "not_pushed" | "pending" | "synced" | "mismatch" | "failed";
  revision: number; requestId?: string; referenceNumber?: string; coreStatus?: string; corePayable?: number | null;
  attempts?: number; lastError?: string; at?: string;
}

export interface ClaimRecord {
  claimId: string; policyNumber: string; origin: "hook" | "workbench"; network: boolean | null; networkSource: "hook" | "hospital" | "officer" | "unknown";
  status: ClaimStatus; createdAt: string; updatedAt: string; attempts: number; error?: string;
  inputs: { name: string; url?: string; key?: string }[];
  progress: { step: string; done: number; total: number };
  pages: PageRef[]; docs: PageDoc[]; notes: string[];
  facts?: Facts; policy?: CorePolicy; ageAtAdmission?: number;
  adjudication?: Adjudication; signals: Signal[];
  decision?: Decision; payable?: number; reason?: string; narrative?: { text: string; citations: string[]; model: string } | null;
  steps: Step[]; costInr: number;
  review: { state: "pending" | "approved" | "overridden"; finalDecision?: Decision; finalPayable?: number; reason?: string; by?: string; at?: string };
  audit: ReviewEvent[];
  coreSync: CoreSync;
  finishedAt?: string;
}
