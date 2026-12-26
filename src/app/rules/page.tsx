import { PLAN_CONFIG } from "@/lib/policy";
import { POLICY_YEAR_2027_START } from "@/lib/rules/versions";
export default function Rules() {
  return (
    <div className="max-w-3xl space-y-4 text-sm">
      <h1 className="text-lg font-semibold">Rules versions (selected by admission date)</h1>
      <div className="rounded-lg bg-white p-4 ring-1 ring-slate-200"><b>2026.1</b>: admission before {POLICY_YEAR_2027_START}. Today’s rules. Everything is inpatient; room-rent cap and proportionate deduction always apply; only the plan’s age co-pay.</div>
      <div className="rounded-lg bg-white p-4 ring-1 ring-sky-200"><b>2027.1</b>: admission on or after {POLICY_YEAR_2027_START}.<ul className="mt-2 list-disc pl-5"><li><b>Day-care claims</b> (discharge summary says “day care”/“day-care”, or admission = discharge date): no room-rent cap, no proportionate deduction. Non-payables, waiting periods, cataract sub-limit and co-pay still apply.</li><li><b>Non-network hospital</b>: 15% co-pay after all other deductions, on top of age co-pay, total never above 30%.</li></ul></div>
      <details className="group rounded-lg bg-white p-4 ring-1 ring-slate-200"><summary className="cursor-pointer select-none font-semibold marker:text-slate-400">Plan parameters <span className="ml-1 text-xs font-normal text-slate-500 group-open:hidden">(click to expand)</span></summary><pre className="mt-3 overflow-x-auto text-xs">{JSON.stringify(PLAN_CONFIG, null, 2)}</pre></details>
    </div>
  );
}
