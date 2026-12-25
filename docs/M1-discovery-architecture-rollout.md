# M1: Discovery, architecture and rollout plan

## 1. What we learned (discovery)
| Fact | Consequence for the design |
|---|---|
| 40,000 claims/month, 10–40 pages each, 4-day turnaround, regulator wants faster | The win is officer *reading time*, not a bot that replaces officers. Most of the 4 days is queueing and reading. |
| Money decisions follow written rules (room rent, proportionate deduction, waiting periods, co-pay, non-payables) | Rules are code, not prompts: reproducible, testable, citable. The LLM reads documents and explains; it never computes a rupee. |
| Legacy SOAP core, 2–6 s per call, sessions die after 5 min / 25 calls | Adapter owns sessions, retries and idempotency. The pipeline is async and never blocks on the core. |
| Data must stay in India | Region pinning, in-country model endpoints, on-prem option (section 5). |
| Scope changes mid-week (it did: M7) | Rules are versioned by admission date. Adding a version does not touch claims already in the queue. |
| Inputs are phone photos, scans, handwriting, Hindi, duplicates and tampering | Vision extraction with per-field source links; deterministic fraud checks over the extracted fields; anything doubtful goes to `query`, never auto-approve. |

## 2. Architecture
```
 claim files ─► upload / test hook ─► QUEUE (claim record, lease, 3 attempts, self-healing status poll)
                                          │
              ┌───────────────────────────┴───────────────────────────┐
              ▼ per page, 4 in parallel                                │
   split PDF → page images ─► vision model (transcribe + classify)     │  progress saved after every page
              │                                                         │
              ▼                                                         │
   merge facts (discharge > bill > ID) ─► core GetPolicy (plan, DOB, SI, start date)
              │
   ┌──────────┼───────────────────────────────┐
   ▼          ▼                               ▼
 line categoriser          RULES ENGINE (versioned by admission date)      FRAUD SIGNALS (code)
 keywords, LLM only        waiting 3.1/3.2 → non-payables 5.1 →            duplicate bill · impossible dates
 for unknown lines         room 4.1/4.2 → cataract 4.3 → co-pay 6.1+A2     total ≠ lines · name/age mismatch
              └──────────────────┬───────────────────────────────┘
                                 ▼
                decision = approve | partial | reject | query   (any signal or blocker ⇒ query)
                                 │
              LLM explanation with clause citations (validated against the real wording)
                                 ▼
   OFFICER WORKBENCH ── approve / override(reason) ──► AUDIT LOG ──► SOAP adapter ──► core
        queue · source highlights · waterfall · metrics      every step, human or machine     push + reconcile
```
**Why this split.** Decisions kept out of the LLM: the payable amount, approve/partial/reject/query, every fraud flag, waiting-period eligibility, the claim-type and network tests, and the rules version. The LLM transcribes pages, classifies the odd bill line the keyword table cannot place (shown with an "LLM" tag), and writes the plain-language explanation. Its citations are checked against the clause text and unknown ones are removed.

**How an officer can trust a number.** Every figure on screen links to its source page (and a box on it); the waterfall shows each deduction with its clause; every bill line carries a reason; the rules version and claim type are printed; the same input always produces the same output, and overrides need a reason and are logged with before/after.

## 3. Pilot (5 officers, 6 weeks)
- **Weeks 1–2, shadow mode.** Copilot decides in the background on live claims; officers work as usual. We compare, officers never see it. Gate: ≥ 98% payable-within-₹1 and 100% of planted/known fraud in `query`.
- **Weeks 3–4, assist.** The 5 pilot officers get the workbench queue sorted by confidence. They approve or override; the core receives only what an officer approved.
- **Weeks 5–6, assist + auto-queue for clean claims.** Clean low-value claims (no signal, no blocker) get a one-click approve. Fraud, `query`, high-value stay manual.
- **Success metrics:** median officer touch time per claim (target −60%); end-to-end turnaround (target 4 days → under 1 day for pilot claims); payable accuracy vs. officer final (≥ 98% exact); decision agreement (≥ 95%); override rate and its reasons; fraud recall on planted cases and false-alarm rate (< 5% of clean claims flagged); machine time per claim (< 60 s); ₹ AI cost per claim.
- **Stop conditions:** any wrong auto-approval above ₹10,000, or two core mismatches in a week, pauses the pilot.

## 4. Risks
| Risk | Mitigation |
|---|---|
| OCR/vision misreads an amount | Printed total is cross-checked against line sum; a mismatch becomes `query`. Officers see the source crop. Eval tracks field F1. |
| LLM invents a clause | Citations validated against the policy text; amounts never come from the LLM. |
| Handwriting / Hindi | Vision model handles both; illegible pages are flagged and the claim goes to `query`. |
| Rule change mid-week | Versioned engine, unit tests at the cut-off date, evals re-run before shipping (see CHANGELOG). |
| Core outage / slow | Async outbox: decisions queue and retry with backoff; idempotent RequestId means no duplicates; reconcile compares core status and amount afterwards. |
| Fraud false alarms annoy officers | Signals are narrow and explained with evidence; fuzzy name matching tolerates OCR slips. |
| Automation bias | Fraud and `query` claims cannot be approved as-is; overrides are cheap to make and measured. |
| Model/vendor drift | Pinned model ids, reproducible eval suite run before any model change. |

## 5. Data residency approach
1. **Compute and storage in India:** functions pinned to Mumbai (`bom1`); database and document store in an Indian region; documents in *private* object storage, served only through the authenticated app, never on a public URL.
2. **Model calls in India:** production routes vision/LLM calls to in-country endpoints (for example Claude on Amazon Bedrock `ap-south-1`, or Gemini on Vertex `asia-south1`) with zero data retention and no training. The model id is one environment variable.
3. **Minimise what leaves the app:** only page images and the extracted text go to the model; policy numbers and core data never do. The rules, fraud checks and decision run inside our boundary.
4. **On-prem option:** `docker compose up` runs the whole stack on Starr's hardware with a local volume; only the model endpoint is configured, so it can point at a self-hosted vision model.
5. **Audit:** every access and decision is in the audit log. Retention and deletion follow Starr's policy.

> **Demo disclosure:** this hackathon deployment uses the synthetic claims pack and a free-tier model through the Vercel AI Gateway, which is not an India-region endpoint. It demonstrates the design; it is not the residency-compliant production setup described above.
