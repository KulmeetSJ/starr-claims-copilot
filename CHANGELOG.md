# Changelog

## 2027.1 rules: shipped 2026-12-25

**Change request M7 from Starr Health.** Applies to claims with an **admission date on or after 1 Jan 2027**. Claims admitted before that keep the 2026.1 rules, unchanged.

### Added
- **Day-care claim type.** A claim is day-care when the discharge summary says "day care" / "day-care", or admission and discharge fall on the same date. Room-rent capping and the proportionate deduction are not applied (no room stay). Non-payables (5.1), waiting periods (3.1, 3.2), the cataract sub-limit (4.3) and co-pay (6.1) still apply.
- **Non-network co-pay.** A claim from a hospital outside the network carries a 15% co-pay, applied after all other deductions and on top of the age co-pay (Smart 10% at 61+, Senior 20%), with total co-pay capped at 30%. Example: Senior, non-network, ₹50,000 payable after deductions: 20% + 15% = 35%, capped to 30%, ₹35,000 paid.
- `claim_type: "inpatient" | "daycare"` in the test-hook result. Nothing else in the hook changed.
- Claim type in the officer workbench (queue, header, decision reason) and the network flag with an officer override that is remembered per hospital. Network status is taken from the hospital record; if unknown on a 2027 claim, the claim goes to `query` and the officer sets it.
- Dated amendment clauses **A1** (day-care) and **A2** (non-network co-pay), cited like policy clauses, labelled "2027 amendment".

### Changed
- The rules engine selects a rules version from the **admission date** (`src/lib/rules/versions.ts`). It does not use the processing date, so a claim already in the queue on 31 Dec is decided on the rules it was admitted under, whenever it is processed.
- For claims admitted before 1 Jan 2027 the hook reports `claim_type: "inpatient"` and applies no network co-pay, even if the document says "day care" (the day-care type did not exist under their rules).

### Why
Starr Health approved both changes for the 2027 policy year. Both are implemented in the deterministic rules engine and unit-tested, not in a prompt, so every claim is decided the same way and every rupee traces to a clause.

### Tests and evals
- `tests/engine.test.ts`: cut-off (31 Dec 2026 vs 1 Jan 2027), day-care detection, 5.1 / 6.1 / 4.3 / waiting periods on day-care claims, the ₹35,000 spec example, ordering of deductions.
- `tests/m7_cases.test.ts` + `evals/run_m7.ts`: 12 new cases of our own (day-care, non-network, both together, cut-off). Before the change: 2/12 correct. After: 12/12.

## 2026.1 rules: initial release (2026-12-25)
Deterministic engine for clauses 3.1, 3.2, 4.1, 4.2, 4.3, 5.1, 6.1 and the sum-insured cap; ingestion, fraud signals, officer workbench, SOAP adapter, audit log.
