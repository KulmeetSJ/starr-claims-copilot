"use client";
import { useEffect, useState } from "react";
import { fmtMs } from "@/components/ui";
export default function Metrics() {
  const [m, setM] = useState<any>(null);
  useEffect(() => { const l = () => fetch("/api/metrics").then((r) => r.json()).then(setM); l(); const t = setInterval(l, 4000); return () => clearInterval(t); }, []);
  if (!m) return <div className="text-slate-500">Loading…</div>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["Claims processed", m.claims.ready], ["Failed", m.claims.failed], ["Machine TAT p50", fmtMs(m.machineTurnaroundMs.p50)], ["Machine TAT p90", fmtMs(m.machineTurnaroundMs.p90)], ["Officer review p50", fmtMs(m.officerTurnaroundMs.p50)], ["Overrides", `${m.overrides.count} / ${m.overrides.of} reviewed`], ["₹ per claim (AI)", m.costInr.perClaim != null ? "₹" + m.costInr.perClaim : "—"], ["Core SOAP calls / retries / re-logins", `${m.core.calls} / ${m.core.retries} / ${m.core.logins}`]].map(([k, v]) => <div key={String(k)} className="rounded-lg bg-white px-4 py-3 ring-1 ring-slate-200"><div className="text-xs text-slate-500">{k}</div><div className="text-xl font-semibold">{v}</div></div>)}
      </div>
      <div className="rounded-lg bg-white p-4 ring-1 ring-slate-200"><h2 className="mb-2 text-sm font-semibold">Latency per step (p50 / p90)</h2><table className="text-sm"><tbody>{Object.entries<any>(m.stepLatencyMs).map(([k, v]) => <tr key={k}><td className="pr-6 text-slate-600">{k}</td><td className="tabular-nums">{fmtMs(v.p50)} / {fmtMs(v.p90)}</td></tr>)}</tbody></table></div>
      <div className="rounded-lg bg-white p-4 ring-1 ring-slate-200"><h2 className="mb-2 text-sm font-semibold">Decisions</h2><div className="flex gap-4 text-sm">{Object.entries<any>(m.decisions).map(([k, v]) => <span key={k}><b>{v}</b> {k}</span>)}</div></div>
      <p className="text-xs text-slate-500">Today’s baseline: 4 days average turnaround per claim. Machine time is what the copilot adds before an officer opens the claim.</p>
    </div>
  );
}
