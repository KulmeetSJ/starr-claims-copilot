/* Loads the claims pack into a running deployment through the OFFICER WORKBENCH API (not the test hook),
   so the queue has real claims to look at.   npx tsx scripts/seed_workbench.ts https://your-app.vercel.app [CLM001 CLM008 ...] */
import fs from "node:fs";
const base = process.argv[2];
const only = process.argv.slice(3);
const index = JSON.parse(fs.readFileSync("data/claims_index.json", "utf8"));
(async () => {
  for (const c of index.filter((x: any) => !only.length || only.includes(x.claim_id))) {
    const r = await fetch(`${base}/api/claims`, { method: "POST", body: JSON.stringify({ claimId: c.claim_id, policyNumber: c.policy_number, network: null }) });
    if (r.status === 409) { console.log(c.claim_id, "exists, skipped"); continue; }
    if (!r.ok) { console.log(c.claim_id, "create failed", await r.text()); continue; }
    for (const f of c.files) {
      const fd = new FormData();
      fd.append("file", new Blob([fs.readFileSync(`data/claims/${c.claim_id}/${f}`)]), f);
      const u = await fetch(`${base}/api/claims/${c.claim_id}/files`, { method: "POST", body: fd });
      if (!u.ok) console.log(c.claim_id, f, "upload failed", await u.text());
    }
    await fetch(`${base}/api/claims/${c.claim_id}/reprocess`, { method: "POST", body: JSON.stringify({ officer: "seed" }) });
    console.log(c.claim_id, "submitted");
    // gentle pacing: the free model tier allows only a few requests a minute
    await new Promise((r) => setTimeout(r, 12000));
  }
})();
