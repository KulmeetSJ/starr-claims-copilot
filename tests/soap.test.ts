import { describe, it, expect } from "vitest";
import { requestIdFor } from "@/lib/core/soap";
describe("idempotency key", () => {
  it("is stable for the same decision, so a retry cannot create a second submission", () =>
    expect(requestIdFor("CLM001", "APPROVE", 51300, 1)).toBe(requestIdFor("CLM001", "APPROVE", 51300, 1)));
  it("changes when an officer overrides (new revision / amount / decision)", () => {
    const a = requestIdFor("CLM001", "APPROVE", 51300, 1);
    expect(requestIdFor("CLM001", "APPROVE", 51300, 2)).not.toBe(a);
    expect(requestIdFor("CLM001", "PARTIAL", 51300, 1)).not.toBe(a);
    expect(requestIdFor("CLM001", "APPROVE", 40000, 1)).not.toBe(a);
    expect(requestIdFor("CLM002", "APPROVE", 51300, 1)).not.toBe(a);
  });
});
