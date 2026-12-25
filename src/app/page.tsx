"use client";
import { useEffect, useState } from "react";
import { DecisionBadge, Flags, StatusPill, TypeBadge, fmtMs, inr } from "@/components/ui";

interface Row { claimId: string; policyNumber: string; status: string; progress: { step: string; done: number; total: number }; decision: string | null; payable: number | null; billed: number | null; patient: string | null; claimType: string | null; network: boolean | null; flags: string[]; review: string; core: string; createdAt: string; ms: number | null; origin: string }

export default function Queue() {
  const [rows, setRows] = useState<Row[]>([]);
  const [m, setM] = useState<any>(null);
  const [filter, setFilter] = useState<string>("all");
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const [a, b] = await Promise.all([fetch("/api/claims").then((r) => r.json()), fetch("/api/metrics").then((r) => r.json())]);
        if (live) { setRows(a); setM(b); }
      } catch { /* keep last */ }
    };
    load(); const t = setInterval(load, 3000);
    return () => { live = false; clearInterval(t); };
  }, []);
  const shown = rows.filter((r) => filter === "all" ? true : filter === "attention" ? r.status === "ready" && r.review === "pending" && (r.decision === "query" || r.flags.length > 0) : filter === "pending" ? r.status === "ready" && r.review === "pending" : r.status === filter);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="In queue" v={m ? m.claims.queued + m.claims.processing : "…"} />
        <Stat label="Ready for officer" v={rows.filter((r) => r.status === "ready" && r.review === "pending").length} />
        <Stat label="Machine turnaround (p50)" v={fmtMs(m?.machineTurnaroundMs?.p50)} />
        <Stat label="₹ per claim (AI)" v={m?.costInr?.perClaim != null ? "₹" + m.costInr.perClaim : "—"} />
        <Stat label="Flagged" v={m?.flagged ?? "…"} />
      </div>
      <div className="flex items-center gap-2 text-sm">
        {["all", "attention", "pending", "processing", "failed"].map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 ${filter === f ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{f === "attention" ? "needs attention" : f === "pending" ? "awaiting review" : f}</button>
        ))}
        <span className="ml-auto text-slate-500">{shown.length} claims</span>
        <a href="/new" className="rounded bg-slate-900 px-3 py-1.5 text-white">+ New claim</a>
      </div>
      <div className="overflow-hidden rounded-lg bg-white ring-1 ring-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>
            <th className="px-3 py-2">Claim</th><th>Patient</th><th>Type</th><th>Decision</th><th className="text-right">Billed</th><th className="text-right">Payable</th><th className="px-3">Signals</th><th>Status</th><th>Core</th><th>TAT</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.claimId} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="px-3 py-2 font-medium"><a className="text-blue-700 hover:underline" href={`/claims/${r.claimId}`}>{r.claimId}</a><div className="text-xs text-slate-400">{r.policyNumber}{r.origin === "hook" ? " · test hook" : ""}</div></td>
                <td>{r.patient ?? "—"}</td>
                <td><TypeBadge t={r.claimType} /></td>
                <td><DecisionBadge d={r.decision} />{r.review !== "pending" && <span className="ml-1 text-xs text-slate-500">({r.review})</span>}</td>
                <td className="text-right tabular-nums">{inr(r.billed)}</td><td className="text-right font-medium tabular-nums">{r.status === "ready" ? inr(r.payable) : "—"}</td>
                <td className="px-3"><Flags f={r.flags} /></td>
                <td><StatusPill s={r.status} step={r.status === "processing" ? `${r.progress.step} ${r.progress.total ? r.progress.done + "/" + r.progress.total : ""}` : undefined} /></td>
                <td className="text-xs text-slate-500">{r.core.replace("_", " ")}</td><td className="text-xs text-slate-500">{fmtMs(r.ms)}</td>
              </tr>))}
            {!shown.length && <tr><td colSpan={10} className="px-3 py-10 text-center text-slate-400">No claims yet. Create one with “New claim”.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
const Stat = ({ label, v }: { label: string; v: React.ReactNode }) => (
  <div className="rounded-lg bg-white px-4 py-3 ring-1 ring-slate-200"><div className="text-xs text-slate-500">{label}</div><div className="text-xl font-semibold tabular-nums">{v}</div></div>
);
