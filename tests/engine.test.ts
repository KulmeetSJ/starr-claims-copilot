import { describe, it, expect } from "vitest";
import { adjudicate, ageAt, detectClaimType } from "@/lib/rules/engine";
import type { AdjudicationInput } from "@/lib/rules/types";

const base = (o: Partial<AdjudicationInput> = {}): AdjudicationInput => ({
  plan: "SMART", sumInsured: 500000, ageAtAdmission: 40, firstPolicyStartDate: "2024-01-20",
  admissionDate: "2026-11-21", dischargeDate: "2026-11-27", diagnosis: "Dengue fever",
  lines: [{ description: "Pharmacy", amount: 50000 }], rooms: [], network: true, ...o,
});

// Real claim CLM001 (gold: approve ₹51,300): only clause 5.1 items removed.
const clm001 = base({
  lines: [
    { description: "Room rent", amount: 30000 }, { description: "Nursing charges", amount: 4800 },
    { description: "Doctor visit charges", amount: 7200 }, { description: "Pharmacy", amount: 5300 },
    { description: "Diagnostics", amount: 2800 }, { description: "Consumables", amount: 1200 },
    { description: "Diet charges for attendant", amount: 400 }, { description: "Gloves", amount: 250 },
  ],
  rooms: [{ type: "normal", ratePerDay: 5000, days: 6 }],
});

describe("2026 rules (today's rules)", () => {
  it("CLM001: removes only 5.1 non-payables and approves", () => {
    const r = adjudicate(clm001);
    expect(r.billed).toBe(51950);
    expect(r.payable).toBe(51300);
    expect(r.outcome).toBe("approve");
    expect(r.clauses).toEqual(["5.1"]);
    expect(r.lines.find((l) => l.description === "Gloves")?.payable).toBe(0);
    expect(r.lines.every((l) => l.reason.length > 0)).toBe(true);
  });

  it("proportionate room-rent deduction touches nursing/doctor/OT, not pharmacy/diagnostics", () => {
    // Senior limit 5,000/day; room 10,000 x 2 -> ratio 0.5
    const r = adjudicate(base({
      plan: "SENIOR", ageAtAdmission: 70,
      lines: [
        { description: "Room rent", amount: 20000 }, { description: "Nursing charges", amount: 4000 },
        { description: "Surgeon fees", amount: 10000 }, { description: "Pharmacy", amount: 6000 },
        { description: "Diagnostics", amount: 2000 },
      ],
      rooms: [{ type: "normal", ratePerDay: 10000, days: 2 }],
    }));
    // 10000 + 2000 + 5000 + 6000 + 2000 = 25000, then 20% senior co-pay = 20000
    expect(r.payable).toBe(20000);
    expect(r.lines.find((l) => l.category === "pharmacy")?.payable).toBe(4800); // after 20% co-pay only
    expect(r.clauses).toEqual(expect.arrayContaining(["4.1", "4.2", "6.1"]));
  });

  it("Smart room limit is 1% of sum insured per day (ICU 2%)", () => {
    const r = adjudicate(base({
      sumInsured: 300000,
      lines: [{ description: "ICU charges", amount: 12000 }, { description: "Nursing", amount: 2000 }],
      rooms: [{ type: "icu", ratePerDay: 6000, days: 2 }], // limit 2% of 3L = 6000 -> not above
    }));
    expect(r.payable).toBe(14000);
    expect(r.clauses).not.toContain("4.2");
  });

  it("cataract sub-limit applies before co-pay (Senior: 30,000 then 20% = 24,000)", () => {
    const r = adjudicate(base({
      plan: "SENIOR", ageAtAdmission: 68, diagnosis: "Cataract", admissionDate: "2026-11-15", dischargeDate: "2026-11-16",
      lines: [{ description: "Surgeon fees", amount: 40000 }, { description: "Implants (IOL)", amount: 44500 }],
    }));
    expect(r.payable).toBe(24000);
    expect(r.outcome).toBe("partial");
  });

  it("Smart co-pay 10% only at 61+", () => {
    expect(adjudicate(base({ ageAtAdmission: 60 })).payable).toBe(50000);
    expect(adjudicate(base({ ageAtAdmission: 61 })).payable).toBe(45000);
  });

  it("initial 30-day waiting period rejects illness but not accidents", () => {
    const illness = adjudicate(base({ firstPolicyStartDate: "2026-11-10" }));
    expect(illness.outcome).toBe("reject");
    expect(illness.clauses).toContain("3.1");
    const accident = adjudicate(base({ firstPolicyStartDate: "2026-11-10", diagnosis: "Fracture of radius" }));
    expect(accident.outcome).not.toBe("reject");
  });

  it("specific waiting period: cataract inside 24 months rejects, on the day it matures pays", () => {
    const early = adjudicate(base({ diagnosis: "Cataract", firstPolicyStartDate: "2025-01-10" }));
    expect(early.outcome).toBe("reject");
    expect(early.clauses).toContain("3.2");
    const ok = adjudicate(base({ diagnosis: "Cataract", firstPolicyStartDate: "2024-11-21" })); // admission 2026-11-21
    expect(ok.outcome).not.toBe("reject");
  });

  it("caps payable at the sum insured", () => {
    const r = adjudicate(base({ sumInsured: 40000 }));
    expect(r.payable).toBe(40000);
    expect(r.clauses).toContain("1.3");
  });
});

describe("2027 change request M7: version by admission date", () => {
  const dc = (o: Partial<AdjudicationInput> = {}) => base({
    admissionDate: "2027-01-10", dischargeDate: "2027-01-10",
    lines: [{ description: "Room rent", amount: 12000 }, { description: "Surgeon fees", amount: 20000 }, { description: "Pharmacy", amount: 8000 }],
    rooms: [{ type: "normal", ratePerDay: 12000, days: 1 }], // Smart 5L -> limit 5,000: would be capped inpatient
    ...o,
  });

  it("cut-off: 31 Dec 2026 keeps old rules, 1 Jan 2027 gets new rules", () => {
    const before = adjudicate(dc({ admissionDate: "2026-12-31", dischargeDate: "2026-12-31" }));
    const after = adjudicate(dc({ admissionDate: "2027-01-01", dischargeDate: "2027-01-01" }));
    expect(before.rulesVersion).toBe("2026.1");
    expect(after.rulesVersion).toBe("2027.1");
    expect(before.claimType).toBe("inpatient");     // old rules: room cap still applied
    expect(before.clauses).toContain("4.2");
    expect(after.claimType).toBe("daycare");
    expect(after.clauses).not.toContain("4.2");
  });

  it("day-care: same admission/discharge date -> no room cap, full payable", () => {
    const r = adjudicate(dc());
    expect(r.claimType).toBe("daycare");
    expect(r.payable).toBe(40000);
    expect(r.claimTypeReason).toMatch(/same date/);
    expect(r.reasons.join(" ")).toMatch(/room-rent cap and proportionate deduction not applied/i);
  });

  it('day-care: discharge summary saying "day care" / "day-care" on a multi-date stay', () => {
    for (const t of ["Admitted for day care procedure", "Day-care cataract surgery"]) {
      const r = adjudicate(dc({ admissionDate: "2027-02-01", dischargeDate: "2027-02-02", dischargeText: t }));
      expect(r.claimType).toBe("daycare");
    }
  });

  it("day-care still applies non-payables (5.1), co-pay (6.1) and cataract limit (4.3)", () => {
    const r = adjudicate(dc({
      plan: "SENIOR", ageAtAdmission: 70, diagnosis: "Cataract", firstPolicyStartDate: "2024-01-01",
      lines: [{ description: "Surgeon fees", amount: 50000 }, { description: "Gloves", amount: 500 }],
      rooms: [], network: true,
    }));
    expect(r.claimType).toBe("daycare");
    // 50,000 -> cataract limit 30,000 -> senior 20% = 24,000
    expect(r.payable).toBe(24000);
    expect(r.clauses).toEqual(expect.arrayContaining(["5.1", "4.3", "6.1"]));
  });

  it("day-care still honours waiting periods", () => {
    const r = adjudicate(dc({ diagnosis: "Cataract", firstPolicyStartDate: "2026-06-01" }));
    expect(r.outcome).toBe("reject");
  });

  it("non-network: 15% co-pay on a plan with no age co-pay", () => {
    const r = adjudicate(base({ plan: "FAMILY", admissionDate: "2027-03-01", dischargeDate: "2027-03-04", network: false }));
    expect(r.copay).toMatchObject({ agePct: 0, networkPct: 15, totalPct: 15 });
    expect(r.payable).toBe(42500);
  });

  it("non-network on top of Smart 61+ age co-pay: 10% + 15% = 25%", () => {
    const r = adjudicate(base({ ageAtAdmission: 65, admissionDate: "2027-03-01", dischargeDate: "2027-03-04", network: false }));
    expect(r.copay.totalPct).toBe(25);
    expect(r.payable).toBe(37500);
  });

  it("spec example: Senior + non-network, ₹50,000 after deductions -> 20+15=35 capped at 30 -> ₹35,000", () => {
    const r = adjudicate(base({
      plan: "SENIOR", ageAtAdmission: 70, admissionDate: "2027-03-01", dischargeDate: "2027-03-04", network: false,
    }));
    expect(r.copay).toMatchObject({ agePct: 20, networkPct: 15, totalPct: 30, cappedAt: 30 });
    expect(r.payable).toBe(35000);
    expect(r.reasons.join(" ")).toMatch(/capped at 30%/);
  });

  it("non-network co-pay does not apply to claims admitted before 1 Jan 2027", () => {
    const r = adjudicate(base({ plan: "FAMILY", admissionDate: "2026-12-31", dischargeDate: "2027-01-02", network: false }));
    expect(r.copay.networkPct).toBe(0);
    expect(r.payable).toBe(50000);
  });

  it("network co-pay is applied after cataract sub-limit and 5.1 (order of operations)", () => {
    const r = adjudicate(base({
      plan: "FAMILY", diagnosis: "Cataract", admissionDate: "2027-02-03", dischargeDate: "2027-02-03", network: false,
      lines: [{ description: "Surgeon fees", amount: 60000 }, { description: "Gloves", amount: 1000 }],
    }));
    // 59,000 -> cataract 35,000 -> 15% = 29,750
    expect(r.payable).toBe(29750);
  });

  it("day-care AND non-network together", () => {
    const r = adjudicate(dc({ plan: "SENIOR", ageAtAdmission: 66, network: false, diagnosis: "Dialysis" }));
    // 40,000 full (no room cap) -> 20 + 15 = 35 -> capped 30 -> 28,000
    expect(r.claimType).toBe("daycare");
    expect(r.payable).toBe(28000);
  });

  it("unknown network status from 2027 raises a blocker instead of guessing", () => {
    const r = adjudicate(base({ admissionDate: "2027-03-01", dischargeDate: "2027-03-04", network: null }));
    expect(r.blockers.join(" ")).toMatch(/network status unknown/i);
    expect(adjudicate(base({ network: null })).blockers).toEqual([]); // 2026: irrelevant
  });
});

describe("helpers", () => {
  it("age at admission from DOB", () => {
    expect(ageAt("1974-03-09", "2026-11-21")).toBe(52);
    expect(ageAt("1965-12-31", "2026-12-30")).toBe(60);
    expect(ageAt("1965-12-31", "2026-12-31")).toBe(61);
  });
  it("claim type detection", () => {
    expect(detectClaimType("2027-01-05", "2027-01-05").type).toBe("daycare");
    expect(detectClaimType("2027-01-05", "2027-01-06", "DAY CARE procedure").type).toBe("daycare");
    expect(detectClaimType("2027-01-05", "2027-01-06", "Daycare").type).toBe("daycare");
    expect(detectClaimType("2027-01-05", "2027-01-07").type).toBe("inpatient");
  });
});

import { categorizeByKeyword } from "../src/lib/rules/categorize";
describe("hindi line items", () => {
  it("categorises common Devanagari bill lines", () => {
    expect(categorizeByKeyword("कमरा किराया")).toBe("room_rent");
    expect(categorizeByKeyword("सर्जरी शुल्क")).toBe("surgeon");
    expect(categorizeByKeyword("दवाइयाँ")).toBe("pharmacy");
  });
});
