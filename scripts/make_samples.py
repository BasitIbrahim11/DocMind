#!/usr/bin/env python3
"""Generates realistic sample documents into samples/: a text+table+chart annual report, a revised version of it
(for Compare), and a scanned invoice image with no text layer (for OCR).   python scripts/make_samples.py"""
from pathlib import Path

import pymupdf

OUT = Path(__file__).resolve().parent.parent / "samples"
OUT.mkdir(exist_ok=True)


def report(path: Path, year: int, revenue: list[int], regions: dict[str, list[int]], extra: str):
    d = pymupdf.open()
    p = d.new_page()
    p.insert_text((60, 70), f"Northwind Energy - Annual Report {year}", fontsize=20)
    p.insert_text((60, 110), "Company Overview", fontsize=15)
    body = [
        "Northwind Energy was founded on March 3, 2015 in Lisbon, Portugal and builds utility-scale solar farms.",
        f"In {year} the company operated 14 solar sites across Europe and employed 1,250 people.",
        f"Annual revenue reached ${revenue[-1]} million, compared with ${revenue[-2]} million in {year - 1}.",
        extra,
        f"The board will meet on November 20, {year} to approve the {year + 1} budget.",
    ]
    for i, line in enumerate(body):
        p.insert_text((60, 140 + i * 20), line, fontsize=10)
    p.insert_text((60, 270), "Risks", fontsize=15)
    p.insert_text((60, 295), "Supply chain delays for solar panels remain the main operational risk.", fontsize=10)

    p = d.new_page()
    p.insert_text((60, 70), "Quarterly Revenue by Region (USD millions)", fontsize=15)
    cols = ["Region", "Q1", "Q2", "Q3", "Q4"]
    x0, y0, cw, rh = 60, 100, 90, 28
    for r in range(len(regions) + 2):
        p.draw_line((x0, y0 + r * rh), (x0 + cw * len(cols), y0 + r * rh))
    for c in range(len(cols) + 1):
        p.draw_line((x0 + c * cw, y0), (x0 + c * cw, y0 + rh * (len(regions) + 1)))
    for c, name in enumerate(cols):
        p.insert_text((x0 + c * cw + 8, y0 + 19), name, fontsize=10)
    for r, (region, vals) in enumerate(regions.items(), start=1):
        for c, cell in enumerate([region] + [str(v) for v in vals]):
            p.insert_text((x0 + c * cw + 8, y0 + r * rh + 19), cell, fontsize=10)
    p.insert_text((60, y0 + rh * (len(regions) + 1) + 30), "Table 1: Revenue is recognised when energy is delivered to the grid.", fontsize=9)

    p = d.new_page()
    p.insert_text((60, 70), "Revenue Trend", fontsize=15)
    base_y, scale = 330, 1.6
    for i, v in enumerate(revenue):
        h = v * scale / 1.0
        p.draw_rect(pymupdf.Rect(100 + i * 70, base_y - h, 140 + i * 70, base_y), fill=(0.18, 0.4, 0.9))
        p.insert_text((104 + i * 70, base_y - h - 6), str(v), fontsize=9)
        p.insert_text((104 + i * 70, base_y + 14), str(year - len(revenue) + 1 + i), fontsize=9)
    p.draw_line((90, base_y), (100 + len(revenue) * 70, base_y))
    p.draw_line((90, base_y), (90, base_y - 170))
    p.insert_text((60, base_y + 50), f"Figure 1: Annual revenue in USD millions, {year - len(revenue) + 1}-{year}.", fontsize=9)
    d.save(path)
    d.close()


report(OUT / "annual_report_2023.pdf", 2023, [62, 71, 84, 97, 120],
       {"Europe": [18, 21, 25, 26], "Americas": [9, 10, 11, 13], "Asia": [4, 5, 6, 7]},
       "The supply contract with SolarTech was signed on 15/06/2022 and runs for five years.")
report(OUT / "annual_report_2024.pdf", 2024, [71, 84, 97, 120, 150],
       {"Europe": [24, 27, 31, 33], "Americas": [12, 13, 15, 16], "Asia": [6, 7, 8, 10]},
       "The supply contract with SolarTech was extended on 10/01/2024 for three additional years.")

# scanned invoice: render a text invoice to pixels, then keep only the image (no text layer)
src = pymupdf.open()
p = src.new_page(width=595, height=500)
lines = [("INVOICE", 24), ("Globex Ltd - 12 Harbour Road, Rotterdam", 11), ("Invoice No: INV-2041", 12), ("Invoice Date: 2024-03-05", 12),
         ("Due Date: 2024-04-04", 12), ("", 10), ("Item                         Qty    Unit    Amount", 11),
         ("Solar panel mount kit         10    8.00     80.00", 11), ("Installation service            1   20.00     20.00", 11),
         ("", 10), ("Subtotal: $100.00", 12), ("Tax (10%): $10.00", 12), ("Total Due: $110.00", 14)]
y = 60
for text, size in lines:
    p.insert_text((50, y), text, fontsize=size, fontname="cour" if "Qty" in text or "kit" in text or "service" in text else "helv")
    y += size + 12
pix = p.get_pixmap(dpi=150)
pix.save(OUT / "invoice_scan.png")
print("wrote", *sorted(f.name for f in OUT.iterdir()))
