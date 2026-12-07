#!/usr/bin/env python3
"""Build a daily log as Word (.docx) on the layout of the Highlawn Pavilion and Wallington daily logs.

Usage: python3 build_daily_log.py log.json "Daily Log - <Job> - MM.DD.YYYY.docx"
Then:  soffice --headless --convert-to pdf --outdir <dir> "<file>.docx"

log.json (every key optional except job and date_long):
{
  "job": "Highlawn Pavilion",
  "date_long": "Friday, December 4, 2026",
  "company": {"name": "", "slogan": "", "address": "", "tel": "", "fax": "", "email": "", "web": "", "color": "#5b9bd5", "logo": "/path/logo.png"},
  "project": [["Project", "..."], ["Job number", "..."], ["Address", "..."], ["Owner", "..."],
              ["General contractor", "... · Superintendent: ..."], ["Architect / engineer", "..."], ["Scope", "..."], ["Prepared by", "..."]],
  "weather": [["Conditions", "..."], ["Temperature (high / low)", "..."], ["Precipitation / wind", "..."], ["Weather delays or impacts", "None"]],
  "weather_source": "Source: National Weather Service, station ...",
  "crew": [["Company", "Trade", "Headcount / Hours"], ...rows without the header...],
  "sections": [{"title": "EQUIPMENT ON SITE", "bullets": ["..."]}, ...],      # in log order, before the photos
  "photos": [{"path": "/mnt/session/uploads/job/IMG_1.jpg", "caption": "Storage room foundation"}],
  "after_photos": [{"title": "ADDITIONAL NOTES", "bullets": ["None"]}],
  "prepared_by": "Name, Company",
  "signature_date": "12/04/2026",
  "supplementary": {"title": "SUPPLEMENTARY SHEET – RFIs, PCOs & Bulletins – as of 12/4/2026",
                    "subtitle": "<Job> – Job <number>",
                    "tables": [{"title": "OPEN RFIs", "rows": [["RFI #10", "Description", "OPEN – submitted 12/1"]]}],
                    "sources": "Sources: ..."}
}
"""
import json
import sys
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

BLUE = RGBColor(0x1F, 0x47, 0x7B)
RULE = "9DC3E6"      # light-blue rule under headings
LABEL_FILL = "EAF1FB"  # label column / table header fill
FONT = "Calibri"


def set_font(run, size=10.5, bold=False, italic=False, color=None):
    run.font.name = FONT
    run._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    run.font.size = Pt(size)
    run.bold = bold
    run.italic = italic
    if color is not None:
        run.font.color.rgb = color


def para_border(p, side="bottom", color=None, size=8):
    color = color or RULE
    pPr = p._p.get_or_add_pPr()
    bdr = pPr.find(qn("w:pBdr"))
    if bdr is None:
        bdr = OxmlElement("w:pBdr")
        pPr.append(bdr)
    el = OxmlElement(f"w:{side}")
    el.set(qn("w:val"), "single")
    el.set(qn("w:sz"), str(size))
    el.set(qn("w:space"), "1")
    el.set(qn("w:color"), color)
    bdr.append(el)


def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    s = OxmlElement("w:shd")
    s.set(qn("w:val"), "clear")
    s.set(qn("w:color"), "auto")
    s.set(qn("w:fill"), fill)
    tcPr.append(s)


def no_borders(table):
    tblPr = table._tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{side}")
        e.set(qn("w:val"), "nil")
        b.append(e)
    tblPr.append(b)


def keep_rows_together(table):
    # Rows never split across pages, and every row keeps with the next so a short table stays on one page.
    for row in table.rows:
        trPr = row._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        trPr.append(cs)
    for row in table.rows[:-1]:
        for cell in row.cells:
            for p in cell.paragraphs:
                p.paragraph_format.keep_with_next = True


def widths(table, inches):
    # LibreOffice and Word both read tblGrid, so set it as well as each cell's width.
    table.autofit = False
    grid_el = table._tbl.tblGrid
    for gc, w in zip(grid_el.findall(qn("w:gridCol")), inches):
        gc.set(qn("w:w"), str(int(w * 1440)))
    for r in table.rows:
        for c, w in zip(r.cells, inches):
            c.width = Inches(w)


def cell_text(cell, text, bold=False, size=10, color=None, align=None):
    cell.text = ""
    lines = str(text if text is not None else "").split("\n")
    p = cell.paragraphs[0]
    for i, line in enumerate(lines):
        if i:
            p = cell.add_paragraph()
        p.paragraph_format.space_after = Pt(1)
        p.paragraph_format.space_before = Pt(1)
        if align:
            p.alignment = align
        set_font(p.add_run(line), size=size, bold=bold, color=color)


def heading(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.keep_with_next = True
    set_font(p.add_run(text.upper()), size=11.5, bold=True, color=BLUE)
    para_border(p)
    return p


def bullets(doc, items):
    items = [i for i in (items or []) if str(i).strip()] or ["None"]
    for it in items:
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Inches(0.25)
        p.paragraph_format.first_line_indent = Inches(-0.18)
        p.paragraph_format.space_after = Pt(1)
        set_font(p.add_run("•  " + str(it)), size=10.5)


def two_col(doc, rows):
    t = doc.add_table(rows=0, cols=2)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for label, value in rows:
        r = t.add_row().cells
        cell_text(r[0], label, bold=True, color=BLUE)
        shade(r[0], LABEL_FILL)
        cell_text(r[1], value)
    widths(t, [1.9, 5.1])
    keep_rows_together(t)
    return t


def grid(doc, header, rows, col_w):
    t = doc.add_table(rows=1, cols=len(header))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(header):
        cell_text(t.rows[0].cells[i], h, bold=True, color=BLUE)
        shade(t.rows[0].cells[i], LABEL_FILL)
    # Repeat the header row if a long table runs onto a second page.
    trPr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    trPr.append(th)
    for row in rows or [["—"] + ["None"] + [""] * (len(header) - 2)]:
        cells = t.add_row().cells
        for i in range(len(header)):
            cell_text(cells[i], row[i] if i < len(row) else "")
    widths(t, col_w)
    keep_rows_together(t)
    return t


def letterhead(doc, c):
    # The user's brand colour (company template) for the rules and the footer line; Daskal's light blue otherwise.
    global RULE
    col = str(c.get("color") or "").lstrip("#")
    if len(col) == 6 and all(ch in "0123456789abcdefABCDEF" for ch in col):
        RULE = col.upper()
    sec = doc.sections[0]
    sec.top_margin = Inches(0.6)
    sec.bottom_margin = Inches(0.6)
    sec.left_margin = sec.right_margin = Inches(0.75)
    sec.header_distance = Inches(0.3)
    sec.footer_distance = Inches(0.3)
    hdr = sec.header
    hdr.is_linked_to_previous = False
    hp = hdr.paragraphs[0]
    logo = c.get("logo")
    name, slogan, addr = c.get("name", ""), c.get("slogan", ""), c.get("address", "")
    if logo or name or slogan or addr:
        t = hdr.add_table(rows=1, cols=2, width=Inches(7))
        no_borders(t)
        left, right = t.rows[0].cells
        widths(t, [2.2, 4.8])
        lp = left.paragraphs[0]
        if logo and Path(logo).exists():
            lp.add_run().add_picture(str(logo), height=Inches(0.75))
        elif name:
            set_font(lp.add_run(name), size=14, bold=True, color=BLUE)
        rp = right.paragraphs[0]
        rp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        if logo and name:
            set_font(rp.add_run(name), size=11, bold=True, color=BLUE)
            rp = right.add_paragraph()
            rp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        if slogan:
            # The slogan sits between two rules, like the Daskal letterhead.
            set_font(rp.add_run(slogan.upper()), size=10, italic=True, bold=True, color=BLUE)
            para_border(rp, "top", "1F477B", 6)
            para_border(rp, "bottom", "1F477B", 6)
            rp = right.add_paragraph()
            rp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        if addr:
            set_font(rp.add_run(addr), size=9.5)
        # Drop the empty first paragraph's height.
        hp.paragraph_format.space_after = Pt(0)
        hp._p.getparent().remove(hp._p)
    contact = []
    if c.get("tel"):
        contact.append("TEL: " + c["tel"])
    if c.get("fax"):
        contact.append("FAX: " + c["fax"])
    if c.get("email"):
        contact.append("email: " + c["email"])
    if c.get("web"):
        contact.append(c["web"])
    if contact:
        fp = sec.footer.paragraphs[0]
        fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        para_border(fp, "top", RULE, 6)
        set_font(fp.add_run("  ".join(contact)), size=9, color=RGBColor.from_string(RULE) if RULE != "9DC3E6" else RGBColor(0x2E, 0x75, 0xB6))


def photo_grid(doc, photos):
    if not photos:
        bullets(doc, ["None"])
        return
    try:
        from PIL import Image, ImageOps
    except ImportError:
        Image = None
    tmp = Path("/tmp/dl_photos")
    tmp.mkdir(exist_ok=True)
    per_row = 2
    t = doc.add_table(rows=0, cols=per_row)
    no_borders(t)
    widths(t, [3.5, 3.5])
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i in range(0, len(photos), per_row):
        pic_cells = t.add_row().cells
        cap_cells = t.add_row().cells
        for j, ph in enumerate(photos[i:i + per_row]):
            path = Path(ph.get("path", ""))
            p = pic_cells[j].paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            if path.exists():
                src = path
                if Image is not None:
                    try:
                        im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
                        im.thumbnail((1400, 1400))
                        src = tmp / f"p{i + j}.jpg"
                        im.save(src, quality=85)
                        w, h = im.size
                    except Exception:
                        w, h = 4, 3
                else:
                    w, h = 4, 3
                # Fit in a 3.3 in x 2.5 in box.
                if w / h > 3.3 / 2.5:
                    p.add_run().add_picture(str(src), width=Inches(3.3))
                else:
                    p.add_run().add_picture(str(src), height=Inches(2.5))
            cap = f"{i + j + 1}. {ph.get('caption', '')}".strip()
            cell_text(cap_cells[j], cap, size=9.5, align=WD_ALIGN_PARAGRAPH.CENTER)
            pic_cells[j].paragraphs[0].paragraph_format.keep_with_next = True
        for r in (t.rows[-2], t.rows[-1]):
            trPr = r._tr.get_or_add_trPr()
            trPr.append(OxmlElement("w:cantSplit"))


def build(d, out):
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = FONT
    st.font.size = Pt(10.5)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    letterhead(doc, d.get("company") or {})

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(0)
    set_font(p.add_run("DAILY LOG"), size=20, bold=True, color=BLUE)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(p.add_run(d.get("date_long", "")), size=12)

    heading(doc, "Project information")
    two_col(doc, d.get("project") or [["Project", d.get("job", "")]])
    heading(doc, "Weather")
    two_col(doc, d.get("weather") or [])
    if d.get("weather_source"):
        p = doc.add_paragraph()
        set_font(p.add_run(d["weather_source"]), size=8.5, italic=True)

    heading(doc, "Crew on site")
    grid(doc, ["Company", "Trade", "Headcount / Hours"], d.get("crew") or [], [2.6, 2.0, 2.4])

    for s in d.get("sections") or []:
        heading(doc, s.get("title", ""))
        bullets(doc, s.get("bullets"))

    heading(doc, "Site photos")
    photo_grid(doc, d.get("photos") or [])

    for s in d.get("after_photos") or []:
        heading(doc, s.get("title", ""))
        bullets(doc, s.get("bullets"))

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.keep_with_next = True
    set_font(p.add_run("Prepared by: " + d.get("prepared_by", "")), size=10.5, bold=True)
    p = doc.add_paragraph()
    set_font(p.add_run("Signature: ______________________________          Date: " + (d.get("signature_date") or "____________________")), size=10.5)

    sup = d.get("supplementary")
    if sup:
        doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(0)
        set_font(p.add_run(sup.get("title", "SUPPLEMENTARY SHEET")), size=14, bold=True, color=BLUE)
        if sup.get("subtitle"):
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            set_font(p.add_run(sup["subtitle"]), size=10.5, italic=True)
        for tb in sup.get("tables") or []:
            heading(doc, tb.get("title", ""))
            grid(doc, ["No.", "Description", "Status / Notes"], tb.get("rows") or [], [1.1, 3.0, 2.9])
        if sup.get("sources"):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(8)
            set_font(p.add_run(sup["sources"]), size=8.5, italic=True)

    doc.save(out)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    build(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")), sys.argv[2])
    print("saved", sys.argv[2])
