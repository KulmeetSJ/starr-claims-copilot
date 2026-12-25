export const inr = (n: number | null | undefined) => (n == null ? "—" : "₹" + Math.round(n).toLocaleString("en-IN"));

const DEC: Record<string, string> = {
  approve: "bg-emerald-100 text-emerald-800", partial: "bg-amber-100 text-amber-900",
  reject: "bg-rose-100 text-rose-800", query: "bg-violet-100 text-violet-800",
};
export function DecisionBadge({ d }: { d?: string | null }) {
  if (!d) return <span className="text-slate-400">—</span>;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${DEC[d] ?? "bg-slate-100"}`}>{d}</span>;
}
export function TypeBadge({ t }: { t?: string | null }) {
  if (!t) return null;
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${t === "daycare" ? "bg-sky-100 text-sky-800" : "bg-slate-100 text-slate-700"}`}>{t === "daycare" ? "Day-care" : "Inpatient"}</span>;
}
export function StatusPill({ s, step }: { s: string; step?: string }) {
  const m: Record<string, string> = { queued: "bg-slate-100 text-slate-600", processing: "bg-blue-100 text-blue-800", ready: "bg-emerald-50 text-emerald-700", failed: "bg-rose-100 text-rose-800" };
  return <span className={`rounded px-2 py-0.5 text-xs ${m[s]}`}>{s === "processing" && step ? step : s}</span>;
}
export const FLAG_LABEL: Record<string, string> = {
  duplicate_bill: "Duplicate bill", impossible_dates: "Impossible dates", total_mismatch: "Total ≠ lines", name_age_mismatch: "Name/age mismatch",
};
export function Flags({ f }: { f: string[] }) {
  return <>{f.map((x) => <span key={x} className="mr-1 rounded bg-rose-50 px-1.5 py-0.5 text-xs text-rose-700 ring-1 ring-rose-200">{FLAG_LABEL[x] ?? x}</span>)}</>;
}
export const fmtMs = (ms?: number | null) => (ms == null ? "—" : ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60000).toFixed(1)} min`);
