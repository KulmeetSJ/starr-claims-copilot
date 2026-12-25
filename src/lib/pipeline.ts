import { createHash } from "node:crypto";
import { getStore } from "./store";
import { putFile, getFile } from "./files";
import { extractPdfJpegs, sniff } from "./ingest/pdf";
import { HINDI_POOL, classifyLines, extractClaimPages, extractPage } from "./ingest/extract";
import type { PageExtraction } from "./ingest/schema";
import { adjudicate, ageAt } from "./rules/engine";
import { categorizeByKeyword } from "./rules/categorize";
import type { LineCategory } from "./rules/types";
import { billFingerprint, fraudSignals, sameName, type DocFacts } from "./fraud/signals";
import { getPolicy, type CorePolicy } from "./core/soap";
import { lookupNetwork } from "./hospitals";
import { audit } from "./audit";
import { explain } from "./explain";
import type { ClaimRecord, Decision, Facts, PageDoc, PageRef, Step } from "./types";

const MAX_ATTEMPTS = 3;
const LEASE_SECONDS = 280;

export const claimKey = (id: string) => `claim:${id}`;
export const getClaim = (id: string) => getStore().get<ClaimRecord>(claimKey(id));
export async function saveClaim(c: ClaimRecord) {
  c.updatedAt = new Date().toISOString();
  await getStore().set(claimKey(c.claimId), c);
}
export const listClaimIds = () => getStore().smembers("claims");

export function newClaim(p: { claimId: string; policyNumber: string; origin: "hook" | "workbench"; network: boolean | null; inputs: ClaimRecord["inputs"] }): ClaimRecord {
  const now = new Date().toISOString();
  return {
    claimId: p.claimId, policyNumber: p.policyNumber, origin: p.origin, network: p.network,
    networkSource: p.network === null ? "unknown" : p.origin === "hook" ? "hook" : "officer",
    status: "queued", createdAt: now, updatedAt: now, attempts: 0, inputs: p.inputs,
    progress: { step: "queued", done: 0, total: 0 }, pages: [], docs: [], notes: [], signals: [], steps: [], costInr: 0,
    review: { state: "pending" }, audit: [], coreSync: { state: "not_pushed", revision: 0 },
  };
}

export async function enqueue(c: ClaimRecord) {
  await saveClaim(c);
  await getStore().sadd("claims", c.claimId);
  await audit({ claimId: c.claimId, actor: "system", kind: "system", action: "queued", detail: `${c.inputs.length} file(s), origin ${c.origin}` });
}

async function fetchBytes(url: string): Promise<Buffer> {
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30_000), cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const b = Buffer.from(await r.arrayBuffer());
      if (b.length > 25 * 1024 * 1024) throw new Error("file too large");
      return b;
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 500 * 2 ** i)); }
  }
  throw new Error(`could not download ${url}: ${last instanceof Error ? last.message : last}`);
}

const today = () => new Date().toISOString().slice(0, 10);

/** Run (or resume) a claim. Safe to call twice: a lease makes sure only one worker owns it. */
export async function runClaim(claimId: string): Promise<void> {
  const store = getStore();
  const got = await store.setNx(`lease:${claimId}`, Date.now(), LEASE_SECONDS);
  if (!got) return;
  const claim = await getClaim(claimId);
  if (!claim || claim.status === "ready" || claim.status === "failed") { await store.del(`lease:${claimId}`); return; }
  try {
    claim.attempts++;
    claim.status = "processing";
    claim.steps = []; claim.costInr = 0; claim.notes = [];
    await saveClaim(claim);
    await process(claim);
    claim.status = "ready";
    claim.finishedAt = new Date().toISOString();
    claim.error = undefined;
    await saveClaim(claim);
    // the LLM explanation is written AFTER the claim is ready: it never delays or changes the decision
    await addNarrative(claim);
    await audit({ claimId, actor: "system", kind: "system", action: "decided", detail: `${claim.decision} ₹${claim.payable} (rules ${claim.adjudication?.rulesVersion}, ${claim.adjudication?.claimType})`, data: { signals: claim.signals.map((s) => s.flag) } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    claim.error = msg;
    claim.status = claim.attempts >= MAX_ATTEMPTS ? "failed" : "queued";
    await saveClaim(claim);
    await audit({ claimId, actor: "system", kind: "system", action: claim.status === "failed" ? "failed" : "retry", detail: `attempt ${claim.attempts}: ${msg}` });
  } finally {
    await store.del(`lease:${claimId}`);
  }
}

async function addNarrative(c: ClaimRecord) {
  if (!c.adjudication || !c.policy) return;
  const t0 = Date.now();
  try {
    const r = await explain(c);
    const fresh = (await getClaim(c.claimId)) ?? c;
    fresh.narrative = r.narrative; fresh.costInr += r.costInr;
    fresh.steps.push({ name: "explain", ms: Date.now() - t0, costInr: r.costInr });
    await saveClaim(fresh);
    c.narrative = fresh.narrative; c.costInr = fresh.costInr; c.steps = fresh.steps;
  } catch { /* explanation is optional: rules reasons are always shown */ }
}

/** Is a queued/processing claim orphaned (worker died)? Used by the status endpoint to self-heal. */
export async function isStale(c: ClaimRecord): Promise<boolean> {
  if (c.status === "ready" || c.status === "failed") return false;
  const lease = await getStore().get(`lease:${c.claimId}`);
  const age = Date.now() - Date.parse(c.updatedAt);
  return !lease && age > (c.status === "queued" && c.attempts === 0 ? 3000 : 5000);
}

async function step<T>(c: ClaimRecord, name: string, fn: () => Promise<T>, label?: string): Promise<T> {
  const t0 = Date.now();
  c.progress = { ...c.progress, step: label ?? name };
  await saveClaim(c);
  const r = await fn();
  c.steps.push({ name, ms: Date.now() - t0 });
  return r;
}

async function process(c: ClaimRecord) {
  // ---- 1. fetch + split into pages -----------------------------------------------------------
  const pages: PageRef[] = [];
  const seenHash = new Set<string>();
  const blobs: { ref: PageRef; data: Buffer; mediaType: string }[] = [];
  await step(c, "fetch", async () => {
    for (let i = 0; i < c.inputs.length; i++) {
      const inp = c.inputs[i];
      let buf: Buffer;
      if (inp.key) { const f = await getFile(inp.key); if (!f) throw new Error(`missing upload ${inp.name}`); buf = f.data; }
      else buf = await fetchBytes(inp.url!);
      const hash = createHash("sha256").update(buf).digest("hex");
      if (seenHash.has(hash)) { c.notes.push(`${inp.name}: byte-identical copy of an earlier file, ignored`); continue; }
      seenHash.add(hash);
      const kind = sniff(buf);
      if (kind === "unknown") { c.notes.push(`${inp.name}: unsupported file type, skipped`); continue; }
      if (!inp.key) await putFile(`claims/${c.claimId}/orig/${i}-${inp.name}`, buf, kind === "pdf" ? "application/pdf" : `image/${kind}`);
      const imgs = kind === "pdf" ? extractPdfJpegs(buf) : [buf];
      const mediaType = kind === "pdf" ? "image/jpeg" : `image/${kind === "jpeg" ? "jpeg" : kind}`;
      const units = imgs.length ? imgs : [buf];
      const ctype = imgs.length ? mediaType : "application/pdf";
      for (const u of units) {
        const n = pages.length + 1;
        const key = `claims/${c.claimId}/page-${n}.${ctype === "application/pdf" ? "pdf" : ctype.split("/")[1].replace("jpeg", "jpg")}`;
        await putFile(key, u, ctype);
        const ref: PageRef = { n, fileIdx: i, fileName: inp.name, key, contentType: ctype, sha256: createHash("sha256").update(u).digest("hex") };
        pages.push(ref); blobs.push({ ref, data: u, mediaType: ctype });
      }
    }
    if (!pages.length) throw new Error("no readable pages in the submitted files");
    c.pages = pages;
    c.progress = { step: "extract", done: 0, total: pages.length };
  }, "fetch");

  // ---- 2. extraction: one model request for all pages of the claim ----------------------------------
  const docs: PageDoc[] = [];
  const t0 = Date.now();
  let cost = 0;
  const batch = await extractClaimPages(blobs.map((b) => ({ n: b.ref.n, data: b.data, mediaType: b.mediaType })));
  cost += batch.usage.costInr;
  for (const f of batch.failovers) c.notes.push(`model failover: ${f}`);
  for (const b of blobs) {
    let data = batch.byPage.get(b.ref.n);
    if (!data) { // the batch answer skipped this page: read it on its own
      const one = await extractPage(b.data, b.mediaType);
      data = one.data; cost += one.usage.costInr;
      c.notes.push(`page ${b.ref.n} re-read individually`);
    }
    docs.push({ page: b.ref.n, fileName: b.ref.fileName, data });
    c.progress = { step: "extract", done: docs.length, total: blobs.length };
  }
  // Hindi / mixed pages: re-read once with the stronger model (the cheap model slips Devanagari digits and names).
  for (const d of docs.filter((x) => /hindi|mixed|devanagari/i.test(x.data.language))) {
    const src = blobs.find((b) => b.ref.n === d.page)!;
    try {
      const one = await extractPage(src.data, src.mediaType, HINDI_POOL());
      cost += one.usage.costInr;
      d.data = one.data;
      c.notes.push(`page ${d.page}: Hindi text, re-read with ${one.model}`);
    } catch { c.notes.push(`page ${d.page}: Hindi re-read failed, kept first read`); }
  }
  // Multi-page batch reads can slip a digit. If a bill's lines do not add up to its printed total, re-read
  // that single page on its own and keep the read that agrees with the printed total (or the focused re-read).
  for (const d of docs.filter((x) => x.data.page_type === "bill" && x.data.stated_total != null && x.data.line_items.length)) {
    const sum = (x: PageExtraction) => x.line_items.reduce((s, l) => s + l.amount, 0);
    if (Math.abs(sum(d.data) - d.data.stated_total!) <= 1) continue;
    const src = blobs.find((b) => b.ref.n === d.page)!;
    try {
      const one = await extractPage(src.data, src.mediaType);
      cost += one.usage.costInr;
      if (one.data.page_type === "bill" && one.data.line_items.length) {
        const agrees = Math.abs(sum(one.data) - (one.data.stated_total ?? d.data.stated_total!)) <= 1;
        const changed = sum(one.data) !== sum(d.data);
        d.data = { ...one.data, stated_total: d.data.stated_total ?? one.data.stated_total };
        c.notes.push(`page ${d.page}: bill lines did not match the printed total; re-read on its own${changed ? " (a line changed)" : ""}${agrees ? ", now consistent" : ", still inconsistent: flagged"}`);
      }
    } catch { c.notes.push(`page ${d.page}: re-read failed, kept first read`); }
  }
  docs.sort((a, b) => a.page - b.page);
  c.docs = docs;
  await saveClaim(c);
  c.steps.push({ name: "extract", ms: Date.now() - t0, costInr: cost, note: `${docs.length} pages, model ${batch.model}` });
  c.costInr += cost;

  // ---- 3. merge facts ------------------------------------------------------------------------
  const facts = await step(c, "merge", async () => mergeFacts(docs, c.notes));

  // ---- 4. core policy ----------------------------------------------------------------------------
  const policy = await step(c, "core_policy", () => cachedPolicy(c.policyNumber), "core policy lookup");
  c.policy = policy;
  if (facts.patient_name.value && facts.patient_name.value !== policy.memberName && sameName(policy.memberName, facts.patient_name.value)) {
    c.notes.push(`patient name "${facts.patient_name.value}" read from the page matches policy member "${policy.memberName}" within OCR tolerance: policy spelling used`);
    facts.patient_name.value = policy.memberName;
  }

  // ---- 5. categorise lines (keywords, then LLM for the rest) -------------------------------------------
  await step(c, "categorise", async () => {
    const unknown: { index: number; description: string }[] = [];
    facts.lines.forEach((l, i) => {
      const k = categorizeByKeyword(l.description);
      if (k) { l.category = k; l.categorySource = "keyword"; } else unknown.push({ index: i, description: l.description });
    });
    if (unknown.length) {
      try {
        const { map, usage } = await classifyLines(unknown);
        c.costInr += usage.costInr;
        for (const u of unknown) {
          const m = map.get(u.index);
          facts.lines[u.index].category = m?.category ?? "other";
          facts.lines[u.index].categorySource = "llm";
        }
      } catch { unknown.forEach((u) => { facts.lines[u.index].category = "other"; }); c.notes.push("LLM line classification unavailable: unplaced lines treated as 'other' (payable)"); }
    }
  }, "classify bill lines");
  c.facts = facts;

  // ---- 6. network flag -----------------------------------------------------------------------------
  if (c.network === null) {
    const n = await lookupNetwork(facts.hospital_name.value);
    if (n !== null) { c.network = n; c.networkSource = "hospital"; }
  }

  // ---- 7. rules + fraud + decision -----------------------------------------------------------------------
  await step(c, "adjudicate", async () => decide(c, policy, facts), "rules engine");

  await getStore().sadd("claims", c.claimId);
}

async function cachedPolicy(policyNumber: string): Promise<CorePolicy> {
  const store = getStore();
  const hit = await store.get<{ at: number; p: CorePolicy }>(`policy:${policyNumber}`);
  if (hit && Date.now() - hit.at < 3600_000) return hit.p;
  const p = await getPolicy(policyNumber);
  await store.set(`policy:${policyNumber}`, { at: Date.now(), p });
  return p;
}

function firstNonNull<T>(docs: PageDoc[], types: string[], pick: (d: PageExtraction) => T | null, field: string) {
  for (const t of types)
    for (const d of docs) if (d.data.page_type === t) {
      const v = pick(d.data);
      if (v !== null && v !== undefined && v !== "") {
        const b = d.data.boxes.find((x) => x.field === field)?.box ?? null;
        return { value: v as T, page: d.page, field, box: b };
      }
    }
  return { value: null as T | null, page: null, field };
}

/** "Dengue fever (A90)" -> "Dengue fever": the ICD code is not part of the diagnosis name */
function cleanDx<T extends { value: string | null }>(f: T): T {
  if (f.value) f.value = f.value.replace(/\s*[\(\[]\s*[A-Z]\d{1,2}(\.\d+)?[A-Z]?\s*[\)\]]/g, "").replace(/\s+/g, " ").trim();
  return f;
}

export function mergeFacts(docs: PageDoc[], notes: string[]): Facts {
  const order = ["discharge", "bill", "id", "prescription", "lab", "other"];
  const bills = docs.filter((d) => d.data.page_type === "bill");
  // identical bill (same number + total) on two pages = duplicated page, count once
  const seenBills = new Set<string>();
  const uniqBills = bills.filter((b) => {
    const k = `${b.data.document_number}|${b.data.stated_total}`;
    if (b.data.document_number && seenBills.has(k)) { notes.push(`page ${b.page}: duplicate copy of bill ${b.data.document_number}, counted once`); return false; }
    seenBills.add(k); return true;
  });
  const lines: Facts["lines"] = [];
  const rooms: Facts["rooms"] = [];
  let stated: number | null = null;
  for (const b of uniqBills) {
    b.data.line_items.forEach((l, i) => lines.push({ id: `p${b.page}-l${i + 1}`, description: l.description, amount: l.amount, page: b.page, box: l.box }));
    if (b.data.room?.rate_per_day && b.data.room.days) rooms.push({ type: b.data.room.type, ratePerDay: b.data.room.rate_per_day, days: b.data.room.days, page: b.page });
    if (b.data.stated_total != null) stated = (stated ?? 0) + b.data.stated_total;
  }
  const linesSum = lines.reduce((s, l) => s + l.amount, 0);
  const dis = docs.find((d) => d.data.page_type === "discharge");
  const eyes = (() => {
    const e = docs.map((d) => d.data.eyes_operated).find(Boolean);
    return e === "both" ? 2 : 1;
  })();
  const dischargeText = docs.filter((d) => d.data.page_type === "discharge").map((d) => [d.data.discharge_text, d.data.procedure, d.data.diagnosis].filter(Boolean).join(" ")).join(" ") || null;
  // the amount the claim is paid on is what the lines add up to; a printed total that disagrees is a fraud signal (total_mismatch), not the base
  const total = linesSum || stated || null;
  return {
    patient_name: firstNonNull(docs, order, (d) => d.patient_name, "patient_name"),
    admission_date: firstNonNull(docs, ["discharge", "bill"], (d) => d.admission_date, "admission_date"),
    discharge_date: firstNonNull(docs, ["discharge", "bill"], (d) => d.discharge_date, "discharge_date"),
    diagnosis: cleanDx(firstNonNull(docs, ["discharge", "prescription", "bill"], (d) => d.diagnosis, "diagnosis")),
    hospital_name: firstNonNull(docs, ["bill", "discharge"], (d) => d.hospital_name, "hospital_name"),
    bill_number: firstNonNull(docs, ["bill"], (d) => d.document_number, "document_number"),
    total_billed: { value: total, page: uniqBills[0]?.page ?? null, field: "stated_total", box: uniqBills[0]?.data.boxes.find((x) => x.field === "stated_total")?.box ?? null },
    lines, rooms, stated_total: stated, lines_sum: linesSum,
    procedure: dis?.data.procedure ?? docs.map((d) => d.data.procedure).find(Boolean) ?? null,
    eyes, dischargeText,
  };
}

/** Everything that turns facts into a decision. Deterministic; re-runnable when an officer changes an input. */
export async function decide(c: ClaimRecord, policy: CorePolicy, facts: Facts) {
  const t0 = Date.now();
  const adm = facts.admission_date.value, dis = facts.discharge_date.value;
  const store = getStore();

  // duplicate bill across claims: register fingerprints, look for other claims
  const dupOf: { claimId: string; billNumber: string }[] = [];
  const docFacts: DocFacts[] = c.docs.map((d) => ({
    page: d.page, type: d.data.page_type, patient_name: d.data.patient_name, age: d.data.age, dob: d.data.dob,
    admission_date: d.data.admission_date, discharge_date: d.data.discharge_date, document_date: d.data.document_date,
    document_number: d.data.document_number, hospital_name: d.data.hospital_name,
    line_items: d.data.line_items, stated_total: d.data.stated_total,
  }));
  const seen = new Set<string>();
  for (const b of docFacts.filter((d) => d.type === "bill" && d.document_number)) {
    const fp = billFingerprint(b);
    if (seen.has(fp)) continue; seen.add(fp);
    // duplicates are looked up inside the same traffic class: test-hook claims vs officer-workbench claims
    const bkey = `bill:${c.origin}:${fp}`;
    const prior = await store.get<{ claimId: string; billNumber: string }>(bkey);
    if (prior && prior.claimId !== c.claimId) dupOf.push(prior);
    else if (!prior) await store.set(bkey, { claimId: c.claimId, billNumber: b.document_number! });
  }

  c.signals = fraudSignals({
    docs: docFacts, core: policy, admissionDate: adm, dischargeDate: dis, today: today(), duplicateOf: dupOf,
  });

  const age = adm ? ageAt(policy.dateOfBirth, adm) : policy.age;
  c.ageAtAdmission = age;
  const badDates = !adm || !dis || !/^\d{4}-\d{2}-\d{2}$/.test(adm) || !/^\d{4}-\d{2}-\d{2}$/.test(dis);
  const lines = facts.lines.map((l) => ({ id: l.id, description: l.description, amount: l.amount, category: l.category as LineCategory | undefined }));

  if (badDates || !lines.length) {
    c.adjudication = undefined;
    c.decision = "query"; c.payable = 0;
    c.reason = badDates ? "Admission or discharge date could not be read: sent to an officer (clause 7.2)" : "No bill line items could be read: sent to an officer (clause 7.2)";
    c.steps.push({ name: "adjudicate", ms: Date.now() - t0 });
    return;
  }
  const adj = adjudicate({
    plan: policy.plan, sumInsured: policy.sumInsured, ageAtAdmission: age, firstPolicyStartDate: policy.firstPolicyStartDate,
    admissionDate: adm!, dischargeDate: dis!, diagnosis: facts.diagnosis.value ?? "", procedure: facts.procedure ?? undefined,
    dischargeText: facts.dischargeText ?? undefined, lines, rooms: facts.rooms.map(({ type, ratePerDay, days }) => ({ type, ratePerDay, days })),
    network: c.network, eyes: facts.eyes,
  });
  c.adjudication = adj;
  c.payable = adj.payable;
  let decision: Decision = adj.outcome;
  const why: string[] = [...adj.reasons];
  if (c.signals.length) { decision = "query"; why.unshift(...c.signals.map((s) => s.detail)); }
  if (adj.blockers.length) { decision = "query"; why.unshift(...adj.blockers); }
  c.decision = decision;
  const typeLine = `Claim type: ${adj.claimType}`;
  c.reason = [typeLine, ...why].join("; ");
  const prev = c.steps.find((s) => s.name === "adjudicate");
  if (prev) prev.ms = Date.now() - t0;
}

export async function startWorker(claimId: string) {
  await runClaim(claimId);
}
export type { Step };
