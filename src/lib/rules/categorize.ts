import type { LineCategory } from "./types";

/**
 * Deterministic keyword categoriser. Anything it cannot place returns null and the pipeline
 * asks the LLM to classify that one line into the closed category list below. The LLM never
 * touches an amount: it only picks a category, and that pick is stored and shown to the officer.
 */
const RULES: Array<[LineCategory, RegExp]> = [
  // clause 5.1 list, checked first so "diet charges for attendant" never lands in room/other
  ["nonpayable", /admission\s*kit|toiletr|attendant|documentation|\bgloves?\b|telephone|\bphone\b|cosmetic/i],
  ["room_rent", /room\s*(rent|charge)|bed\s*charge|ward\s*charge|icu\s*(charge|rent)|\broom\b|कमरा|बिस्तर|वार्ड/i],
  ["nursing", /nursing|नर्सिंग/i],
  ["doctor_visit", /doctor.*visit|consultant.*visit|visit.*charge|physician.*visit|doctor\s*fee/i],
  ["surgeon", /surgeon|surgery\s*fee|operating\s*surgeon|सर्जरी|शल्य/i],
  ["anaesthetist", /an(a)?esthe/i],
  ["ot", /\bot\b|operation\s*theat|theatre/i],
  ["implants", /implant|stent|\biol\b|intra.?ocular|lens|prosthe|screw|plate\b/i],
  ["pharmacy", /pharmac|medicine|drug|medication|दवा/i],
  ["consumables", /consumable|disposable|syringe|dressing|catheter/i],
  ["diagnostics", /diagnos|lab\b|laborator|pathology|radiolog|x-?ray|\bmri\b|\bct\b|scan|ecg|ultrasound|blood\s*test|investigation/i],
];

export function categorizeByKeyword(description: string): LineCategory | null {
  for (const [cat, re] of RULES) if (re.test(description)) return cat;
  return null;
}

export const ALL_CATEGORIES: LineCategory[] = [
  "room_rent", "nursing", "doctor_visit", "surgeon", "anaesthetist", "ot",
  "pharmacy", "implants", "consumables", "diagnostics", "nonpayable", "other",
];
