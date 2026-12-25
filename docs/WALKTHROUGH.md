# Walkthrough notes

## Which decisions did you keep out of the LLM, and why?
Everything that moves money or blocks a claim is plain code in `src/lib/rules` and `src/lib/fraud`:
payable amount, approve/partial/reject/query, waiting-period eligibility, non-payable items' amounts, room-rent proportion, cataract sub-limit, co-pay and its cap, claim type (inpatient/day-care), network co-pay, rules version, and all four fraud flags.
Reasons: the same input must always give the same rupee figure, every figure must trace to a clause, and a regulator can audit code and tests but not a prompt.
The LLM does three jobs only: (1) transcribe pages into fields, (2) put the occasional unfamiliar bill line into a closed list of categories (shown with an "LLM" tag; keyword table goes first), (3) write the plain-language explanation. Its citations are validated against the real clause text and it is run *after* the decision is saved, so it cannot change the outcome or hold it up.

## How can an officer trust a number?
- Every extracted value links to its source page, with a highlight box where the model located it.
- The payable is a waterfall: billed → non-payables (5.1) → room cap (4.1/4.2) → cataract (4.3) → co-pay (6.1, A2) → payable, each step with its clause and rupee change.
- Every bill line shows what was paid, what was cut and why.
- The printed total is cross-checked against the line sum; a mismatch is a flag and the claim goes to `query`.
- The rules version and claim type are printed with the decision; the same input gives the same output.
- Overrides need a written reason; before/after are logged. Every automated and human step is in the audit trail, and the core push shows the idempotency key and the reconciled status.

## How did you handle the change request (M7)?
1. **Versioned rules, selected by admission date** (`rulesVersionFor`): claims admitted before 1 Jan 2027 run `2026.1` (exactly today's behaviour); on/after run `2027.1`. Processing date is never used.
2. **Rolling out without breaking claims in the queue:** a claim already queued on 31 Dec is decided on the rules it was admitted under, whenever it is processed. The cut-off is tested both sides (31 Dec 2026 / 1 Jan 2027), and the gold-set results are unchanged after the change (all gold claims are 2026 admissions): see README for before/after numbers. The hook change is additive only (`claim_type`); every other field is untouched.
3. **In the engine, not a prompt:** day-care detection (discharge summary text or same date) skips room-rent cap/proportionate deduction only; 5.1, waiting periods, cataract limit and co-pay still apply. Non-network is 15% applied last, added to age co-pay, total capped at 30%.
4. **Network flag:** from the hook's `network`; in the workbench from the hospital record, otherwise the officer sets it (remembered per hospital). Unknown on a 2027 claim → `query`, never a guess.
5. **Evidence:** 12 new cases (day-care, non-network, both, cut-off) with hand-computed expectations: 2/12 before, 12/12 after; CHANGELOG entry dated 2026-12-25.
6. **Rollback / next change:** a new version is one entry in `versions.ts`; removing it restores the previous behaviour for every claim.
