"""End-to-end smoke test: python backend/smoke_test.py (run with the project venv). Uses a throwaway data folder."""
import atexit
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

os.environ["DOCMIND_DATA"] = tempfile.mkdtemp(prefix="docmind-smoke-")  # never touch real documents or accounts
atexit.register(shutil.rmtree, os.environ["DOCMIND_DATA"], ignore_errors=True)

import pymupdf
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).parent))
from app.main import app  # noqa

pdf = pymupdf.open()
p = pdf.new_page()
p.insert_text((72, 80), "Acme Corp Annual Report", fontsize=22)
p.insert_text((72, 120), "Revenue Overview", fontsize=16)
p.insert_text((72, 150), "Revenue was $120 million in 2022 and $150 million in 2023, showing strong growth.", fontsize=10)
p2 = pdf.new_page()
p2.insert_text((72, 80), "Invoice", fontsize=20)
p2.insert_text((72, 110), "Vendor: Globex Ltd", fontsize=11)
p2.insert_text((72, 130), "Invoice No: INV-2041", fontsize=11)
p2.insert_text((72, 150), "Invoice Date: 2024-03-05", fontsize=11)
p2.insert_text((72, 170), "Subtotal: $100.00", fontsize=11)
p2.insert_text((72, 190), "Tax: $10.00", fontsize=11)
p2.insert_text((72, 210), "Total: $110.00", fontsize=11)
p3 = pdf.new_page()
p3.insert_text((72, 60), "Revenue by year", fontsize=14)
for i, h in enumerate([40, 60, 90, 120, 150]):
    p3.draw_rect(pymupdf.Rect(100 + i * 50, 300 - h, 130 + i * 50, 300), fill=(0.2, 0.4, 0.9))
    p3.insert_text((100 + i * 50, 315), str(2019 + i), fontsize=8)
p3.draw_line((90, 300), (370, 300))
p3.insert_text((72, 340), "Figure 1: Revenue grew every year.", fontsize=9)
data = pdf.tobytes()

c = TestClient(app)
r = c.post("/api/auth/signup", json={"email": "smoke@example.com", "password": "Tangerine Staircase 42", "name": "Smoke Test"},
           headers={"X-Requested-With": "docmind"})
assert r.status_code == 200, r.text
c.headers["X-CSRF-Token"] = r.json()["csrf"]
m = c.post("/api/documents", files={"file": ("t.pdf", data, "application/pdf")}).json()
while c.get(f"/api/documents/{m['id']}").json()["status"] == "processing":
    time.sleep(0.3)
print(c.get(f"/api/documents/{m['id']}").json())
print(c.post("/api/ask", json={"question": "What was the revenue in 2023?", "doc_ids": [m["id"]]}).json())
print(c.post("/api/ask", json={"question": "Who is the CEO of the moon base?", "doc_ids": [m["id"]]}).json()["answer"])
print(c.post("/api/extract", json={"doc_id": m["id"], "pages": [2]}).json())
print(c.get("/api/status").json())
print(c.get(f"/api/documents/{m['id']}/overview").json())
v = c.get(f"/api/documents/{m['id']}/visuals").json()
print("visuals:", v)
print(c.post(f"/api/documents/{m['id']}/visuals/3/0/analyze").json())
print(c.post("/api/compare/ask", json={"a": m["id"], "b": m["id"], "question": "What differs on revenue?"}).json()["answer"])
c.delete(f"/api/documents/{m['id']}")
