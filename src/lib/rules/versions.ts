/**
 * Rules are versioned by ADMISSION DATE, not by processing date, so a claim that was already
 * in the queue before the cut-off keeps the rules it was admitted under.
 */
export const POLICY_YEAR_2027_START = "2027-01-01";

export interface RulesVersion {
  id: "2026.1" | "2027.1";
  effectiveFrom: string;
  /** day-care claim type: no room-rent cap / proportionate deduction */
  dayCare: boolean;
  /** 15% co-pay for treatment at a non-network hospital (total co-pay capped) */
  nonNetworkCopay: boolean;
}

export const NON_NETWORK_COPAY_PCT = 15;
export const TOTAL_COPAY_CAP_PCT = 30;

const V2026: RulesVersion = { id: "2026.1", effectiveFrom: "1900-01-01", dayCare: false, nonNetworkCopay: false };
const V2027: RulesVersion = { id: "2027.1", effectiveFrom: POLICY_YEAR_2027_START, dayCare: true, nonNetworkCopay: true };

/** ISO dates (YYYY-MM-DD) compare correctly as strings. */
export function rulesVersionFor(admissionDate: string): RulesVersion {
  return admissionDate >= POLICY_YEAR_2027_START ? V2027 : V2026;
}

export function rulesVersionById(id: "2026.1" | "2027.1"): RulesVersion { return id === "2027.1" ? V2027 : V2026; }
