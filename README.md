# Starr Claims Copilot

AI Open · Round 2 · Forward Deployed Engineer (Scale). A claims copilot for Starr Health: it reads scanned and photographed claim files, applies the policy rules **in code**, flags fraud, lets an officer review with every number linked to its source page, and pushes the decision to the legacy SOAP core.

- **Live:** https://starr-claims-copilot-one.vercel.app (workbench) · hook: `POST /api/eval/claims`
- **Design docs:** [M1 discovery, architecture, rollout](docs/M1-discovery-architecture-rollout.md) · [Walkthrough notes](docs/WALKTHROUGH.md) · [CHANGELOG](CHANGELOG.md)

## What is built (mandatory items)
| | Where |
|---|---|
| M1 plan | `docs/M1-discovery-architecture-rollout.md` |
| M2 ingestion | `src/lib/pipeline.ts`, `src/lib/ingest/*`: multi-file upload, PDF → page images, page classification (bill / discharge / prescription / ID / lab / other), structured extraction, async queue with lease, 3 attempts, self-healing status poll, live progress, model failover |
| M3 adjudication | `src/lib/rules/*` deterministic engine (clauses 3.1, 3.2, 4.1, 4.2, 4.3, 5.1, 6.1, 1.3 + 2027 A1/A2), a payable and a reason on every line; `src/lib/explain.ts` LLM clause explanation with citations validated against the wording |
| M4 fraud | `src/lib/fraud/signals.ts`: `duplicate_bill`, `impossible_dates`, `total_mismatch`, `name_age_mismatch`, each with evidence pages |
| M5 workbench | `/` queue · `/claims/[id]` source viewer with field/line links and highlight boxes, waterfall, override with mandatory reason, network set, audit trail · `/metrics` turnaround and cost |
| M6 core adapter | `src/lib/core/soap.ts` + `src/lib/sync.ts`: session reuse and single-flight login, re-login on `SESSION_EXPIRED`, backoff retries on `SYSTEM_BUSY`/network, deterministic `RequestId`, push + reconcile |
| M7 change request | versioned rules (`src/lib/rules/versions.ts`), see below |
| G1 evals | `evals/` (see Results) · G2 audit trail: `/audit`, `src/lib/audit.ts` |
| Bonus | officer chat grounded on one claim (`/api/claims/[id]/chat`) · Docker Compose (`docker-compose.yml`) |

## Architecture in one paragraph
Files → queue → vision model transcribes pages (one request per claim, model pool with failover) → facts merged (discharge summary > bill > ID) → member data from the core (SOAP) → bill lines categorised (keywords first, LLM only for unknown lines) → **rules engine** picks the rules version from the admission date → **fraud signals** (code) → decision (any signal or blocker ⇒ `query`) → saved as `ready` → LLM explanation written afterwards → officer approves/overrides → audit → SOAP push and reconcile. The LLM never touches an amount or a decision.

## Test hook
`POST /api/eval/claims` with `{"claim_id","policy_number","files":[url...],"network":true}` returns `{"status_url"}`; `GET` the status URL for `{"status","result":{"decision","payable_amount","claim_type","fields":{…},"fraud_flags":[…]}}`. Enabled by env flag `EVAL_HOOK=1`. The only change for M7 is the added `claim_type`.

## Change request M7 (shipped 2026-12-25)
Both changes live in the engine, selected **by admission date** (`>= 2027-01-01` → rules `2027.1`, otherwise `2026.1`), so claims already in the queue keep the rules they were admitted under whenever they are processed.
1. **Day-care claims**: discharge summary says "day care"/"day-care" or admission = discharge date. No room-rent cap / proportionate deduction; 5.1, waiting periods, cataract sub-limit and co-pay still apply. Shown in the workbench (queue badge, header, decision reason).
2. **Non-network co-pay**: 15% after all other deductions, added to age co-pay, total capped at 30% (Senior, non-network, ₹50,000 → ₹35,000). `network` comes from the hook; in the workbench from the hospital record, else the officer sets it (unknown on a 2027 claim ⇒ `query`).

Assumption: before 1 Jan 2027 the hook reports `claim_type: "inpatient"` even for same-day stays, because the day-care type does not exist under those rules.

Tests: `npm test` runs 45 tests including the 31 Dec 2026 / 1 Jan 2027 cut-off and the ₹35,000 example. See `CHANGELOG.md`.

## Results (reproducible: `npm run eval:gold -- --all`, `npm run eval:m7`)

**Claims pack, 20-claim gold set** (60 claims run end to end; run of 2026-12-25, free-tier model pool):
| Metric | Result |
|---|---|
| Field-level F1 (patient, admission, discharge, diagnosis, total billed), macro | **0.99** (patient 1, admission 1, discharge 0.95, diagnosis 1, total 1) |
| Payable amount error | mean ₹0; **20/20 exact** |
| Decision accuracy | **20/20** (re-run on the final code; an earlier run had one miss, CLM011, a false fraud flag from an OCR name slip "Kulkami", fixed with OCR-tolerant name matching) |
| Cost per claim | **₹0.148** at list prices (free-tier credit covers it in practice) |
| Latency per claim | mean 21.1 s end to end; steps (mean ms): fetch 6, extract 14183, merge 4, core_policy 4690, categorise 4, adjudicate 7, explain 2126 |
| Failed claims | 0/60 |

Fraud on the 40 unlabelled claims, from the earlier full run: 9 flagged (2 `duplicate_bill`, 2 `total_mismatch`, 2 `impossible_dates`, 3 `name_age_mismatch`). One of the three name flags, CLM011, was a false alarm that no longer fires after the name-matching fix (the other claims were not re-run); no gold labels exist for these, so precision/recall there is not claimed. Latency varies with the free-tier gateway: some claims took minutes during rate-limit spells.

**Change request M7: before and after.** The 20 gold claims are all 2026 admissions, so their results are identical before and after the change (regression-safe). On our 12 new cases (day-care, non-network, both together, cut-off; expectations computed by hand):
| | Correct |
|---|---|
| Before the change (rules 2026.1 for every claim) | **2/12** |
| After the change (rules chosen by admission date) | **12/12** |
Details per case: `evals/results/m7.json`, cases in `evals/m7_cases.json`.


## Run it
```bash
npm i --legacy-peer-deps
cp .env.example .env.local        # EVAL_HOOK=1, AI_GATEWAY_API_KEY (or `vercel env pull`)
npm run dev                       # http://localhost:3000
npm test                          # unit tests
npm run eval:m7                   # M7 cases, before/after (no model calls)
./scripts/fetch_pack.sh && npm run eval:gold -- --all   # end-to-end eval on the claims pack
docker compose up --build         # on-prem install (data stays in a local volume)
```
Storage: Upstash Redis + private Vercel Blob in production; a local JSON file and disk folder otherwise.

## Known limits (honest list)
- **Model access is the free tier** of the Vercel AI Gateway (`gemini-2.5-flash-lite`, `gemini-2.5-flash`, `nova-lite` pool) with a rate limit of a few requests a minute per model. That is why a claim is one batched request and the pool fails over. For production use paid, India-region endpoints (see M1 §5). The live demo is **not** data-resident in India.
- Highlight boxes come from the model and are approximate; the page link is exact.
- **Hindi / Devanagari pages.** The extraction prompt reads Devanagari (printed or handwritten), returns names, diagnoses and bill lines in English, converts Devanagari digits and Hindi dates, and keeps the original wording in the page notes. Any page the model tags Hindi/mixed is re-read once with the stronger `gemini-2.5-flash` (the cheap model slipped Devanagari digits: ४५ read as 48, wrong year, wrong total). Hindi keywords are also in the line categoriser. **Evidence is thin:** the 60-claim pack has no Hindi pages that I found (17 sampled phone photos were all English, 9 of them handwritten), so I tested on one synthetic printed Devanagari bill I rendered (`scripts/hindi_check.ts`): the strong model read name, dates, diagnosis, lines and total correctly 2/2 times; the cheap model read it correctly once and wrong once. True Hindi *handwriting* is untested.
- No login on the workbench (demo). Production needs SSO and role checks.
