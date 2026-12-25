import { createHash } from "node:crypto";
import { XMLParser } from "fast-xml-parser";

/**
 * SOAP adapter for the Starr legacy core.
 *  - session handling: login once, reuse, refresh before 5 min / 25 calls, single-flight login,
 *    transparent re-login on SESSION_EXPIRED
 *  - retries: SYSTEM_BUSY, 5xx, timeouts and network errors retried with exponential backoff + jitter
 *  - idempotency: SubmitClaimDecision always carries a deterministic RequestId, so a retry after a
 *    timeout (where we do not know if the first call landed) can never create a second submission
 */

const NS = "http://starrhealth.example/core/v1";
const ENDPOINT = () => (process.env.CORE_URL ?? "https://d1zpa9eaxy19y4.cloudfront.net") + "/core";
const USER = () => process.env.CORE_USER ?? "sandbox";
const PASS = () => process.env.CORE_PASSWORD ?? "starr-sandbox";

export class SoapFault extends Error {
  constructor(public code: string, message: string) { super(`${code}: ${message}`); }
}

export interface CorePolicy {
  policyNumber: string; plan: "SMART" | "FAMILY" | "SENIOR"; memberName: string; age: number;
  gender: string; dateOfBirth: string; sumInsured: number; firstPolicyStartDate: string;
}
export type CoreDecision = "APPROVE" | "PARTIAL" | "REJECT" | "QUERY";
export interface CoreSubmitResult { referenceNumber: string; status: string; requestId: string; attempts: number }
export interface CoreStatus { status: string; referenceNumber: string; payableAmount: number | null }

export interface SoapTelemetry { calls: number; logins: number; retries: number; sessionExpiries: number }
export const telemetry: SoapTelemetry = { calls: 0, logins: 0, retries: 0, sessionExpiries: 0 };

const esc = (s: string | number) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false, trimValues: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function envelope(op: string, fields: Record<string, string | number>) {
  const inner = Object.entries(fields).map(([k, v]) => `<c:${k}>${esc(v)}</c:${k}>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:c="${NS}"><soapenv:Body><c:${op}>${inner}</c:${op}></soapenv:Body></soapenv:Envelope>`;
}

interface Session { token: string; expiresAt: number; calls: number }
const g = globalThis as unknown as { __coreSession?: Session | null; __coreLogin?: Promise<Session> | null };

async function rawCall(op: string, fields: Record<string, string | number>, timeoutMs = 20000) {
  telemetry.calls++;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(ENDPOINT(), {
      method: "POST",
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `"${op}"`,
        Authorization: "Basic " + Buffer.from(`${USER()}:${PASS()}`).toString("base64"),
      },
      body: envelope(op, fields),
      signal: ctrl.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let doc: any;
    try { doc = parser.parse(text); } catch { throw new SoapFault("BAD_XML", `HTTP ${res.status}`); }
    const body = doc?.Envelope?.Body;
    if (body?.Fault) {
      const code = body.Fault.detail?.ErrorCode ?? body.Fault.faultcode ?? "FAULT";
      throw new SoapFault(String(code), String(body.Fault.faultstring ?? ""));
    }
    if (!res.ok || !body) throw new SoapFault(`HTTP_${res.status}`, text.slice(0, 120));
    return body as Record<string, any>;
  } catch (e) {
    if (e instanceof SoapFault) throw e;
    throw new SoapFault("NETWORK", e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(t);
  }
}

async function login(): Promise<Session> {
  if (g.__coreLogin) return g.__coreLogin; // single-flight: parallel callers share one login
  g.__coreLogin = (async () => {
    telemetry.logins++;
    const body = await rawCall("Login", { Username: USER(), Password: PASS() });
    const r = body.LoginResponse;
    const s: Session = {
      token: String(r.SessionToken),
      expiresAt: Date.now() + (Number(r.ExpiresInSeconds ?? 300) - 30) * 1000, // 30s safety margin
      calls: 0,
    };
    g.__coreSession = s;
    return s;
  })().finally(() => { g.__coreLogin = null; });
  return g.__coreLogin;
}

async function session(): Promise<Session> {
  const s = g.__coreSession;
  if (s && s.expiresAt > Date.now() && s.calls < 22) return s; // sandbox allows 25 calls per session
  return login();
}

const RETRYABLE = new Set(["SYSTEM_BUSY", "NETWORK", "BAD_XML", "HTTP_500", "HTTP_502", "HTTP_503", "HTTP_504"]);

/** authenticated call with session refresh + retry policy. Returns the response element. */
async function call(op: string, fields: Record<string, string | number>, maxAttempts = 5) {
  let attempt = 0;
  let relogged = false;
  for (;;) {
    attempt++;
    const s = await session();
    s.calls++;
    try {
      const body = await rawCall(op, { SessionToken: s.token, ...fields });
      return { body: body[`${op}Response`] as Record<string, any>, attempts: attempt };
    } catch (e) {
      if (!(e instanceof SoapFault)) throw e;
      if (e.code === "SESSION_EXPIRED" && !relogged) {
        telemetry.sessionExpiries++;
        relogged = true; g.__coreSession = null; attempt--; // an expiry is not a failed attempt
        continue;
      }
      if (RETRYABLE.has(e.code) && attempt < maxAttempts) {
        telemetry.retries++;
        await sleep(Math.min(8000, 400 * 2 ** (attempt - 1)) * (0.7 + Math.random() * 0.6));
        continue;
      }
      throw e;
    }
  }
}

export async function getPolicy(policyNumber: string): Promise<CorePolicy> {
  const { body } = await call("GetPolicy", { PolicyNumber: policyNumber });
  const p = body.Policy;
  return {
    policyNumber: String(p.PolicyNumber), plan: String(p.Plan).toUpperCase() as CorePolicy["plan"],
    memberName: String(p.MemberName), age: Number(p.Age), gender: String(p.Gender),
    dateOfBirth: String(p.DateOfBirth), sumInsured: Number(p.SumInsured),
    firstPolicyStartDate: String(p.FirstPolicyStartDate),
  };
}

/** Deterministic idempotency key: same claim + same decision payload + same revision => same RequestId. */
export function requestIdFor(claimId: string, decision: string, amount: number, revision: number) {
  return "REQ-" + createHash("sha256").update(`${claimId}|${decision}|${amount}|${revision}`).digest("hex").slice(0, 24);
}

export async function submitClaimDecision(a: {
  claimId: string; decision: CoreDecision; payableAmount: number; remarks: string; revision?: number;
}): Promise<CoreSubmitResult> {
  const requestId = requestIdFor(a.claimId, a.decision, a.payableAmount, a.revision ?? 1);
  const { body, attempts } = await call("SubmitClaimDecision", {
    ClaimId: a.claimId, Decision: a.decision, PayableAmount: a.payableAmount,
    Remarks: a.remarks.slice(0, 500), RequestId: requestId,
  });
  return { referenceNumber: String(body.ReferenceNumber ?? ""), status: String(body.Status ?? ""), requestId, attempts };
}

export async function getClaimStatus(claimId: string): Promise<CoreStatus> {
  const { body } = await call("GetClaimStatus", { ClaimId: claimId });
  const amt = body.PayableAmount;
  return {
    status: String(body.Status ?? ""), referenceNumber: String(body.ReferenceNumber ?? ""),
    payableAmount: amt === "" || amt == null ? null : Number(amt),
  };
}

export const toCoreDecision = (d: string): CoreDecision => d.toUpperCase() as CoreDecision;
