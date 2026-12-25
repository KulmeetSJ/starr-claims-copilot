import { PLAN_CONFIG, clauseText, roomLimitPerDay } from "../policy";
import { categorizeByKeyword } from "./categorize";
import { NON_NETWORK_COPAY_PCT, TOTAL_COPAY_CAP_PCT, rulesVersionById, rulesVersionFor } from "./versions";
import type {
  Adjudication, AdjudicationInput, ClaimType, LineCategory, LineResult, Step,
} from "./types";

/**
 * THE RULES ENGINE. Every rupee in a decision comes from this file. No LLM is involved here:
 * the same input always gives the same output, and every line carries the clause that decided it.
 *
 * Order of operations (this order matters, see policy 6.1 "after all other deductions and sub-limits"):
 *   1. waiting periods (3.1, 3.2)       -> reject, payable 0
 *   2. non-payables (5.1)               -> line payable 0
 *   3. room rent cap + proportionate    -> 4.1 / 4.2   (skipped for day-care claims from 2027)
 *   4. cataract sub-limit               -> 4.3
 *   5. co-pay: age (6.1) + non-network (A2, 2027+), total capped at 30%
 *   6. sum insured cap                  -> 1.3
 */

/** payable ≥ this share of billed, with nothing but 5.1 incidentals taken off, reads as "approve". */
export const APPROVE_MIN_RATIO = 0.98;

const PROPORTIONAL: LineCategory[] = ["nursing", "doctor_visit", "surgeon", "anaesthetist", "ot"];
const SPECIFIC_WAITING = /cataract|inguinal\s*hernia|\bhernia\b|knee\s*replacement|hysterectomy|kidney\s*stone|renal\s*calcul|lithotripsy|urolithiasis/i;
const ACCIDENT = /fracture|injur|accident|trauma|burn|laceration|fall\b/i;
const CATARACT = /cataract/i;

export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z");
  return Math.round(ms / 86400000);
}

export function addMonths(date: string, months: number): string {
  const d = new Date(date + "T00:00:00Z");
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() !== day) d.setUTCDate(0); // 31 Jan + 1 month -> end of Feb
  return d.toISOString().slice(0, 10);
}

export function ageAt(dob: string, onDate: string): number {
  const b = new Date(dob + "T00:00:00Z");
  const d = new Date(onDate + "T00:00:00Z");
  let age = d.getUTCFullYear() - b.getUTCFullYear();
  const m = d.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && d.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

export function detectClaimType(
  admissionDate: string, dischargeDate: string, dischargeText?: string,
): { type: ClaimType; reason: string } {
  if (dischargeText && /day[\s-]?care/i.test(dischargeText))
    return { type: "daycare", reason: 'discharge summary says "day care"' };
  if (admissionDate && admissionDate === dischargeDate)
    return { type: "daycare", reason: "admission and discharge are on the same date" };
  return { type: "inpatient", reason: "stay of 24 hours or more (admission and discharge on different dates)" };
}

/** payable lines are whole rupees at every stage, as the claims team computes them by hand */
const addReason = (l: LineResult, text: string) => {
  l.reason = l.reason === "Payable in full" ? text : `${l.reason}; ${text}`;
};
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

export function adjudicate(input: AdjudicationInput): Adjudication {
  const version = input.forceRulesVersion ? rulesVersionById(input.forceRulesVersion) : rulesVersionFor(input.admissionDate);
  const cfg = PLAN_CONFIG[input.plan];
  const reasons: string[] = [];
  const clauses = new Set<string>();
  const blockers: string[] = [];
  const steps: Step[] = [];

  // --- claim type (only becomes a rule from the 2027 policy year) -----------------------------
  const detected = detectClaimType(input.admissionDate, input.dischargeDate, input.dischargeText);
  const dayCareApplies = version.dayCare && detected.type === "daycare";
  const claimType: ClaimType = dayCareApplies ? "daycare" : "inpatient";
  const claimTypeReason = dayCareApplies
    ? `Day-care claim: ${detected.reason} (rules ${version.id}, admitted on/after 1 Jan 2027)`
    : detected.type === "daycare"
      ? `Treated as inpatient: admitted before 1 Jan 2027, so the day-care claim type does not apply (rules ${version.id})`
      : `Inpatient claim: ${detected.reason}`;
  if (dayCareApplies) clauses.add("A1");

  // --- 1. categorise lines ----------------------------------------------------------------
  const lines: LineResult[] = input.lines.map((l) => {
    const category = l.category ?? categorizeByKeyword(l.description) ?? "other";
    return {
      id: l.id, description: l.description, category, billed: l.amount, payable: l.amount,
      clause: null, reason: "Payable in full",
    };
  });
  const billed = lines.reduce((s, l) => s + l.billed, 0);
  /** scale every payable line by `factor` but make the lines add up to exactly `target` whole rupees */
  const scaleTo = (factor: number, target: number) => {
    lines.forEach((l) => { l.payable = Math.round(l.payable * factor); });
    const drift = Math.round(target) - lines.reduce((s, l) => s + l.payable, 0);
    const big = [...lines].sort((a, b) => b.payable - a.payable)[0];
    if (drift !== 0 && big && big.payable + drift >= 0) big.payable += drift;
  };
  const roundLines = () => lines.forEach((l) => { l.payable = Math.round(l.payable); });
  let running = billed;
  const push = (key: string, label: string, clause: string | null, after: number) => {
    steps.push({ key, label, clause, amountAfter: Math.round(after), delta: Math.round(after - running) });
    running = Math.round(after);
  };
  push("billed", "Total billed (sum of line items)", null, billed);
  steps[0].delta = 0;

  const finish = (outcome: Adjudication["outcome"], payable: number, copay: Adjudication["copay"]): Adjudication => {
    const cl = [...clauses].sort();
    return {
      rulesVersion: version.id, claimType, claimTypeReason, billed, payable: Math.round(payable), outcome,
      lines, steps, copay, reasons, clauses: cl,
      citations: cl.map((c) => clauseText(input.plan, c)).filter((c): c is NonNullable<typeof c> => !!c),
      blockers,
    };
  };
  const noCopay = { agePct: 0, networkPct: 0, totalPct: 0, cappedAt: null };

  // --- 2. waiting periods -----------------------------------------------------------------
  const isAccident = ACCIDENT.test(input.diagnosis);
  const sinceStart = daysBetween(input.firstPolicyStartDate, input.admissionDate);
  if (sinceStart < 30 && !isAccident) {
    clauses.add("3.1");
    reasons.push(`Admitted ${sinceStart} days after policy start: initial 30-day waiting period (clause 3.1), nothing payable`);
    lines.forEach((l) => { l.payable = 0; l.clause = "3.1"; l.reason = "Initial waiting period (3.1)"; });
    push("waiting", "Initial waiting period", "3.1", 0);
    return finish("reject", 0, noCopay);
  }
  if (SPECIFIC_WAITING.test(`${input.diagnosis} ${input.procedure ?? ""}`)) {
    const eligible = addMonths(input.firstPolicyStartDate, 24);
    if (input.admissionDate < eligible) {
      clauses.add("3.2");
      reasons.push(`Specific waiting period: treatment payable only from ${eligible} (24 months after first policy start ${input.firstPolicyStartDate}) (clause 3.2), nothing payable`);
      lines.forEach((l) => { l.payable = 0; l.clause = "3.2"; l.reason = "Specific waiting period (3.2)"; });
      push("waiting", "Specific waiting period", "3.2", 0);
      return finish("reject", 0, noCopay);
    }
  }

  // --- 3. non-payables (5.1) ----------------------------------------------------------------
  let np = 0;
  for (const l of lines) {
    if (l.category === "nonpayable") {
      np += l.billed; l.payable = 0; l.clause = "5.1";
      l.reason = "Non-payable item (clause 5.1)";
    }
  }
  if (np > 0) {
    clauses.add("5.1");
    reasons.push(`Non-payable items ${inr(np)} removed (clause 5.1)`);
    push("nonpayable", "Non-payable items removed", "5.1", running - np);
  }

  // --- 4. room rent cap + proportionate deduction ---------------------------------------------
  if (dayCareApplies) {
    reasons.push("Day-care claim: room-rent cap and proportionate deduction not applied (clause A1)");
  } else {
    const roomLines = lines.filter((l) => l.category === "room_rent");
    const chargedRoom = roomLines.reduce((s, l) => s + l.billed, 0);
    let rooms = input.rooms.filter((r) => r.ratePerDay > 0 && r.days > 0);
    if (rooms.length === 0 && chargedRoom > 0) {
      const days = Math.max(1, daysBetween(input.admissionDate, input.dischargeDate));
      rooms = [{ type: "normal", ratePerDay: chargedRoom / days, days }];
      blockers.push("Room rate/days not stated on the bill: derived from stay length, officer to confirm");
    }
    if (chargedRoom > 0 && rooms.length > 0) {
      const allowed = rooms.reduce(
        (s, r) => s + Math.min(r.ratePerDay, roomLimitPerDay(input.plan, input.sumInsured, r.type)) * r.days, 0);
      const stated = rooms.reduce((s, r) => s + r.ratePerDay * r.days, 0);
      const over = rooms.some((r) => r.ratePerDay > roomLimitPerDay(input.plan, input.sumInsured, r.type));
      if (over && stated > 0) {
        const ratio = Math.min(1, allowed / stated);
        const limits = [...new Set(rooms.map((r) => `${r.type === "icu" ? "ICU" : "room"} ${inr(roomLimitPerDay(input.plan, input.sumInsured, r.type))}/day`))].join(", ");
        clauses.add("4.1"); clauses.add("4.2");
        const before = running;
        for (const l of lines) {
          if (l.payable === 0) continue;
          if (l.category === "room_rent") {
            l.payable = roomLines.length === 1 ? Math.min(l.billed, allowed) : l.billed * ratio; l.clause = "4.1";
            l.reason = `Room rent capped at the plan limit (${limits}) (clause 4.1)`;
          } else if (PROPORTIONAL.includes(l.category)) {
            l.payable = l.billed * ratio; l.clause = "4.2";
            l.reason = `Paid at ${(ratio * 100).toFixed(2)}% = room limit ÷ room rent charged (clause 4.2)`;
          }
        }
        roundLines();
        const after = lines.reduce((s, l) => s + l.payable, 0);
        reasons.push(`Room rent above limit (${limits}): room paid up to limit, nursing/doctor/surgeon/anaesthetist/OT paid at ${(ratio * 100).toFixed(2)}% (clauses 4.1, 4.2); pharmacy, implants, consumables, diagnostics not reduced`);
        push("room", "Room-rent cap and proportionate deduction", "4.1, 4.2", running + (after - before));
      }
    }
  }

  // --- 5. cataract sub-limit ----------------------------------------------------------------
  const sumLines = () => lines.reduce((s, l) => s + l.payable, 0);
  let afterDeductions = sumLines();
  if (CATARACT.test(`${input.diagnosis} ${input.procedure ?? ""}`)) {
    const eyes = Math.max(1, input.eyes ?? 1);
    const limit = cfg.cataractLimit * eyes;
    if (afterDeductions > limit) {
      clauses.add("4.3");
      const ratio = limit / afterDeductions;
      for (const l of lines) {
        if (l.payable > 0) {
          l.clause = l.clause ?? "4.3";
          addReason(l, `Cataract sub-limit ${inr(limit)} applied pro-rata (clause 4.3)`);
        }
      }
      reasons.push(`Cataract sub-limit ${inr(cfg.cataractLimit)} per eye${eyes > 1 ? ` × ${eyes} eyes` : ""}: ${inr(afterDeductions)} reduced to ${inr(limit)} (clause 4.3)`);
      scaleTo(ratio, limit);
      afterDeductions = limit;
      push("cataract", "Cataract sub-limit", "4.3", limit);
    }
  }

  // --- 6. co-pay: age, then non-network, total capped ------------------------------------------
  const agePct = input.ageAtAdmission >= cfg.ageMin ? cfg.agePct : 0;
  let networkPct = 0;
  if (version.nonNetworkCopay) {
    if (input.network === false) networkPct = NON_NETWORK_COPAY_PCT;
    else if (input.network === null) blockers.push("Hospital network status unknown: officer must set it before the 15% non-network co-pay can be decided (clause A2)");
  }
  const rawPct = agePct + networkPct;
  const totalPct = Math.min(rawPct, TOTAL_COPAY_CAP_PCT);
  const copay = { agePct, networkPct, totalPct, cappedAt: rawPct > TOTAL_COPAY_CAP_PCT ? TOTAL_COPAY_CAP_PCT : null };
  let payable = afterDeductions;
  if (totalPct > 0 && afterDeductions > 0) {
    if (agePct > 0) clauses.add("6.1");
    if (networkPct > 0) clauses.add("A2");
    for (const l of lines) {
      if (l.payable > 0) {
        addReason(l, `Co-pay ${totalPct}% applied`);
        l.clause = l.clause ?? (agePct > 0 ? "6.1" : "A2");
      }
    }
    payable = Math.round(afterDeductions * (1 - totalPct / 100));
    scaleTo(1 - totalPct / 100, payable);
    const parts = [agePct > 0 ? `age/plan ${agePct}% (clause 6.1)` : "", networkPct > 0 ? `non-network ${networkPct}% (clause A2)` : ""].filter(Boolean).join(" + ");
    reasons.push(
      `Co-pay ${parts}${copay.cappedAt ? ` = ${rawPct}%, capped at ${TOTAL_COPAY_CAP_PCT}%` : ""} on ${inr(afterDeductions)} → ${inr(payable)} payable`);
    push("copay", `Co-pay ${totalPct}%${copay.cappedAt ? " (capped)" : ""}`, [agePct > 0 ? "6.1" : "", networkPct > 0 ? "A2" : ""].filter(Boolean).join(", "), payable);
  }

  // --- 7. sum insured cap -------------------------------------------------------------------
  if (payable > input.sumInsured) {
    clauses.add("1.3");
    reasons.push(`Capped at sum insured ${inr(input.sumInsured)} (clause 1.3)`);
    const r = input.sumInsured / payable;
    scaleTo(r, input.sumInsured);
    payable = input.sumInsured;
    push("si", "Sum insured cap", "1.3", payable);
  }

  roundLines();
  const target = lines.reduce((s, l) => s + l.payable, 0);
  payable = target;

  const outcome: Adjudication["outcome"] =
    target <= 0 ? "reject" : target >= billed * APPROVE_MIN_RATIO ? "approve" : "partial";
  if (outcome === "reject") reasons.push("Nothing payable after deductions");
  if (reasons.length === 0) reasons.push("Payable as per policy");
  return finish(outcome, target, copay);
}
