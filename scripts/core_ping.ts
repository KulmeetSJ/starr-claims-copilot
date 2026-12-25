import { getPolicy, telemetry } from "../src/lib/core/soap";
(async () => { const t = Date.now(); try { console.log((await getPolicy("STH2401776")).memberName, Date.now() - t, "ms", telemetry); } catch (e: any) { console.log("ERR", Date.now() - t, "ms", e.message); } })();
