/**
 * Model pool with failover. Free-tier gateway models are limited to a handful of requests per minute
 * EACH, so we keep a list, put a model on cooldown when it answers "rate limit", and move to the next.
 * Set EXTRACT_MODELS="a,b,c" to change the pool (first = preferred).
 */
const cooldown = new Map<string, number>(); // model -> epoch ms until usable
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const EXTRACT_POOL = () =>
  (process.env.EXTRACT_MODELS ?? process.env.EXTRACT_MODEL ?? "google/gemini-2.5-flash-lite,google/gemini-2.5-flash,amazon/nova-lite").split(",").map((s) => s.trim()).filter(Boolean);
export const TEXT_POOL = () =>
  (process.env.TEXT_MODELS ?? process.env.CLASSIFY_MODEL ?? "google/gemini-2.5-flash-lite,google/gemini-2.5-flash,amazon/nova-lite").split(",").map((s) => s.trim()).filter(Boolean);

const isRate = (e: unknown) => /rate limit|429|too many requests|quota/i.test(e instanceof Error ? e.message : String(e));

export async function withPool<T>(pool: string[], fn: (model: string) => Promise<T>, label: string, opts: { maxWaitMs?: number; budgetMs?: number } = {}): Promise<{ value: T; model: string; failovers: string[] }> {
  const failovers: string[] = [];
  const started = Date.now();
  const budget = opts.budgetMs ?? 170_000; // one claim attempt must fit inside a 300 s function, with room for the rest of the pipeline
  for (let round = 0; round < 3; round++) {
    const now = Date.now();
    const ready = pool.filter((m) => (cooldown.get(m) ?? 0) <= now);
    for (const m of ready) {
      if (Date.now() - started > budget) break;
      try {
        try { return { value: await fn(m), model: m, failovers }; }
        catch (e1) {
          if (isRate(e1)) throw e1;
          // a parse/format slip is usually random: one immediate retry on the same model before failing over
          failovers.push(`${m}: ${(e1 instanceof Error ? e1.message : String(e1)).slice(0, 60)} (retried)`);
          return { value: await fn(m), model: m, failovers };
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        failovers.push(`${m}: ${msg.slice(0, 90)}`);
        cooldown.set(m, Date.now() + (isRate(e) ? 62_000 : 15_000));
      }
    }
    // everything cooling down: wait for the soonest model instead of failing the claim
    const soonest = Math.min(...pool.map((m) => cooldown.get(m) ?? 0));
    const wait = Math.max(500, Math.min(65_000, soonest - Date.now()));
    if (opts.maxWaitMs !== undefined && wait > opts.maxWaitMs) break;
    if (Date.now() - started + wait > budget) break;
    await sleep(wait);
  }
  throw new Error(`${label}: all models failed (${failovers.slice(-3).join(" | ")})`);
}
