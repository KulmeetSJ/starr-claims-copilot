import fs from "node:fs";
import path from "node:path";

/**
 * Minimal KV used for claims, audit log, bill fingerprints and the SOAP outbox.
 * - Production (Vercel): Upstash Redis over REST (env KV_REST_API_URL / KV_REST_API_TOKEN,
 *   or UPSTASH_REDIS_REST_URL / _TOKEN, whichever the Marketplace integration injects).
 * - Local / on-prem compose: JSON file in .data/ (single process) or the same Redis URL.
 * Values are JSON. Lists are append-only arrays stored under one key (small: audit + queue index).
 */
export interface Store {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  /** set only if absent; returns true when this call created it (used for idempotency + leases) */
  setNx(key: string, value: unknown, ttlSeconds?: number): Promise<boolean>;
  del(key: string): Promise<void>;
  /** add to a set */
  sadd(key: string, member: string): Promise<void>;
  smembers(key: string): Promise<string[]>;
  /** append to a capped list (newest last) */
  rpush(key: string, value: unknown): Promise<void>;
  lrange<T>(key: string): Promise<T[]>;
}

class UpstashStore implements Store {
  constructor(private url: string, private token: string) {}
  private async cmd<T = unknown>(...args: (string | number)[]): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    const j = (await res.json()) as { result?: T; error?: string };
    if (!res.ok || j.error) throw new Error(`Store error: ${j.error ?? res.status}`);
    return j.result as T;
  }
  async get<T>(key: string) {
    const v = await this.cmd<string | null>("GET", key);
    return v == null ? null : (JSON.parse(v) as T);
  }
  async set(key: string, value: unknown) { await this.cmd("SET", key, JSON.stringify(value)); }
  async setNx(key: string, value: unknown, ttl?: number) {
    const a: (string | number)[] = ["SET", key, JSON.stringify(value), "NX"];
    if (ttl) a.push("EX", ttl);
    return (await this.cmd<string | null>(...a)) === "OK";
  }
  async del(key: string) { await this.cmd("DEL", key); }
  async sadd(key: string, m: string) { await this.cmd("SADD", key, m); }
  async smembers(key: string) { return (await this.cmd<string[]>("SMEMBERS", key)) ?? []; }
  async rpush(key: string, v: unknown) { await this.cmd("RPUSH", key, JSON.stringify(v)); }
  async lrange<T>(key: string) {
    const r = (await this.cmd<string[]>("LRANGE", key, 0, -1)) ?? [];
    return r.map((x) => JSON.parse(x) as T);
  }
}

class FileStore implements Store {
  private file: string;
  private mem: Record<string, unknown> = {};
  private loaded = false;
  private expiry: Record<string, number> = {};
  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, "store.json");
  }
  private load() {
    if (this.loaded) return;
    this.loaded = true;
    try { this.mem = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { this.mem = {}; }
  }
  private save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.mem)); } catch { /* read-only fs: stay in memory */ }
  }
  async get<T>(key: string) {
    this.load();
    if (this.expiry[key] && this.expiry[key] < Date.now()) { delete this.mem[key]; delete this.expiry[key]; }
    return (this.mem[key] as T) ?? null;
  }
  async set(key: string, value: unknown) { this.load(); this.mem[key] = value; this.save(); }
  async setNx(key: string, value: unknown, ttl?: number) {
    if ((await this.get(key)) !== null) return false;
    this.mem[key] = value;
    if (ttl) this.expiry[key] = Date.now() + ttl * 1000;
    this.save();
    return true;
  }
  async del(key: string) { this.load(); delete this.mem[key]; this.save(); }
  async sadd(key: string, m: string) {
    this.load();
    const s = new Set<string>((this.mem[key] as string[]) ?? []);
    s.add(m); this.mem[key] = [...s]; this.save();
  }
  async smembers(key: string) { this.load(); return ((this.mem[key] as string[]) ?? []).slice(); }
  async rpush(key: string, v: unknown) {
    this.load();
    const a = (this.mem[key] as unknown[]) ?? [];
    a.push(v); this.mem[key] = a; this.save();
  }
  async lrange<T>(key: string) { this.load(); return ((this.mem[key] as T[]) ?? []).slice(); }
}

const g = globalThis as unknown as { __store?: Store };

export function getStore(): Store {
  if (g.__store) return g.__store;
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  g.__store = url && token
    ? new UpstashStore(url, token)
    : new FileStore(process.env.EVAL_STORE_DIR ?? process.env.STORE_DIR ?? (process.env.VERCEL ? "/tmp/starr-data" : path.join(process.cwd(), ".data")));
  return g.__store;
}
