import { getStore } from "@/lib/store";
import { readAudit } from "@/lib/audit";
import { telemetry } from "@/lib/core/soap";
import type { ClaimRecord } from "@/lib/types";
export const dynamic = "force-dynamic";

const pct = (a: number[], p: number) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };

export async function GET() {
  const store = getStore();
  const ids = await store.smembers("claims");
  const cs = (await Promise.all(ids.map((i) => store.get<ClaimRecord>(`claim:${i}`)))).filter((c): c is ClaimRecord => !!c);
  const ready = cs.filter((c) => c.status === "ready");
  const tat = ready.map((c) => Date.parse(c.finishedAt!) - Date.parse(c.createdAt)).filter((x) => x > 0);
  const reviewed = ready.filter((c) => c.review.state !== "pending");
  const stepMs: Record<string, number[]> = {};
  for (const c of ready) for (const s of c.steps) (stepMs[s.name] ??= []).push(s.ms);
  const dec: Record<string, number> = {};
  for (const c of ready) dec[c.review.finalDecision ?? c.decision ?? "?"] = (dec[c.review.finalDecision ?? c.decision ?? "?"] ?? 0) + 1;
  const a = await readAudit();
  return Response.json({
    claims: { total: cs.length, queued: cs.filter((c) => c.status === "queued").length, processing: cs.filter((c) => c.status === "processing").length, ready: ready.length, failed: cs.filter((c) => c.status === "failed").length },
    machineTurnaroundMs: { p50: pct(tat, 50), p90: pct(tat, 90), mean: tat.length ? Math.round(tat.reduce((s, x) => s + x, 0) / tat.length) : null },
    officerTurnaroundMs: (() => { const t = reviewed.map((c) => Date.parse(c.review.at!) - Date.parse(c.finishedAt!)).filter((x) => x > 0); return { p50: pct(t, 50), n: t.length }; })(),
    stepLatencyMs: Object.fromEntries(Object.entries(stepMs).map(([k, v]) => [k, { p50: pct(v, 50), p90: pct(v, 90) }])),
    costInr: { total: +cs.reduce((s, c) => s + c.costInr, 0).toFixed(2), perClaim: ready.length ? +(ready.reduce((s, c) => s + c.costInr, 0) / ready.length).toFixed(3) : null },
    decisions: dec,
    overrides: { count: reviewed.filter((c) => c.review.state === "overridden").length, of: reviewed.length },
    flagged: ready.filter((c) => c.signals.length).length,
    core: telemetry, auditEntries: a.length,
  });
}
