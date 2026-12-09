"""Build FAKE sample files for trying the app by hand in a browser.

Usage: python3 tests/tools/make_sample_files.py
Writes tests/fixtures/prelist-sample.pdf and tests/fixtures/unresolved-sample.xlsx
from the text/JSON fixtures. Needs reportlab and openpyxl. All data is invented.
"""
import json, pathlib
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from openpyxl import Workbook

fx = pathlib.Path(__file__).resolve().parent.parent / "fixtures"

# PDF: one text line per row so pdf.js groups it the way the app expects.
text = [l for l in (fx / "prelist-sample.txt").read_text().splitlines() if not l.startswith("#")]
pages = "\n".join(text).split("=== PAGE ===")[1:]
c = canvas.Canvas(str(fx / "prelist-sample.pdf"), pagesize=letter)
c.setTitle("FAKE prelist sample"); c.setFont("Helvetica", 10)
for p in pages:
    y = 750
    for line in p.strip().splitlines():
        c.drawString(40, y, line); y -= 14
    c.showPage(); c.setFont("Helvetica", 10)
c.save()

# Excel: List and PPD sheets from the JSON fixture.
book = json.loads((fx / "unresolved-sample.json").read_text())
wb = Workbook(); wb.remove(wb.active)
for name, rows in book.items():
    if name.startswith("_"): continue
    ws = wb.create_sheet(name)
    for r in rows: ws.append(r)
wb.save(fx / "unresolved-sample.xlsx")
print("wrote", fx / "prelist-sample.pdf", "and", fx / "unresolved-sample.xlsx")
