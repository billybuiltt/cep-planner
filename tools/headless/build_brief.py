"""Build the TRUCK A: MY DAY brief without a browser click (used by the scheduled task).

Usage:
  python3 tools/headless/build_brief.py --prelist P.pdf [--unresolved U.xlsx] [--orders O.xlsx]
      --out brief.html [--pdf brief.pdf] [--note "text for a banner"]...

Reads the prelist PDF the same way the app does (text rows grouped by height, left to right),
turns the Excel files into the rows SheetJS would give the app (dates as Excel serial numbers),
then runs the real app code from index.html (tools/headless/run_app.mjs).
Needs: pdftotext (poppler), openpyxl, node; playwright only for --pdf.
"""
import argparse, datetime, html, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
EPOCH = datetime.datetime(1899, 12, 30)

def prelist_pages(pdf):
    out = subprocess.run(["pdftotext", "-bbox", pdf, "-"], capture_output=True, text=True, check=True).stdout
    pages = []
    for page in re.split(r"<page ", out)[1:]:
        rows = []
        for m in re.finditer(r'<word xMin="([\d.]+)" yMin="[\d.]+" xMax="[\d.]+" yMax="([\d.]+)">(.*?)</word>', page):
            x, y, w = float(m.group(1)), float(m.group(2)), html.unescape(m.group(3))
            r = next((r for r in rows if abs(r["y"] - y) < 3), None)  # same tolerance as pdfPages()
            if r is None:
                r = {"y": y, "items": []}; rows.append(r)
            r["items"].append((x, w))
        rows.sort(key=lambda r: r["y"])
        pages.append("\n".join(" ".join(w for _, w in sorted(r["items"])) for r in rows))
    return pages

def cell(v):
    if isinstance(v, datetime.datetime):
        return (v - EPOCH).total_seconds() / 86400
    if isinstance(v, datetime.date):
        return (datetime.datetime(v.year, v.month, v.day) - EPOCH).days
    return "" if v is None else v

def sheets(xlsx):
    import openpyxl, warnings
    warnings.simplefilter("ignore")
    wb = openpyxl.load_workbook(xlsx, read_only=True, data_only=True)
    return {ws.title: [[cell(c) for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}

def main():
    a = argparse.ArgumentParser()
    a.add_argument("--prelist", required=True); a.add_argument("--unresolved"); a.add_argument("--orders")
    a.add_argument("--out", required=True); a.add_argument("--pdf"); a.add_argument("--note", action="append", default=[])
    o = a.parse_args()
    work = {"pages": prelist_pages(o.prelist),
            "unresolved": sheets(o.unresolved) if o.unresolved else None,
            "orders": {"name": os.path.basename(o.orders), "sheets": sheets(o.orders)} if o.orders else None,
            "pulledAt": datetime.datetime.now().strftime("%a %m/%d %I:%M %p"), "notes": o.note}
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(work, f); wp = f.name
    r = subprocess.run(["node", os.path.join(HERE, "run_app.mjs"), wp, o.out], capture_output=True, text=True)
    os.unlink(wp)
    if r.returncode:
        sys.exit(r.stderr)
    print(r.stdout.strip())
    if o.pdf:
        js = ("const {chromium}=await import(process.argv[1]);const b=await chromium.launch();const p=await b.newPage();"
              "await p.goto('file://'+process.argv[2]);await p.pdf({path:process.argv[3],format:'Letter',printBackground:true,"
              "margin:{top:'0.4in',bottom:'0.4in',left:'0.4in',right:'0.4in'}});await b.close();")
        pw = os.environ.get("PLAYWRIGHT_MJS", "/opt/node22/lib/node_modules/playwright/index.mjs")
        subprocess.run(["node", "--input-type=module", "-e", js, pw, os.path.abspath(o.out), os.path.abspath(o.pdf)], check=True)

if __name__ == "__main__":
    main()
