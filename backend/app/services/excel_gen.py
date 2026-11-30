"""Generate real Excel workbooks (openpyxl), CSV/TSV and basic PDF exports from sheet JSON."""
from __future__ import annotations

import datetime as dt
import io
import re
from typing import List, Optional

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


def _parse_date_safe(v: str):
    try:
        return dt.date.fromisoformat(v)
    except (ValueError, TypeError):
        return None


def _parse_time_safe(v: str):
    try:
        return dt.time.fromisoformat(v)
    except (ValueError, TypeError):
        return None


def _cell_value(cell: dict):
    """Convert sheet-JSON cell to a Python value for openpyxl."""
    t = cell.get("t", "text")
    v = cell.get("v")
    if v is None or v == "":
        return None
    if t == "formula":
        return str(v)  # openpyxl treats strings starting with '=' as formulas
    if t == "number" or t == "currency" or t == "percent":
        try:
            return float(v)
        except (TypeError, ValueError):
            return str(v)
    if t == "bool":
        return str(v).upper() == "TRUE"
    if t == "date":
        d = _parse_date_safe(str(v))
        return d if d else str(v)
    if t == "time":
        tm = _parse_time_safe(str(v))
        return tm if tm else str(v)
    if t == "datetime":
        s = str(v)
        d = _parse_date_safe(s.split(" ")[0])
        tm = _parse_time_safe(s.split(" ")[-1])
        if d and tm:
            return dt.datetime.combine(d, tm)
        return s
    return str(v)


def _hex(argb: Optional[str], default: Optional[str] = None) -> Optional[str]:
    if not argb:
        return default
    s = str(argb).lstrip("#")
    if re.fullmatch(r"[0-9a-fA-F]{6}", s):
        return f"FF{s.upper()}"
    if re.fullmatch(r"[0-9a-fA-F]{8}", s):
        return s.upper()
    return default


_BORDER_STYLES = {"thin": "thin", "medium": "medium", "thick": "thick", "double": "double", "hair": "hair"}


def _make_border(border: Optional[dict]) -> Optional[Border]:
    if not border:
        return None
    sides = {}
    for side in ("top", "bottom", "left", "right"):
        style = border.get(side)
        if style and style in _BORDER_STYLES:
            sides[side] = Side(style=_BORDER_STYLES[style], color="FF1F2937")
    if not sides:
        return None
    return Border(**sides)


def px_to_excel_width(px: float) -> float:
    chars = (px - 5.0) / 7.0
    return round(min(160.0, max(8.43, chars)), 2)


def px_to_row_height(px: float) -> float:
    return round(min(300.0, max(12.0, px * 0.75)), 1)


def _guess_header_row(sheet: dict) -> bool:
    """Freeze the first row when it looks like a header (text + bold/fill, table below)."""
    nrows, ncols = sheet.get("nrows", 0), sheet.get("ncols", 0)
    if nrows < 3 or ncols < 2:
        return False
    cells = sheet.get("cells", {})
    first = [cells.get(f"0:{c}", {}) for c in range(ncols)]
    if not any(c.get("v") for c in first):
        return False
    if any(c.get("t") in ("number", "currency", "percent", "date") and c.get("v") for c in first):
        return False
    styled = any((c.get("style") or {}).get("bold") or (c.get("style") or {}).get("bg") for c in first)
    body_has_numbers = any(
        cells.get(f"{r}:{c}", {}).get("t") in ("number", "currency", "percent")
        for r in range(1, min(4, nrows))
        for c in range(ncols)
    )
    return styled or body_has_numbers


def workbook_from_sheets(sheets: List[dict]) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    for idx, sheet in enumerate(sheets):
        ws = wb.create_sheet(title=str(sheet.get("name") or f"Sheet{idx + 1}")[:31] or f"Sheet{idx + 1}")
        nrows, ncols = sheet.get("nrows", 0), sheet.get("ncols", 0)
        cells: dict = sheet.get("cells", {})

        for key, cell in cells.items():
            try:
                r, c = map(int, key.split(":"))
            except ValueError:
                continue
            if r >= nrows or c >= ncols or r < 0 or c < 0:
                continue
            value = _cell_value(cell)
            style = cell.get("style") or {}
            target = ws.cell(row=r + 1, column=c + 1)
            if value is not None:
                target.value = value

            font_kwargs = {}
            if style.get("bold"):
                font_kwargs["bold"] = True
            if style.get("italic"):
                font_kwargs["italic"] = True
            if style.get("underline"):
                font_kwargs["underline"] = "single"
            color = _hex(style.get("color"))
            if color:
                font_kwargs["color"] = color
            if style.get("size"):
                font_kwargs["size"] = float(style["size"])
            if font_kwargs:
                target.font = Font(**font_kwargs)

            bg = _hex(style.get("bg"))
            if bg:
                target.fill = PatternFill(fill_type="solid", fgColor=bg)

            border = _make_border(style.get("border"))
            if border:
                target.border = border

            halign = style.get("halign")
            valign = style.get("valign", "center")
            if cell.get("v") and "\n" in str(cell.get("v")):
                target.alignment = Alignment(
                    horizontal=halign, vertical=valign, wrap_text=True
                )
            elif halign or valign:
                target.alignment = Alignment(horizontal=halign, vertical=valign)

            if cell.get("nf") and cell.get("t") not in ("text",):
                target.number_format = cell["nf"]

        for m in sheet.get("merges", []):
            try:
                r1, c1, r2, c2 = int(m["r1"]), int(m["c1"]), int(m["r2"]), int(m["c2"])
            except (KeyError, ValueError, TypeError):
                continue
            if r2 >= nrows or c2 >= ncols:
                continue
            ws.merge_cells(
                start_row=r1 + 1, start_column=c1 + 1, end_row=r2 + 1, end_column=c2 + 1
            )

        for j, col in enumerate(sheet.get("cols", [])[:ncols]):
            width = col.get("width")
            if width:
                ws.column_dimensions[get_column_letter(j + 1)].width = px_to_excel_width(float(width))
        for i, row in enumerate(sheet.get("rows", [])[:nrows]):
            height = row.get("height")
            if height:
                ws.row_dimensions[i + 1].height = px_to_row_height(float(height))

        if _guess_header_row(sheet) and nrows > 1:
            ws.freeze_panes = "A2"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ------------------------------------------------------------------ CSV / TSV


def _display_value(cell: dict) -> str:
    """Human-facing text (matches what the editor shows)."""
    t = cell.get("t", "text")
    v = cell.get("v")
    if v is None or v == "":
        return ""
    if t == "formula":
        return str(v)  # Excel formula kept as text in CSV
    if t == "percent":
        try:
            val = float(v) * 100
            return f"{val:g}%"
        except (TypeError, ValueError):
            return str(v)
    if t == "currency":
        nf = cell.get("nf") or ""
        m = re.match(r'"([^"]+)"', nf)
        sym = m.group(1) if m else ""
        try:
            val = float(v)
            return f"{sym}{val:,.2f}" if nf.endswith("0.00") else f"{sym}{val:,.0f}"
        except (TypeError, ValueError):
            return str(v)
    return str(v)


def table_text(sheets: List[dict], delimiter: str = ",") -> bytes:
    """CSV/TSV export. Merged cells: value on anchor, blanks elsewhere."""
    out = io.StringIO()
    for si, sheet in enumerate(sheets):
        nrows, ncols = sheet.get("nrows", 0), sheet.get("ncols", 0)
        cells = sheet.get("cells", {})
        covered = {}
        for m in sheet.get("merges", []):
            for r in range(int(m["r1"]), int(m["r2"]) + 1):
                for c in range(int(m["c1"]), int(m["c2"]) + 1):
                    covered[(r, c)] = (int(m["r1"]), int(m["c1"]))
        if si > 0:
            out.write("\n")
        if len(sheets) > 1:
            out.write(f"### Sheet: {sheet.get('name')}\n")
        for r in range(nrows):
            row_vals = []
            for c in range(ncols):
                if (r, c) in covered and covered[(r, c)] != (r, c):
                    row_vals.append("")
                    continue
                cell = cells.get(f"{r}:{c}", {})
                row_vals.append(_display_value(cell))
            if delimiter == ",":
                line = _csv_line(row_vals)
            else:
                line = delimiter.join(v.replace("\t", " ").replace("\n", " ") for v in row_vals)
            out.write(line + "\n")
    return out.getvalue().encode("utf-8-sig")


def _csv_line(vals: List[str]) -> str:
    import csv as _csv

    buf = io.StringIO()
    writer = _csv.writer(buf, lineterminator="\n")
    writer.writerow(vals)
    return buf.getvalue().rstrip("\n")


def csv_bytes(sheets: List[dict]) -> bytes:
    return table_text(sheets, delimiter=",")


def tsv_bytes(sheets: List[dict]) -> bytes:
    return table_text(sheets, delimiter="\t")


# ------------------------------------------------------------------ PDF


def pdf_bytes(sheets: List[dict], title: str = "BEY!M Export") -> bytes:
    """Render sheets as paginated PDF tables (reportlab)."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Table, TableStyle

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("BeyimTitle", parent=styles["Title"], fontSize=16, spaceAfter=10)
    cell_style = ParagraphStyle(
        "BCell", parent=styles["BodyText"], fontSize=7.5, leading=9, spaceBefore=0, spaceAfter=0
    )

    buf = io.BytesIO()
    story = []
    for si, sheet in enumerate(sheets):
        nrows, ncols = sheet.get("nrows", 0), sheet.get("ncols", 0)
        cells = sheet.get("cells", {})
        if si > 0:
            story.append(PageBreak())
        story.append(Paragraph(f"{title} — {sheet.get('name', f'Sheet {si + 1}')}", title_style))
        covered = {}
        spans = []
        for m in sheet.get("merges", []):
            r1, c1, r2, c2 = int(m["r1"]), int(m["c1"]), int(m["r2"]), int(m["c2"])
            spans.append((c1, r1, c2 - c1 + 1, r2 - r1 + 1))
            for r in range(r1, r2 + 1):
                for c in range(c1, c2 + 1):
                    covered[(r, c)] = (r1, c1)

        data = []
        for r in range(nrows):
            row = []
            for c in range(ncols):
                if (r, c) in covered and covered[(r, c)] != (r, c):
                    row.append("")
                    continue
                cell = cells.get(f"{r}:{c}", {})
                row.append(Paragraph(_display_value(cell).replace("\n", "<br/>"), cell_style))
            data.append(row)

        col_px = [max(40.0, float((sheet.get("cols") or [{}] * ncols)[j].get("width", 90))) if j < len(sheet.get("cols") or []) else 90.0 for j in range(ncols)]
        total_px = sum(col_px)
        page_w = landscape(A4)[0] - 72
        col_pts = [max(16.0, w / total_px * page_w) for w in col_px]

        tbl = Table(data, colWidths=col_pts, rowHeights=None)
        tbl.setStyle(
            TableStyle(
                [
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9aa7bb")),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
                    ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ]
            )
        )
        # Per-cell styling from the sheet model.
        extra = []
        for key, cell in cells.items():
            try:
                r, c = map(int, key.split(":"))
            except ValueError:
                continue
            style = cell.get("style") or {}
            if style.get("bold"):
                extra.append(("FONTNAME", (c, r), (c, r), "Helvetica-Bold"))
            bg = style.get("bg")
            if bg:
                extra.append(("BACKGROUND", (c, r), (c, r), colors.HexColor("#" + bg)))
            color = style.get("color")
            if color:
                extra.append(("TEXTCOLOR", (c, r), (c, r), colors.HexColor("#" + color)))
        for s in spans:
            extra.append(("SPAN", (s[0], s[1]), (s[0] + s[2] - 1, s[1] + s[3] - 1)))
        if extra:
            tbl.setStyle(TableStyle(extra))
        story.append(tbl)

    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36,
        title=title,
    )
    doc.build(story)
    return buf.getvalue()
