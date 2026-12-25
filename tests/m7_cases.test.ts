import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { adjudicate } from "@/lib/rules/engine";

const cases = JSON.parse(fs.readFileSync("evals/m7_cases.json", "utf8"));
describe("M7 eval cases (hand-computed expectations)", () => {
  for (const c of cases) it(`${c.id} ${c.title}`, () => {
    const r = adjudicate(c.input);
    expect(r.payable).toBe(c.expected.payable);
    expect(r.claimType).toBe(c.expected.claim_type);
  });
});
