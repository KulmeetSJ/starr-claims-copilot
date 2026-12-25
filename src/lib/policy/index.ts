import clauses from "./clauses.json";
import type { Plan, Citation } from "../rules/types";

export const PLAN_NAMES: Record<Plan, string> = {
  SMART: "Starr Smart Health",
  FAMILY: "Starr Family Floater",
  SENIOR: "Starr Senior Care",
};

export interface PlanConfig {
  /** room limit per day: either a % of sum insured or a flat INR amount */
  room: { normal: number; icu: number; kind: "pct_si" | "flat" };
  cataractLimit: number;
  /** age co-pay: pct applies if age >= minAge (minAge 0 = always) */
  agePct: number;
  ageMin: number;
}

export const PLAN_CONFIG: Record<Plan, PlanConfig> = {
  SMART: { room: { normal: 1, icu: 2, kind: "pct_si" }, cataractLimit: 40000, agePct: 10, ageMin: 61 },
  FAMILY: { room: { normal: 6000, icu: 12000, kind: "flat" }, cataractLimit: 35000, agePct: 0, ageMin: 0 },
  SENIOR: { room: { normal: 5000, icu: 10000, kind: "flat" }, cataractLimit: 30000, agePct: 20, ageMin: 0 },
};

export function roomLimitPerDay(plan: Plan, sumInsured: number, type: "normal" | "icu"): number {
  const c = PLAN_CONFIG[plan].room;
  const v = type === "icu" ? c.icu : c.normal;
  return c.kind === "pct_si" ? Math.round((sumInsured * v) / 100) : v;
}

/**
 * Dated amendment for the 2027 policy year (client change request M7). It is not in the
 * policy PDFs, so it is stored here and cited as "amendment_2027".
 */
export const AMENDMENT_2027: Record<string, string> = {
  "A1": "Day-care claims (admission on or after 1 Jan 2027). A treatment finished in under 24 hours is payable without the 24-hour hospitalisation rule. Room-rent capping and proportionate deduction do not apply. Clauses 3.1, 3.2, 4.3, 5.1 and 6.1 still apply.",
  "A2": "Non-network hospital co-pay (admission on or after 1 Jan 2027). A claim from a hospital outside the Starr network carries a 15% co-pay, applied after all other deductions and in addition to any age co-pay. Total co-pay never exceeds 30%.",
};

const data = clauses as Record<string, { title: string; clauses: Record<string, string>; sections: Record<string, string> }>;

export function clauseText(plan: Plan, id: string): Citation | null {
  if (id.startsWith("A")) {
    const t = AMENDMENT_2027[id];
    return t ? { clause: id, text: t, source: "amendment_2027" } : null;
  }
  const t = data[plan]?.clauses[id];
  return t ? { clause: id, text: t, source: "policy_wording" } : null;
}

/** The full wording of one plan as a single string (for LLM context). */
export function policyWording(plan: Plan): string {
  const d = data[plan];
  return Object.entries(d.clauses).map(([k, v]) => `${k} ${v}`).join("\n");
}

export function validClauseIds(plan: Plan): string[] {
  return [...Object.keys(data[plan].clauses), ...Object.keys(AMENDMENT_2027)];
}
