"""Parse the three policy wording PDFs into src/lib/policy/clauses.json (clause id -> verbatim text).
Run: python3 -I scripts/build_clauses.py   (needs pymupdf)"""
import json, re, pymupdf
plans = {"SMART": "smart", "FAMILY": "family", "SENIOR": "senior"}
out = {}
for plan, stem in plans.items():
    d = pymupdf.open(f"data/policies/{stem}_policy_wording.pdf")
    text = " ".join(p.get_text() for p in d)
    title = text.split("\n")[0]
    text = re.sub(r"\s+", " ", text)
    # section headings: "1. Definitions" etc
    parts = re.split(r"(?<![\d.])(\d{1,2}\.\d{1,2})\s(?=[A-Z])", text)
    clauses, section_titles = {}, {}
    for h in re.finditer(r"(?<![\d.])(\d{1,2})\.\s([A-Z][A-Za-z ]+?)(?=\s\d{1,2}\.\d)", text):
        section_titles[h.group(1)] = h.group(2).strip()
    for i in range(1, len(parts) - 1, 2):
        cid, body = parts[i], parts[i + 1].strip()
        body = re.sub(r"\s\d{1,2}\.\s[A-Z][A-Za-z ]+$", "", body)  # strip trailing next section heading
        clauses[cid] = body
    out[plan] = {"title": title.strip(), "clauses": clauses, "sections": section_titles}
json.dump(out, open("src/lib/policy/clauses.json", "w"), indent=1, ensure_ascii=False)
for k, v in out.items():
    print(k, list(v["clauses"].keys()), v["sections"])
