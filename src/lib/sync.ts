import { getClaim, saveClaim } from "./pipeline";
import { getClaimStatus, submitClaimDecision, toCoreDecision } from "./core/soap";
import { audit } from "./audit";

/**
 * Push the FINAL decision to the legacy core and reconcile.
 * Idempotency: RequestId = hash(claim, decision, amount, revision). Re-pushing the same payload after a
 * timeout reuses the revision, so the core returns its first result instead of making a duplicate.
 * A genuinely changed decision (officer override) bumps the revision and creates a new submission.
 */
export async function pushDecision(claimId: string, actor = "system") {
  const c = await getClaim(claimId);
  if (!c || c.status !== "ready") throw new Error("claim is not ready");
  const decision = c.review.finalDecision ?? c.decision!;
  const payable = c.review.finalPayable ?? c.payable ?? 0;
  const remarks = `${c.review.state === "overridden" ? "OFFICER OVERRIDE: " + (c.review.reason ?? "") + " | " : ""}${c.adjudication ? `[${c.adjudication.claimType}] ` : ""}${c.review.reason && c.review.state !== "overridden" ? c.review.reason : c.reason ?? ""}`;
  const sig = `${decision}|${payable}`;
  const last = (c.coreSync as { sig?: string }).sig;
  let revision = c.coreSync.revision || 1;
  if (c.coreSync.state === "synced" && last === sig) return c.coreSync;
  if (last !== sig) revision = (c.coreSync.revision || 0) + 1;
  c.coreSync = { ...c.coreSync, state: "pending", revision, sig } as typeof c.coreSync;
  await saveClaim(c);
  try {
    const r = await submitClaimDecision({ claimId, decision: toCoreDecision(decision), payableAmount: payable, remarks, revision });
    const st = await getClaimStatus(claimId);
    const ok = st.referenceNumber === r.referenceNumber && st.payableAmount === payable;
    c.coreSync = {
      state: ok ? "synced" : "mismatch", revision, requestId: r.requestId, referenceNumber: r.referenceNumber,
      coreStatus: st.status, corePayable: st.payableAmount, attempts: r.attempts, at: new Date().toISOString(), sig,
    } as typeof c.coreSync;
    await audit({ claimId, actor, kind: actor === "system" ? "system" : "human", action: "core_push", detail: `${decision} ₹${payable} → ref ${r.referenceNumber}, core status ${st.status}, ${ok ? "reconciled" : "MISMATCH"}` });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    c.coreSync = { ...c.coreSync, state: "failed", lastError: msg, at: new Date().toISOString() };
    await audit({ claimId, actor, kind: "system", action: "core_push_failed", detail: msg });
  }
  const fresh = await getClaim(claimId); // keep concurrent edits
  if (fresh) { fresh.coreSync = c.coreSync; await saveClaim(fresh); }
  return c.coreSync;
}

/** Re-read status from the core for a claim and flag drift. */
export async function reconcile(claimId: string) {
  const c = await getClaim(claimId);
  if (!c || c.coreSync.state === "not_pushed") return c?.coreSync ?? null;
  const st = await getClaimStatus(claimId);
  const want = c.review.finalPayable ?? c.payable ?? 0;
  c.coreSync = { ...c.coreSync, coreStatus: st.status, corePayable: st.payableAmount, referenceNumber: st.referenceNumber || c.coreSync.referenceNumber,
    state: st.payableAmount === want ? "synced" : "mismatch", at: new Date().toISOString() };
  await saveClaim(c);
  return c.coreSync;
}
