import { getStore } from "./store";
export interface AuditEntry { at: string; claimId: string; actor: string; kind: "system" | "human"; action: string; detail: string; data?: unknown }
/** global append-only audit trail (also mirrored inside each claim record) */
export async function audit(e: Omit<AuditEntry, "at">) {
  await getStore().rpush("audit", { at: new Date().toISOString(), ...e });
}
export const readAudit = () => getStore().lrange<AuditEntry>("audit");
