"use client";
import { useEffect, useState } from "react";
export default function Audit() {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { fetch("/api/audit").then((r) => r.json()).then(setRows); }, []);
  return <div className="overflow-hidden rounded-lg bg-white ring-1 ring-slate-200"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">When</th><th>Claim</th><th>Actor</th><th>Action</th><th>Detail</th></tr></thead><tbody>
    {rows.map((a, i) => <tr key={i} className="border-t border-slate-100"><td className="px-3 py-1.5 text-xs text-slate-500">{new Date(a.at).toLocaleString()}</td><td><a className="text-blue-700" href={`/claims/${a.claimId}`}>{a.claimId}</a></td><td><span className={`rounded px-1.5 text-xs ${a.kind === "human" ? "bg-blue-100 text-blue-800" : "bg-slate-100"}`}>{a.actor}</span></td><td className="font-medium">{a.action}</td><td className="text-slate-600">{a.detail}</td></tr>)}</tbody></table></div>;
}
