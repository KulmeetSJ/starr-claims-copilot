"use client";
import { use, useCallback, useEffect, useState } from "react";
import { DecisionBadge, FLAG_LABEL, StatusPill, TypeBadge, fmtMs, inr } from "@/components/ui";

type Any = any;

export default function ClaimView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [c, setC] = useState<Any>(null);
  const [page, setPage] = useState(1);
  const [hl, setHl] = useState<number[] | null>(null);
  const [officer, setOfficer] = useState("officer.1");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ov, setOv] = useState({ decision: "partial", payable: "", reason: "" });

  const load = useCallback(async () => {
    const r = await fetch(`/api/claims/${id}`); if (r.ok) setC(await r.json());
  }, [id]);
  useEffect(() => { load(); const t = setInterval(load, 2500); return () => clearInterval(t); }, [load]);

  const act = async (path: string, body: Any) => {
    setBusy(true); setErr("");
    const r = await fetch(`/api/claims/${id}/${path}`, { method: "POST", body: JSON.stringify({ officer, ...body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setErr(j.error ?? "failed");
    await load(); setBusy(false);
  };
  const jump = (p: number | null | undefined, box?: number[] | null) => { if (p) { setPage(p); setHl(box ?? null); } };

  if (!c) return <div className="text-slate-500">Loading…</div>;
  const adj = c.adjudication, f = c.facts;
  const final = c.review.finalDecision ?? c.decision;
  const finalPay = c.review.finalPayable ?? c.payable;
  const pg = c.pages.find((p: Any) => p.n === page) ?? c.pages[0];
  const processing = c.status === "queued" || c.status === "processing";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg bg-white p-4 ring-1 ring-slate-200">
        <div><div className="text-xs text-slate-500">Claim</div><div className="text-lg font-semibold">{c.claimId}</div></div>
        <div><div className="text-xs text-slate-500">Patient</div><div>{f?.patient_name.value ?? "—"}</div></div>
        <div><div className="text-xs text-slate-500">Policy</div><div>{c.policyNumber} {c.policy && <span className="text-slate-500">· {c.policy.plan}, age {c.ageAtAdmission}</span>}</div></div>
        <div><div className="text-xs text-slate-500">Claim type</div><TypeBadge t={adj?.claimType} /></div>
        <div className="ml-auto flex items-center gap-4">
          <StatusPill s={c.status} step={processing ? `${c.progress.step} ${c.progress.total ? c.progress.done + "/" + c.progress.total : ""}` : undefined} />
          {c.status === "ready" && <><div className="text-right"><div className="text-xs text-slate-500">Payable</div><div className="text-2xl font-semibold tabular-nums">{inr(finalPay)}</div></div><DecisionBadge d={final} /></>}
        </div>
      </div>
      {c.status === "failed" && <div className="rounded bg-rose-50 p-3 text-sm text-rose-700">Failed after {c.attempts} attempt(s): {c.error} <button onClick={() => act("reprocess", {})} className="ml-2 underline">retry</button></div>}
      {processing && <div className="rounded bg-blue-50 p-3 text-sm text-blue-800">Processing: {c.progress.step} {c.progress.total ? `(${c.progress.done}/${c.progress.total} pages)` : ""} · attempt {c.attempts}</div>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* ---------- source viewer ---------- */}
        <div className="space-y-2 lg:sticky lg:top-4 lg:self-start">
          <div className="flex flex-wrap gap-1">
            {c.pages.map((p: Any) => {
              const d = c.docs.find((x: Any) => x.page === p.n);
              return <button key={p.n} onClick={() => jump(p.n)} className={`rounded px-2 py-1 text-xs ${page === p.n ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>p{p.n} {d ? d.data.page_type : ""}</button>;
            })}
          </div>
          {pg ? (
            <div className="relative overflow-hidden rounded-lg bg-slate-200 ring-1 ring-slate-300">
              {pg.contentType === "application/pdf" ? <iframe src={`/api/files/${pg.key}`} className="h-[700px] w-full" /> :
                <img src={`/api/files/${pg.key}`} alt={`page ${pg.n}`} className="block w-full" />}
              {hl && <div className="pointer-events-none absolute rounded-sm border-2 border-amber-500 bg-amber-300/30 shadow-[0_0_0_9999px_rgba(0,0,0,0.12)]" style={{ left: `${hl[0] * 100}%`, top: `${hl[1] * 100}%`, width: `${(hl[2] - hl[0]) * 100}%`, height: `${(hl[3] - hl[1]) * 100}%` }} />}
            </div>
          ) : <div className="rounded-lg bg-white p-10 text-center text-slate-400 ring-1 ring-slate-200">No pages yet</div>}
          {pg && <div className="text-xs text-slate-500">{pg.fileName} · page {pg.n}{(() => { const d = c.docs.find((x: Any) => x.page === pg.n)?.data; return d ? ` · ${d.page_type} · ${d.language}${d.legible ? "" : " · ILLEGIBLE"}` : ""; })()}</div>}
          {c.docs.find((x: Any) => x.page === page)?.data.quality_notes?.length > 0 && <div className="rounded bg-amber-50 p-2 text-xs text-amber-900">Visible oddities: {c.docs.find((x: Any) => x.page === page).data.quality_notes.join("; ")}</div>}
        </div>

        {/* ---------- right panel ---------- */}
        <div className="space-y-4">
          {c.status === "ready" && (<>
            <Card title="Decision and reason">
              <p className="text-sm leading-relaxed">{c.reason}</p>
              {adj && <p className="mt-2 text-xs text-slate-500"><TypeBadge t={adj.claimType} /> <span className="ml-1">{adj.claimTypeReason}</span> · rules version <b>{adj.rulesVersion}</b> (chosen by admission date {f.admission_date.value})</p>}
              {c.narrative && <div className="mt-3 rounded bg-slate-50 p-3 text-sm"><div className="mb-1 text-xs font-medium uppercase text-slate-500">Explanation (LLM, numbers fixed by the rules engine)</div>{c.narrative.text}
                <div className="mt-2 flex flex-wrap gap-1">{c.narrative.citations.map((cl: string) => { const ct = adj?.citations.find((x: Any) => x.clause === cl); return <details key={cl} className="rounded bg-white px-2 py-1 text-xs ring-1 ring-slate-200"><summary className="cursor-pointer font-medium text-blue-700">clause {cl}</summary><div className="mt-1 max-w-md text-slate-600">{ct?.text ?? "(see policy wording)"}{ct?.source === "amendment_2027" && <b> (2027 amendment)</b>}</div></details>; })}</div></div>}
              {c.status === "ready" && !c.narrative && <p className="mt-2 text-xs text-slate-400">No LLM explanation (rules reasons shown above).</p>}
            </Card>

            {c.network === null && adj?.rulesVersion === "2027.1" && (
              <div className="rounded-lg bg-amber-50 p-3 text-sm ring-1 ring-amber-200">Hospital network status is unknown. The 15% non-network co-pay depends on it.
                <div className="mt-2 flex gap-2"><button disabled={busy} onClick={() => act("network", { network: true, remember: true })} className="rounded bg-white px-3 py-1 ring-1 ring-slate-300">Network</button><button disabled={busy} onClick={() => act("network", { network: false, remember: true })} className="rounded bg-white px-3 py-1 ring-1 ring-slate-300">Non-network</button></div></div>)}

            {adj && <Card title="How the payable was calculated" right={<NetworkChip c={c} act={act} busy={busy} />}>
              <table className="w-full text-sm"><tbody>
                {adj.steps.map((s: Any) => <tr key={s.key} className="border-t border-slate-100 first:border-0"><td className="py-1.5">{s.label}{s.clause && <span className="ml-1 text-xs text-slate-400">clause {s.clause}</span>}</td><td className={`text-right tabular-nums ${s.delta < 0 ? "text-rose-600" : ""}`}>{s.delta ? (s.delta > 0 ? "+" : "−") + inr(Math.abs(s.delta)).slice(0) : ""}</td><td className="w-28 text-right font-medium tabular-nums">{inr(s.amountAfter)}</td></tr>)}
              </tbody></table>
              {adj.copay.totalPct > 0 && <div className="mt-2 rounded bg-slate-50 p-2 text-xs">Co-pay: age/plan {adj.copay.agePct}% + non-network {adj.copay.networkPct}% = {adj.copay.agePct + adj.copay.networkPct}%{adj.copay.cappedAt ? `, capped at ${adj.copay.cappedAt}%` : ""} → applied {adj.copay.totalPct}%</div>}
            </Card>}

            {adj && <Card title="Line by line: payable and reason">
              <div className="overflow-x-auto"><table className="w-full text-xs"><thead className="text-left text-slate-500"><tr><th className="py-1">Item</th><th>Category</th><th className="text-right">Billed</th><th className="text-right">Payable</th><th className="pl-3">Reason</th></tr></thead><tbody>
                {adj.lines.map((l: Any) => { const src = f.lines.find((x: Any) => x.id === l.id); return (
                  <tr key={l.id} className="border-t border-slate-100 align-top"><td className="py-1.5"><button className="text-left text-blue-700 hover:underline" onClick={() => jump(src?.page, src?.box)}>{l.description}</button> <span className="text-slate-400">p{src?.page}</span></td><td>{l.category}{src?.categorySource === "llm" && <span title="classified by the LLM" className="ml-1 rounded bg-violet-100 px-1 text-violet-700">LLM</span>}</td><td className="text-right tabular-nums">{inr(l.billed)}</td><td className={`text-right font-medium tabular-nums ${l.payable < l.billed ? "text-rose-600" : ""}`}>{inr(l.payable)}</td><td className="pl-3 text-slate-600">{l.reason}</td></tr>); })}
              </tbody></table></div>
            </Card>}

            {c.signals.length > 0 && <Card title="Fraud and quality signals">
              {c.signals.map((s: Any, i: number) => <div key={i} className="mb-2 rounded bg-rose-50 p-2 text-sm text-rose-900"><b>{FLAG_LABEL[s.flag]}</b>: {s.detail}<div className="mt-1 text-xs">{s.evidence.map((e: Any, j: number) => <button key={j} onClick={() => jump(e.page, c.docs.find((d: Any) => d.page === e.page)?.data.boxes.find((b: Any) => b.field === e.field)?.box)} className="mr-2 text-blue-700 underline">page {e.page}{e.field ? ` · ${e.field}` : ""}</button>)}</div></div>)}
            </Card>}

            <Card title="Extracted fields (click to see the source)">
              <table className="w-full text-sm"><tbody>
                {([["Patient", f.patient_name], ["Admission", f.admission_date], ["Discharge", f.discharge_date], ["Diagnosis", f.diagnosis], ["Hospital", f.hospital_name], ["Bill no.", f.bill_number], ["Total billed", f.total_billed]] as [string, Any][]).map(([k, v]) => (
                  <tr key={k} className="border-t border-slate-100 first:border-0"><td className="w-32 py-1.5 text-slate-500">{k}</td><td>{k === "Total billed" ? inr(v.value) : v.value ?? "—"}</td><td className="text-right">{v.page && <button onClick={() => jump(v.page, v.box)} className="rounded bg-slate-100 px-1.5 text-xs text-blue-700">p{v.page}{v.box ? " ⌖" : ""}</button>}</td></tr>))}
                <tr className="border-t border-slate-100"><td className="py-1.5 text-slate-500">Sum of lines</td><td>{inr(f.lines_sum)}{f.stated_total != null && f.stated_total !== f.lines_sum && <span className="ml-2 text-rose-600">≠ printed total {inr(f.stated_total)}</span>}</td><td /></tr>
              </tbody></table>
            </Card>

            <Card title="Officer review">
              {c.review.state !== "pending" && <div className="mb-3 rounded bg-emerald-50 p-2 text-sm text-emerald-900">{c.review.state === "approved" ? "Approved" : "Overridden"} by {c.review.by}: {c.review.finalDecision} {inr(c.review.finalPayable)}{c.review.reason ? ` · ${c.review.reason}` : ""}</div>}
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <input value={officer} onChange={(e) => setOfficer(e.target.value)} className="w-28 rounded border border-slate-300 px-2 py-1" aria-label="officer id" />
                <button disabled={busy || c.decision === "query"} onClick={() => act("review", { action: "approve" })} className="rounded bg-emerald-600 px-3 py-1.5 text-white disabled:opacity-40" title={c.decision === "query" ? "Query claims need an override with a reason" : ""}>Approve system decision</button>
              </div>
              <div className="mt-3 grid grid-cols-[110px_130px_1fr_auto] items-end gap-2 text-sm">
                <label>Decision<select value={ov.decision} onChange={(e) => setOv({ ...ov, decision: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1"><option>approve</option><option>partial</option><option>reject</option><option>query</option></select></label>
                <label>Payable ₹<input value={ov.payable} onChange={(e) => setOv({ ...ov, payable: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1" /></label>
                <label>Reason (required, logged)<input value={ov.reason} onChange={(e) => setOv({ ...ov, reason: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1" /></label>
                <button disabled={busy} onClick={() => act("review", { action: "override", decision: ov.decision, payable: Number(ov.payable), reason: ov.reason })} className="rounded bg-slate-900 px-3 py-1.5 text-white">Override</button>
              </div>
              {err && <div className="mt-2 text-sm text-rose-600">{err}</div>}
            </Card>

            <Card title="Core system (SOAP)" right={<div className="flex gap-2 text-xs"><button disabled={busy} onClick={() => act("push", {})} className="rounded bg-white px-2 py-1 ring-1 ring-slate-300">Push decision</button><button disabled={busy || c.coreSync.state === "not_pushed"} onClick={() => act("push", { reconcileOnly: true })} className="rounded bg-white px-2 py-1 ring-1 ring-slate-300">Reconcile</button></div>}>
              <div className="text-sm">State: <b>{c.coreSync.state.replace("_", " ")}</b>{c.coreSync.referenceNumber && <> · ref <code>{c.coreSync.referenceNumber}</code> · core status {c.coreSync.coreStatus} · core payable {inr(c.coreSync.corePayable)}</>}</div>
              {c.coreSync.requestId && <div className="text-xs text-slate-500">RequestId (idempotency key) {c.coreSync.requestId} · revision {c.coreSync.revision} · {c.coreSync.attempts} attempt(s)</div>}
              {c.coreSync.lastError && <div className="text-xs text-rose-600">{c.coreSync.lastError}</div>}
            </Card>
          </>)}

          <Card title="Pipeline timings">
            <div className="flex flex-wrap gap-2 text-xs">{c.steps.map((s: Any) => <span key={s.name} className="rounded bg-slate-100 px-2 py-1">{s.name} {fmtMs(s.ms)}{s.costInr ? ` · ₹${s.costInr.toFixed(3)}` : ""}</span>)}<span className="rounded bg-slate-900 px-2 py-1 text-white">AI cost ₹{c.costInr.toFixed(3)}</span></div>
            {c.notes.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-slate-500">{c.notes.map((n: string, i: number) => <li key={i}>{n}</li>)}</ul>}
          </Card>
          {c.status === "ready" && <Card title="Ask about this claim (grounded on its documents only)"><ChatBox id={id} officer={officer} /></Card>}
          <Card title="Audit trail"><AuditList id={id} /></Card>
        </div>
      </div>
    </div>
  );
}

function NetworkChip({ c, act, busy }: Any) {
  return <div className="flex items-center gap-2 text-xs"><span className="text-slate-500">Network hospital:</span>
    <select disabled={busy} value={c.network === null ? "unknown" : String(c.network)} onChange={(e) => e.target.value !== "unknown" && act("network", { network: e.target.value === "true", remember: true })} className="rounded border border-slate-300 px-1 py-0.5">
      <option value="unknown">unknown</option><option value="true">yes</option><option value="false">no (15% co-pay from 2027)</option></select><span className="text-slate-400">({c.networkSource})</span></div>;
}
function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return <section className="rounded-lg bg-white p-4 ring-1 ring-slate-200"><div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold text-slate-700">{title}</h2>{right}</div>{children}</section>;
}
function AuditList({ id }: { id: string }) {
  const [rows, setRows] = useState<Any[]>([]);
  useEffect(() => { const l = () => fetch(`/api/audit?claim=${id}`).then((r) => r.json()).then(setRows).catch(() => {}); l(); const t = setInterval(l, 4000); return () => clearInterval(t); }, [id]);
  return <ol className="space-y-1 text-xs">{rows.map((a, i) => <li key={i} className="flex gap-2"><span className="w-36 shrink-0 text-slate-400">{new Date(a.at).toLocaleString()}</span><span className={`w-14 shrink-0 rounded px-1 text-center ${a.kind === "human" ? "bg-blue-100 text-blue-800" : "bg-slate-100"}`}>{a.kind}</span><span><b>{a.action}</b> · {a.actor} · {a.detail}</span></li>)}{!rows.length && <li className="text-slate-400">No events</li>}</ol>;
}

function ChatBox({ id, officer }: { id: string; officer: string }) {
  const [msgs, setMsgs] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  async function ask(e: React.FormEvent) {
    e.preventDefault(); if (!q.trim()) return;
    const question = q; setQ(""); setBusy(true);
    const history = msgs;
    setMsgs([...msgs, { role: "user", content: question }]);
    const r = await fetch(`/api/claims/${id}/chat`, { method: "POST", body: JSON.stringify({ question, history, officer }) });
    const j = await r.json().catch(() => ({}));
    setMsgs((m) => [...m, { role: "assistant", content: r.ok ? j.answer : (j.error ?? "failed") }]); setBusy(false);
  }
  return <div className="space-y-2 text-sm">
    {msgs.map((m, i) => <div key={i} className={m.role === "user" ? "text-slate-900" : "rounded bg-slate-50 p-2 text-slate-700 whitespace-pre-wrap"}>{m.role === "user" ? <b>Q: {m.content}</b> : m.content}</div>)}
    <form onSubmit={ask} className="flex gap-2"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Why was nursing reduced? Is the discharge date consistent?" className="flex-1 rounded border border-slate-300 px-2 py-1" /><button disabled={busy} className="rounded bg-slate-900 px-3 py-1 text-white disabled:opacity-50">{busy ? "…" : "Ask"}</button></form>
  </div>;
}
