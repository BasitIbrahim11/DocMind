#!/usr/bin/env python3
"""Live end-to-end check against a RUNNING DocMind (real model, real OCR, real retrieval) — no mocks.

    python scripts/make_samples.py
    python scripts/live_check.py [--base http://localhost:3000] [--require-ai]

Creates (or signs in as) a throwaway user, uploads the sample documents, exercises every feature, prints each answer with its
latency and GPU memory, and exits non-zero if a check fails. With --require-ai it also fails when any step fell back to a
non-model code path."""
import argparse
import re
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pymupdf

SAMPLES = Path(__file__).resolve().parent.parent / "samples"
H = {"X-Requested-With": "docmind"}
results: list[tuple[bool, str]] = []


def vram() -> str:
    try:
        out = subprocess.check_output(["nvidia-smi", "--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"], text=True).strip()
        used, total = out.split(",")
        return f"{int(used) / 1024:.1f}/{int(total) / 1024:.1f} GB"
    except Exception:
        return "n/a"


def check(ok: bool, label: str, detail: str = ""):
    results.append((ok, label))
    print(f"  {'PASS' if ok else 'FAIL'}  {label}" + (f"  — {detail}" if detail else ""), flush=True)


def words(text: str | None) -> int:
    return len(re.findall(r"\w+", text or ""))


def box_text(path: Path, page: int, boxes: list) -> str:
    """The text that really sits inside the evidence boxes of a sample PDF (empty for scans: those are checked by OCR elsewhere)."""
    d = pymupdf.open(path)
    try:
        return " ".join(d[page - 1].get_text("text", clip=pymupdf.Rect(b)).replace("\n", " ").strip() for b in boxes)
    finally:
        d.close()


def has(text: str, *needles: str) -> bool:
    t = str(text).lower().replace(",", "")
    return all(n.lower() in t for n in needles)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:3000")
    ap.add_argument("--require-ai", action="store_true")
    ap.add_argument("--email", default="livecheck@example.com")
    ap.add_argument("--password", default="Tangerine Staircase 42")
    a = ap.parse_args()
    c = httpx.Client(base_url=a.base + "/api", headers=H, timeout=900)

    def call(method, path, **kw):
        t = time.time()
        r = c.request(method, path, **kw)
        dt = time.time() - t
        if r.status_code >= 400:
            print(f"  !! {method} {path} -> {r.status_code} {r.text[:200]}")
        return r, dt

    print(f"== sign in ({a.base})")
    r, _ = call("POST", "/auth/signup", json={"email": a.email, "password": a.password, "name": "Live Check"})
    if r.status_code != 200:
        r, _ = call("POST", "/auth/login", json={"email": a.email, "password": a.password})
    check(r.status_code == 200, "authenticated")
    c.headers["X-CSRF-Token"] = r.json()["csrf"]
    st = c.get("/status").json()
    for _ in range(90):  # a model that is still loading or downloading is not a failure: wait for it (up to 15 minutes)
        if st["llm"]["state"] not in ("loading", "downloading"):
            break
        print(f"  waiting for the model: {st['llm']['state']} {st['llm'].get('detail', '')}", flush=True)
        time.sleep(10)
        st = c.get("/status").json()
    print(f"  model: {st['llm']}  ocr={st['ocr']}  vectors={st['vector_backend']}  embeddings={st['embeddings']}")
    ai = st["llm"]["available"]
    check(ai, "model available")

    print("== upload + index")
    ids = {}
    for name, ctype in [("annual_report_2023.pdf", "application/pdf"), ("annual_report_2024.pdf", "application/pdf"), ("invoice_scan.png", "image/png")]:
        r, _ = call("POST", "/documents", content=(SAMPLES / name).read_bytes(), headers={"X-File-Name": name})
        ids[name] = r.json()["id"]
    for name, i in ids.items():
        while True:
            m = c.get(f"/documents/{i}").json()
            if m["status"] == "error" or (m["status"] == "ready" and not m["enriching"]):
                break
            time.sleep(2)
        check(m["status"] == "ready", f"indexed {name}", f"{m['num_pages']}p, {m['stats']['tables']} tables, {m['stats']['figures']} figures; {m.get('stage')}")
    r23, r24, scan = ids["annual_report_2023.pdf"], ids["annual_report_2024.pdf"], ids["invoice_scan.png"]
    print(f"  VRAM after indexing: {vram()}")

    d23 = c.get(f"/documents/{r23}").json()
    check(d23["stats"]["tables"] >= 1 and d23["stats"]["figures"] >= 1, "table and chart detected")
    page = c.get(f"/documents/{scan}/pages/1").json()
    check(page["method"] != "text" and len(" ".join(e["text"] for e in page["elements"])) > 40, "scanned image went through OCR", f"engine={page['method']}")
    ocr_text = " ".join(e["text"] for e in page["elements"])
    check(has(ocr_text, "INV-2041"), "OCR read the invoice number", ocr_text[:90].replace("\n", " "))

    print("== insights")
    ov, dt = call("GET", f"/documents/{r23}/overview?refresh=true")
    ov = ov.json()
    print(f"  ({dt:.1f}s) {ov['summary'][:260] if ov.get('summary') else None}")
    check(ov["summary_method"] == "ai" or not a.require_ai, "AI summary", ov["summary_method"])
    check(bool(ov.get("summary")) and len(ov["page_summaries"]) == 3, "summary + page summaries")
    if ai:
        check(any(k for k in ov.get("key_metrics", [])), "key metrics extracted", str(ov["key_metrics"][:2]))

    print("== ask & reason")
    def ask(q, ids_, *needles, label=None):
        r, dt = call("POST", "/ask", json={"question": q, "doc_ids": ids_})
        j = r.json()
        print(f"  Q: {q}\n  A ({dt:.1f}s, {j.get('mode')}, basis={j.get('basis')}, conf={j.get('confidence')}): {j['answer'][:300]}")
        if needles:
            check(has(j["answer"], *needles), label or q, f"expected {needles}")
        return j
    j = ask("What was the annual revenue in 2023?", [r23], "120", label="factual lookup")
    check(bool(j.get("sources")) and j["sources"][0]["page"] >= 1, "citations returned", str([(s["page"], s["kind"]) for s in j.get("sources", [])][:3]))
    ask("By what percentage did revenue grow from 2022 to 2023?", [r23], "23", label="calculation (97 → 120 ≈ 23.7%)")
    ask("Which region had the highest Q4 revenue and what was it?", [r23], "europe", "26", label="table reasoning")
    ask("Where was the company founded and when?", [r23], "lisbon", label="entity lookup")
    j = ask("Who is the CEO of Northwind Energy?", [r23])
    check(j.get("basis") in ("not_in_document", None) or has(j["answer"], "not") or j.get("mode") == "refusal", "refuses to invent the CEO", j["answer"][:80])
    ask("How did revenue change between the 2023 and 2024 reports?", [r23, r24], "150", label="multi-document reasoning")
    if ai:
        check(j.get("mode") in ("vlm", "llm", "refusal"), "answered by the model")
    print(f"  VRAM after Q&A: {vram()}")

    print("== answer length and evidence")
    q = "What was the annual revenue in 2023 and how did it change from 2022?"
    got = {}
    for length in ("short", "balanced", "detailed"):
        r, dt = call("POST", "/ask", json={"question": q, "doc_ids": [r23], "length": length})
        got[length] = r.json()
        print(f"  [{length}] {words(got[length]['answer'])} words in {dt:.1f}s")
    n = {k: words(v["answer"]) for k, v in got.items()}
    check(n["short"] < n["balanced"] < n["detailed"] or not ai, "Short < Balanced < Detailed answers", str(n))
    check(bool(got["detailed"].get("reasoning")) or not ai, "Detailed shows its reasoning steps")
    located = [s for v in got.values() for s in v["sources"] if s["boxes"] and s["doc_id"] == r23]
    check(bool(located), "citations carry evidence boxes", f"{len(located)} located")
    for s in located[:3]:
        txt = box_text(SAMPLES / "annual_report_2023.pdf", s["page"], s["boxes"])
        check(bool(txt.strip()), f"box on p.{s['page']} ({s['locate']}) covers real text", txt[:70])
    check(all(not v.get("sources") for v in [c.post("/ask", json={"question": "zebra quantum submarine", "doc_ids": [r23]}).json()]), "a refusal has no citations")
    sw = {}
    for length in ("short", "balanced", "detailed"):
        j = c.get(f"/documents/{r23}/summary", params={"length": length}).json()
        sw[length] = j["words"]
        for e in j["evidence"][:2]:
            check(bool(box_text(SAMPLES / "annual_report_2023.pdf", e["page"], e["boxes"]).strip()), f"{length} summary evidence on p.{e['page']} is real text")
    check(sw["short"] < sw["balanced"] < sw["detailed"] or not ai, "executive summary length options", str(sw))

    print("== extract")
    r, dt = call("POST", "/extract", json={"doc_id": scan, "mode": "invoice"})
    j = r.json()
    print(f"  ({dt:.1f}s, method={j['method']}) {j['data']}")
    check(j["data"].get("invoice_number") == "INV-2041" and float(j["data"].get("total_amount") or 0) == 110.0, "invoice extracted from the scan (OCR → JSON)")
    check(j["valid"], "arithmetic validation passed", str(j["errors"]))
    check({"invoice_number", "total_amount"} <= set(j["evidence"]) and all(e["boxes"] for e in j["evidence"].values()), "extracted fields have OCR evidence boxes", str(sorted(j["evidence"])))
    check(j["method"] == "llm" or not a.require_ai, "extraction by model", j["method"])
    r, dt = call("POST", "/extract", json={"doc_id": r23, "mode": "auto"})
    print(f"  auto-detect ({dt:.1f}s): {str(r.json()['data'])[:240]}")

    print("== compare")
    r, dt = call("POST", "/compare", json={"a": r23, "b": r24})
    j = r.json()
    check(0 < j["similarity"] < 1 and j["changed_pages"] >= 1, "page diff", f"similarity={j['similarity']}, changed={j['changed_pages']}")
    print(f"  summary ({dt:.1f}s): {(j.get('summary') or '')[:300]}")
    r, dt = call("POST", "/compare/ask", json={"a": r23, "b": r24, "question": "What changed in revenue and in the SolarTech contract?"})
    j = r.json()
    print(f"  A ({dt:.1f}s, {j['mode']}): {j['answer'][:300]}")
    check(has(j["answer"], "150") or has(j["answer"], "120"), "comparison answer cites the changed numbers")
    check(all(s["doc_id"] == (r23 if s["side"] == "A" else r24) for s in j["sources"]), "A and B citations point at the right documents")
    diff = c.post("/compare", json={"a": r23, "b": r24}).json()
    added = [(p, k) for p in diff["pages"] for k in range(len(p["added"][:12])) if p.get("added_boxes") and p["added_boxes"][k]]
    check(bool(added), "changed lines are located in their own document", f"{len(added)} added lines with boxes")
    if added:
        p, k = added[0]
        check(has(box_text(SAMPLES / "annual_report_2024.pdf", p["b_page"], p["added_boxes"][k]), *p["added"][k].split()[:3]), "the highlight for an added line is that line")

    print("== verify claims")
    r, dt = call("POST", "/verify", json={"doc_ids": [r23], "text": "Northwind Energy was founded in Lisbon in 2015.\nThe company employed 9,000 people in 2023.\nRevenue reached $120 million in 2023."})
    j = r.json()
    for x in j["results"]:
        print(f"  [{x['verdict']:<19}] {x['claim']}  ({x['method']})")
    by = {x["claim"]: x["verdict"] for x in j["results"]}
    check(by.get("Revenue reached $120 million in 2023.") == "supported", "true claim supported")
    ev = {x["claim"]: x["evidence"] for x in j["results"]}
    check(bool(ev.get("Revenue reached $120 million in 2023.")) and all(e["boxes"] or e["page"] for e in ev["Revenue reached $120 million in 2023."]), "supported claim carries evidence")
    k = c.post("/verify", json={"doc_ids": [r23], "text": "The CEO of Northwind is Maria Silva."}).json()["results"][0]
    check(k["verdict"] == "not_found" and k["evidence"] == [] and k["quotes"] == [], "a claim the documents don't cover has no evidence")
    check(by.get("The company employed 9,000 people in 2023.") in ("contradicted", "not_found"), "false claim not supported")
    check(all(x["method"] == "ai" for x in j["results"]) or not a.require_ai, "verification by model")

    print("== timeline")
    r, dt = call("POST", "/timeline", json={"doc_ids": [r23, r24], "refresh": True})
    j = r.json()
    for e in j["events"][:8]:
        print(f"  {e['date']}  {e['title'][:80]}  ({e['doc_name']} p{e['page']})")
    dates = {e["date"] for e in j["events"]}
    check({"2015-03-03", "2022-06-15", "2024-01-10"} <= dates, "key dates found", f"{len(j['events'])} events via {j['method']} in {dt:.1f}s")

    print("== visual intelligence")
    figs = c.get(f"/documents/{r23}/visuals").json()
    check(len(figs) >= 1, "figure detected")
    if figs:
        base = f"/documents/{r23}/visuals/{figs[0]['page']}/{figs[0]['index']}"
        depth = {}
        for d in ("short", "balanced", "detailed"):
            r, dt = call("POST", base + "/analyze", json={"depth": d})
            depth[d] = r.json()
            print(f"  [{d}] ({dt:.1f}s, {depth[d]['method']}) type={depth[d].get('type')} description={words(depth[d].get('description'))} words, reasoning steps={len(depth[d].get('reasoning') or [])}")
        j = depth["detailed"]
        check([depth[d].get("depth") for d in depth] == ["short", "balanced", "detailed"] or not ai, "figure analysis records its depth")
        check(not depth["short"].get("reasoning") and bool(j.get("reasoning")) or not ai, "only the detailed analysis includes step-by-step reasoning")
        check(j["method"] == "vlm" or not a.require_ai, "chart analysed by the vision model")
        r, dt = call("POST", f"/documents/{r23}/visuals/{figs[0]['page']}/{figs[0]['index']}/ask", json={"question": "What was the revenue in the last year shown?"})
        print(f"  figure Q ({dt:.1f}s): {r.json()['answer'][:200]}")
        check(has(r.json()["answer"], "120"), "figure question answered from the image")

    print("== search + privacy")
    j = c.post("/search", json={"query": "supply chain delays solar panels"}).json()
    check(bool(j["results"]) and j["results"][0]["doc_name"].startswith("annual_report"), "semantic search", str([(h["doc_name"], h["page"]) for h in j["results"][:2]]))
    j, dt = call("POST", f"/documents/{scan}/privacy/scan")
    print(f"  privacy scan ({dt:.1f}s): {j.json()['risk']} {j.json()['by_kind']}")

    print(f"\nGPU memory at the end: {vram()}")
    failed = [l for ok, l in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed" + (f"; FAILED: {failed}" if failed else ""))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
