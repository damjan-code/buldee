#!/usr/bin/env python3
"""Build a daily log as Word (.docx) on Damjan's blank Daily Log template (5 pages):
  page 1  letterhead, DAILY LOG, Date / Report No., PROJECT INFORMATION, WEATHER, CREW ON SITE (+ TOTAL)
  page 2  EQUIPMENT ON SITE, WORK PERFORMED TODAY, DELIVERIES / MATERIALS RECEIVED, INSPECTIONS / VISITORS
  page 3  SAFETY INCIDENTS / TOOLBOX TALKS, DELAYS, ISSUES OR PROBLEMS, RFIs / CHANGE ORDERS / OWNER DIRECTIVES (TODAY ONLY),
          WORK PLANNED FOR TOMORROW
  page 4  PHOTOS / ATTACHMENTS (three to a row with captions), ADDITIONAL NOTES, PREPARED BY
  page 5  SUPPLEMENTARY SHEET: OPEN RFIs, OPEN PCOs, OPEN BULLETINS, Sources
Every page carries the user's own letterhead (logo, slogan between rules, address) and contact footer. With no company
details the letterhead is left empty: no company's details are built in.

Usage: python3 build_daily_log.py log.json "Daily Log - <Job> - MM.DD.YYYY.docx"   (only an output name: a blank template)
Then:  soffice --headless --convert-to pdf --outdir <dir> "<file>.docx"

log.json (every key optional):
{
  "company": {"name": "", "slogan": "", "address": "", "tel": "", "fax": "", "email": "", "web": "", "color": "#5b9bd5", "logo": "/path/logo.png"},
  "date": "12/04/2026", "report_no": "",
  "project": {"name": "", "number": "", "address": "", "owner": "", "gc_super": "", "architect": "", "scope": "", "date": "", "prepared_by": ""},
  "weather": {"conditions": "", "temperature": "", "precip_wind": "", "delays": ""},
  "weather_source": "Source: National Weather Service ...",
  "crew": [["Company", "Trade", "Headcount", "Hours"], ...], "crew_total": ["", "", "12", "96"],
  "equipment": [["Equipment", "Company / owner", "Notes"], ...],
  "work": ["line", ...],
  "deliveries": [["Material", "Supplier", "Qty / notes"], ...],
  "inspections": [["Name", "Company / agency", "Purpose / result"], ...],
  "safety": {"incident": false, "toolbox": "topic", "lines": ["line", ...]},
  "delays": ["line", ...],
  "rfis": [["No.", "Type", "Description", "Status"], ...],
  "tomorrow": ["line", ...],
  "photos": [{"path": "/mnt/session/uploads/job/IMG_1.jpg", "caption": "..."}],
  "notes": ["line", ...],
  "prepared": {"name": "", "date": "", "title": ""},
  "supplementary": {"as_of": "12/04/2026", "rfis": [[no, desc, status]], "pcos": [...], "bulletins": [...], "sources": "..."}
}
"""
import json
import sys
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ROW_HEIGHT_RULE
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

FONT = "Calibri"
NAVY = RGBColor(0x1F, 0x4E, 0x79)      # headings, title, address
ACCENT = "8EAADB"                       # rules under headings and around the slogan
SOFT = RGBColor(0x5B, 0x9B, 0xD5)       # slogan and footer text
LABEL = "DCE6F1"                        # label column / table header fill
TOTAL = "F2F2F2"
GRID = "A6A6A6"
W = 7.0                                 # text width, inches


def font(run, size=10, bold=False, italic=False, color=None):
    run.font.name = FONT
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), FONT)
    run.font.size = Pt(size)
    run.bold, run.italic = bold, italic
    if color is not None:
        run.font.color.rgb = color


def pborder(p, side, color, size=6):
    ppr = p._p.get_or_add_pPr()
    b = ppr.find(qn("w:pBdr"))
    if b is None:
        b = OxmlElement("w:pBdr")
        ppr.append(b)
    e = OxmlElement(f"w:{side}")
    for k, v in (("val", "single"), ("sz", str(size)), ("space", "4"), ("color", color)):
        e.set(qn(f"w:{k}"), v)
    b.append(e)


def shade(cell, fill):
    pr = cell._tc.get_or_add_tcPr()
    s = OxmlElement("w:shd")
    s.set(qn("w:val"), "clear"); s.set(qn("w:color"), "auto"); s.set(qn("w:fill"), fill)
    pr.append(s)


def borders(table, color=GRID, none=False):
    b = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{side}")
        if none:
            e.set(qn("w:val"), "nil")
        else:
            e.set(qn("w:val"), "single"); e.set(qn("w:sz"), "4"); e.set(qn("w:color"), color)
        b.append(e)
    table._tbl.tblPr.append(b)


def widths(table, inches):
    table.autofit = False
    for gc, w in zip(table._tbl.tblGrid.findall(qn("w:gridCol")), inches):
        gc.set(qn("w:w"), str(int(w * 1440)))
    for r in table.rows:
        for c, w in zip(r.cells, inches):
            c.width = Inches(w)


def tight(p, before=1, after=1):
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)


def put(cell, text, bold=False, size=9.5, color=None, italic=False, align=None):
    cell.text = ""
    p = cell.paragraphs[0]
    for i, line in enumerate(str("" if text is None else text).split("\n")):
        if i:
            p = cell.add_paragraph()
        tight(p)
        if align is not None:
            p.alignment = align
        font(p.add_run(line), size=size, bold=bold, italic=italic, color=color)


def row_setup(row, height=None):
    row._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
    if height:
        row.height = Inches(height)
        row.height_rule = WD_ROW_HEIGHT_RULE.AT_LEAST


def keep_together(table):
    for row in table.rows[:-1]:
        for c in row.cells:
            for p in c.paragraphs:
                p.paragraph_format.keep_with_next = True


def heading(doc, text):
    p = doc.add_paragraph()
    tight(p, 10, 3)
    p.paragraph_format.keep_with_next = True
    font(p.add_run(text), size=10.5, bold=True, color=NAVY)
    pborder(p, "bottom", ACCENT, 6)


def page_break(doc):
    p = doc.add_paragraph()
    tight(p, 0, 0)
    p.add_run().add_break(WD_BREAK.PAGE)


def letterhead(doc, c):
    """Logo top-left, slogan between two rules top-right, address under it; contact line in the footer.
    All of it comes from the user's company template; nothing is built in."""
    global ACCENT, SOFT
    col = str(c.get("color") or "").lstrip("#")
    if len(col) == 6 and all(ch in "0123456789abcdefABCDEF" for ch in col):
        ACCENT = col.upper()
        SOFT = RGBColor.from_string(col.upper())
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Inches(8.5), Inches(11)
    sec.left_margin = sec.right_margin = Inches(0.75)
    sec.top_margin, sec.bottom_margin = Inches(1.55), Inches(0.9)
    sec.header_distance, sec.footer_distance = Inches(0.4), Inches(0.4)

    hdr = sec.header
    t = hdr.add_table(rows=1, cols=2, width=Inches(W))
    borders(t, none=True)
    widths(t, [2.6, 4.4])
    left, right = t.rows[0].cells
    lp = left.paragraphs[0]
    tight(lp, 0, 0)
    logo = c.get("logo")
    if logo and Path(logo).exists():
        lp.add_run().add_picture(str(logo), height=Inches(0.85))
    elif c.get("name"):
        font(lp.add_run(c["name"]), size=15, bold=True, color=NAVY)
    rp = right.paragraphs[0]
    tight(rp, 0, 0)
    rp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    rp.paragraph_format.left_indent = Inches(1.0)
    if logo and c.get("name"):
        font(rp.add_run(c["name"]), size=10.5, bold=True, color=NAVY)
        rp = right.add_paragraph(); tight(rp, 2, 0)
        rp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        rp.paragraph_format.left_indent = Inches(1.0)
    # The slogan sits between two thin rules, as on the template; the rules stay even when there is no slogan.
    font(rp.add_run(str(c.get("slogan") or "").upper() or " "), size=11.5, italic=True, color=SOFT)
    pborder(rp, "top", ACCENT, 4)
    pborder(rp, "bottom", ACCENT, 4)
    ap = right.add_paragraph(); tight(ap, 8, 0)
    font(ap.add_run(c.get("address") or ""), size=10, color=NAVY)
    hdr.paragraphs[0]._p.getparent().remove(hdr.paragraphs[0]._p)

    parts = []
    if c.get("tel"): parts.append("TEL: " + c["tel"])
    if c.get("fax"): parts.append("FAX: " + c["fax"])
    if c.get("email"): parts.append("email: " + c["email"])
    if c.get("web"): parts.append(c["web"])
    fp = sec.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(fp.add_run("   ".join(parts)), size=10, color=SOFT)


def label_table(doc, rows, label_w=1.95):
    t = doc.add_table(rows=0, cols=2)
    borders(t)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for label, value in rows:
        r = t.add_row()
        row_setup(r, 0.27)
        put(r.cells[0], label, bold=True)
        shade(r.cells[0], LABEL)
        put(r.cells[1], value)
    widths(t, [label_w, W - label_w])
    keep_together(t)


def grid(doc, header, rows, col_w, min_rows, total=None, height=0.25):
    t = doc.add_table(rows=1, cols=len(header))
    borders(t)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(header):
        put(t.rows[0].cells[i], h, bold=True)
        shade(t.rows[0].cells[i], LABEL)
    t.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
    rows = [list(r) for r in (rows or [])]
    rows += [[""] * len(header)] * max(0, min_rows - len(rows))
    for row in rows:
        r = t.add_row()
        row_setup(r, height)
        for i in range(len(header)):
            put(r.cells[i], row[i] if i < len(row) else "")
    if total is not None:
        r = t.add_row()
        row_setup(r, height)
        for i in range(len(header)):
            put(r.cells[i], "TOTAL" if i == 0 else (total[i] if i < len(total) else ""), bold=True)
            shade(r.cells[i], TOTAL)
    widths(t, col_w)
    keep_together(t)


def lines_box(doc, lines, min_rows):
    lines = [str(x) for x in (lines or []) if str(x).strip()]
    t = doc.add_table(rows=0, cols=1)
    borders(t)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i in range(max(min_rows, len(lines))):
        r = t.add_row()
        row_setup(r, 0.25)
        put(r.cells[0], (("•  " if len(lines) > 1 else "") + lines[i]) if i < len(lines) else "")
    widths(t, [W])
    keep_together(t)


def box(on):
    return "☒" if on else "☐"


def photos_block(doc, photos):
    try:
        from PIL import Image, ImageOps
    except ImportError:
        Image = None
    tmp = Path("/tmp/dl_photos"); tmp.mkdir(exist_ok=True)
    photos = photos or []
    slots = max(3, -(-len(photos) // 3) * 3)
    t = doc.add_table(rows=0, cols=3)
    borders(t)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for start in range(0, slots, 3):
        pics, caps = t.add_row(), t.add_row()
        row_setup(pics, 1.75); row_setup(caps, 0.25)
        for j in range(3):
            k = start + j
            ph = photos[k] if k < len(photos) else None
            p = pics.cells[j].paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            tight(p, 3, 3)
            p.paragraph_format.keep_with_next = True
            if ph and Path(ph.get("path", "")).exists():
                src, w, h = Path(ph["path"]), 4, 3
                if Image is not None:
                    try:
                        im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
                        im.thumbnail((1200, 1200))
                        src = tmp / f"p{k}.jpg"; im.save(src, quality=85); w, h = im.size
                    except Exception:
                        pass
                if w / h > 2.2 / 1.65:
                    p.add_run().add_picture(str(src), width=Inches(2.2))
                else:
                    p.add_run().add_picture(str(src), height=Inches(1.65))
            put(caps.cells[j], ("Caption: " + ph.get("caption", "")) if ph else "Caption:", size=8.5, color=RGBColor(0x59, 0x59, 0x59))
    widths(t, [W / 3] * 3)


def build(d, out):
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name, st.font.size = FONT, Pt(10)
    st.element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), FONT)
    st.paragraph_format.space_after = Pt(0)
    letterhead(doc, d.get("company") or {})
    pj, wx = d.get("project") or {}, d.get("weather") or {}

    # Page 1
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; tight(p, 6, 0)
    font(p.add_run("DAILY LOG"), size=18, bold=True, color=NAVY)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; tight(p, 2, 4)
    date, rep = d.get("date") or "", d.get("report_no") or ""
    font(p.add_run("Date: " + (date or "_" * 26) + "  Report No.: " + (rep or "_" * 9)), size=11)
    heading(doc, "PROJECT INFORMATION")
    label_table(doc, [["Project / job name", pj.get("name", "")], ["Job number", pj.get("number", "")],
                      ["Job address", pj.get("address", "")], ["Owner / client", pj.get("owner", "")],
                      ["General contractor / superintendent", pj.get("gc_super", "")],
                      ["Architect / engineer", pj.get("architect", "")], ["Contract / scope summary", pj.get("scope", "")],
                      ["Date", pj.get("date", "") or date], ["Prepared by", pj.get("prepared_by", "")]])
    heading(doc, "WEATHER")
    label_table(doc, [["Conditions", wx.get("conditions", "")], ["Temperature high / low (°F)", wx.get("temperature", "")],
                      ["Precipitation / wind", wx.get("precip_wind", "")], ["Weather delays / impacts", wx.get("delays", "")]])
    if d.get("weather_source"):
        p = doc.add_paragraph(); tight(p, 2, 0)
        font(p.add_run(d["weather_source"]), size=8, italic=True)
    heading(doc, "CREW ON SITE")
    grid(doc, ["Company", "Trade", "Headcount", "Hours"], d.get("crew"), [2.4, 2.25, 1.1, 1.25], 8,
         total=d.get("crew_total") or ["", "", "", ""])

    # Page 2
    page_break(doc)
    heading(doc, "EQUIPMENT ON SITE")
    grid(doc, ["Equipment", "Company / owner", "Notes"], d.get("equipment"), [2.6, 2.4, 2.0], 4)
    heading(doc, "WORK PERFORMED TODAY")
    lines_box(doc, d.get("work"), 6)
    heading(doc, "DELIVERIES / MATERIALS RECEIVED")
    grid(doc, ["Material", "Supplier", "Qty / notes"], d.get("deliveries"), [2.6, 2.4, 2.0], 4)
    heading(doc, "INSPECTIONS / VISITORS")
    grid(doc, ["Name", "Company / agency", "Purpose / result"], d.get("inspections"), [2.15, 2.1, 2.75], 4)

    # Page 3
    page_break(doc)
    sf = d.get("safety") or {}
    heading(doc, "SAFETY INCIDENTS / TOOLBOX TALKS")
    p = doc.add_paragraph(); tight(p, 0, 3)
    inc = sf.get("incident")
    font(p.add_run(f"{box(inc is False)} No incidents  {box(bool(inc))} Incident (describe below)  "
                   f"Toolbox talk topic: {sf.get('toolbox') or '_' * 30}"), size=9.5)
    lines_box(doc, sf.get("lines"), 3)
    heading(doc, "DELAYS, ISSUES OR PROBLEMS")
    lines_box(doc, d.get("delays"), 4)
    heading(doc, "RFIs / CHANGE ORDERS / OWNER DIRECTIVES (TODAY ONLY)")
    grid(doc, ["No.", "Type", "Description", "Status"], d.get("rfis"), [0.85, 1.15, 3.35, 1.65], 4)
    heading(doc, "WORK PLANNED FOR TOMORROW")
    lines_box(doc, d.get("tomorrow"), 4)

    # Page 4
    page_break(doc)
    ph = d.get("photos") or []
    heading(doc, "PHOTOS / ATTACHMENTS")
    p = doc.add_paragraph(); tight(p, 0, 3)
    font(p.add_run(f"Required whenever work was done or anyone was on site.  {box(bool(ph))} Photos attached  "
                   f"No. of photos: {len(ph) if ph else '______'}"), size=9, italic=True)
    photos_block(doc, ph)
    heading(doc, "ADDITIONAL NOTES")
    lines_box(doc, d.get("notes"), 4)
    heading(doc, "PREPARED BY")
    pr = d.get("prepared") or {}
    t = doc.add_table(rows=2, cols=4)
    borders(t)
    for r, (a, av, b, bv) in zip(t.rows, [("Name", pr.get("name", ""), "Date", pr.get("date", "")),
                                          ("Signature", "", "Title", pr.get("title", ""))]):
        row_setup(r, 0.4)
        put(r.cells[0], a, bold=True); shade(r.cells[0], LABEL); put(r.cells[1], av)
        put(r.cells[2], b, bold=True); shade(r.cells[2], LABEL); put(r.cells[3], bv)
    widths(t, [1.25, 2.5, 0.8, 2.45])
    keep_together(t)

    # Page 5
    page_break(doc)
    sp = d.get("supplementary") or {}
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; tight(p, 6, 0)
    font(p.add_run("SUPPLEMENTARY SHEET"), size=14, bold=True, color=NAVY)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; tight(p, 1, 4)
    font(p.add_run("Open RFIs, PCOs & Bulletins – as of " + (sp.get("as_of") or "_" * 20)), size=10)
    for title, key in (("OPEN RFIs", "rfis"), ("OPEN PCOs", "pcos"), ("OPEN BULLETINS", "bulletins")):
        heading(doc, title)
        grid(doc, ["No.", "Description", "Status / Notes"], sp.get(key), [1.1, 4.0, 1.9], 6 if key == "bulletins" else 8, height=0.22)
    p = doc.add_paragraph(); tight(p, 6, 0)
    font(p.add_run("Sources: " + (sp.get("sources") or "_" * 80)), size=8, italic=True)

    doc.save(out)


if __name__ == "__main__":
    if len(sys.argv) == 2:
        build({}, sys.argv[1])
    elif len(sys.argv) == 3:
        build(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")), sys.argv[2])
    else:
        sys.exit(__doc__)
    print("saved", sys.argv[-1])
