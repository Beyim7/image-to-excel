"""Read an .xlsx workbook into the sheet-JSON model (for Excel → CSV/PDF and re-export)."""
from __future__ import annotations

import io
import re
from typing import List

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter


def _val_to_cell(cell) -> dict:
    v = cell.value
    if v is None:
        return {"v": None, "t": "empty"}
    t = "text"
    nf = cell.number_format if cell.number_format != "General" else None
    if cell.data_type == "f" or (isinstance(v, str) and v.startswith("=")):
        return {"v": str(v), "t": "formula", "nf": None}
    if isinstance(v, bool):
        return {"v": "TRUE" if v else "FALSE", "t": "bool"}
    if isinstance(v, (int, float)):
        t = "number"
        if nf and "%" in nf:
            t = "percent"
        elif nf and any(s in nf for s in ("$", "€", "£", "₹", '"₨"', "PKR", "USD")):
            t = "currency"
        return {"v": f"{v:.10g}", "t": t, "nf": nf}
    import datetime as dt

    if isinstance(v, dt.datetime):
        return {"v": v.strftime("%Y-%m-%d %H:%M"), "t": "datetime", "nf": nf}
    if isinstance(v, dt.date):
        return {"v": v.isoformat(), "t": "date", "nf": nf or "yyyy-mm-dd"}
    if isinstance(v, dt.time):
        return {"v": v.isoformat("seconds"), "t": "time", "nf": nf or "h:mm"}
    style = {}
    try:
        if cell.font:
            if cell.font.bold:
                style["bold"] = True
            if cell.font.italic:
                style["italic"] = True
            if cell.font.size and cell.font.size not in (11, 11.0):
                style["size"] = float(cell.font.size)
            from openpyxl.styles.colors import Color

            if cell.font.color and cell.font.color.rgb and isinstance(cell.font.color.rgb, str):
                rgb = cell.font.color.rgb[-6:]
                if rgb.upper() != "000000" and re.fullmatch(r"[0-9A-Fa-f]{6}", rgb):
                    style["color"] = rgb.lower()
    except Exception:
        pass
    try:
        if cell.fill and cell.fill.fill_type == "solid" and cell.fill.fgColor:
            rgb = cell.fill.fgColor.rgb
            if isinstance(rgb, str) and re.fullmatch(r"[0-9A-Fa-f]{6,8}", rgb):
                rgb6 = rgb[-6:].lower()
                if rgb6 != "ffffff":
                    style["bg"] = rgb6
    except Exception:
        pass
    try:
        if cell.alignment and cell.alignment.horizontal:
            style["halign"] = cell.alignment.horizontal
    except Exception:
        pass
    out = {"v": str(v), "t": t, "nf": nf}
    if style:
        out["style"] = style
    return out


def sheets_from_xlsx(data: bytes, max_rows: int = 500, max_cols: int = 60) -> List[dict]:
    wb = load_workbook(io.BytesIO(data), data_only=False)
    sheets: List[dict] = []
    for ws in wb.worksheets[:10]:
        nrows = min(ws.max_row or 1, max_rows)
        ncols = min(ws.max_column or 1, max_cols)
        cells: dict = {}
        for r in range(1, nrows + 1):
            for c in range(1, ncols + 1):
                cell = ws.cell(row=r, column=c)
                if cell.value is None:
                    continue
                parsed = _val_to_cell(cell)
                if parsed.get("v") is not None:
                    cells[f"{r - 1}:{c - 1}"] = parsed
        merges = []
        for rng in ws.merged_cells.ranges:
            if rng.min_row <= nrows and rng.min_col <= ncols:
                merges.append(
                    {
                        "r1": rng.min_row - 1,
                        "c1": rng.min_col - 1,
                        "r2": min(rng.max_row, nrows) - 1,
                        "c2": min(rng.max_col, ncols) - 1,
                    }
                )
        cols = []
        for c in range(1, ncols + 1):
            dim = ws.column_dimensions.get(get_column_letter(c))
            width = dim.width if dim and dim.width else 90
            cols.append({"width": max(20.0, float(width) * 7.0)})
        rows = []
        for r in range(1, nrows + 1):
            dim = ws.row_dimensions.get(r)
            height = dim.height if dim and dim.height else 20
            rows.append({"height": max(12.0, float(height) / 0.75)})
        sheets.append(
            {
                "name": ws.title[:31] or f"Sheet{len(sheets) + 1}",
                "nrows": nrows,
                "ncols": ncols,
                "cells": cells,
                "merges": merges,
                "cols": cols,
                "rows": rows,
            }
        )
    return sheets
