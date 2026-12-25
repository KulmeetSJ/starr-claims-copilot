"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function NewClaim() {
  const router = useRouter();
  const [policy, setPolicy] = useState("");
  const [claimId, setClaimId] = useState("");
  const [network, setNetwork] = useState<"unknown" | "true" | "false">("unknown");
  const [files, setFiles] = useState<File[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!files.length) return setMsg("Add at least one file");
    setBusy(true);
    try {
      const r = await fetch("/api/claims", { method: "POST", body: JSON.stringify({ policyNumber: policy, claimId: claimId || undefined, network: network === "unknown" ? null : network === "true" }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      for (let i = 0; i < files.length; i++) {
        setMsg(`Uploading ${i + 1}/${files.length}…`);
        const fd = new FormData(); fd.append("file", files[i]);
        const u = await fetch(`/api/claims/${j.claimId}/files`, { method: "POST", body: fd });
        if (!u.ok) throw new Error((await u.json()).error ?? "upload failed");
      }
      await fetch(`/api/claims/${j.claimId}/reprocess`, { method: "POST", body: "{}" });
      router.push(`/claims/${j.claimId}`);
    } catch (err) { setMsg(err instanceof Error ? err.message : String(err)); setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-4 rounded-lg bg-white p-6 ring-1 ring-slate-200">
      <h1 className="text-lg font-semibold">New claim</h1>
      <label className="block text-sm">Policy number<input required value={policy} onChange={(e) => setPolicy(e.target.value)} placeholder="STH2400074" className="mt-1 w-full rounded border border-slate-300 px-3 py-2" /></label>
      <label className="block text-sm">Claim ID <span className="text-slate-400">(optional)</span><input value={claimId} onChange={(e) => setClaimId(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2" /></label>
      <label className="block text-sm">Network hospital?
        <select value={network} onChange={(e) => setNetwork(e.target.value as any)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2">
          <option value="unknown">Unknown: take it from the hospital record, else ask me</option><option value="true">Yes, network</option><option value="false">No, non-network</option></select></label>
      <label className="block text-sm">Documents (bill, discharge summary, prescriptions, reports, ID): PDF, JPG, PNG
        <input type="file" multiple accept=".pdf,image/*" onChange={(e) => setFiles([...(e.target.files ?? [])])} className="mt-1 block w-full text-sm" /></label>
      {files.length > 0 && <div className="text-xs text-slate-500">{files.length} file(s) selected</div>}
      {msg && <div className="text-sm text-rose-600">{msg}</div>}
      <button disabled={busy} className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50">{busy ? "Working…" : "Submit for processing"}</button>
    </form>
  );
}
