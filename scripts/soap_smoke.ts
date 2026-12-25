import { getPolicy, submitClaimDecision, getClaimStatus, telemetry } from "../src/lib/core/soap";
(async () => {
  const id = "SMOKE-" + Date.now();
  console.time("policy"); console.log(await getPolicy("STH2400074")); console.timeEnd("policy");
  const a = await submitClaimDecision({ claimId: id, decision: "APPROVE", payableAmount: 51300, remarks: "smoke", revision: 1 });
  const b = await submitClaimDecision({ claimId: id, decision: "APPROVE", payableAmount: 51300, remarks: "smoke", revision: 1 });
  console.log("first ", a); console.log("second", b, "same ref (idempotent):", a.referenceNumber === b.referenceNumber);
  console.log(await getClaimStatus(id));
  const c = await submitClaimDecision({ claimId: id, decision: "PARTIAL", payableAmount: 40000, remarks: "override", revision: 2 });
  console.log("override", c); console.log(await getClaimStatus(id)); console.log(telemetry);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
