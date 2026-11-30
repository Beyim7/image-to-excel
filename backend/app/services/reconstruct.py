"""Spreadsheet reconstruction: OCR boxes + detected grid -> structured sheet JSON."""
from __future__ import annotations

import logging
import re
from typing import List, Optional, Tuple

import cv2
import numpy as np

from app.services.ocr import OcrBox
from app.services.parsing import parse_value, ParsedValue
from app.services.vision import TableGrid

logger = logging.getLogger("beyim.reconstruct")

TOTAL_RE = re.compile(r"^\s*(grand\s+)?(sub\s+)?(total|sum|amount|balance)\b", re.IGNORECASE)
AVG_RE = re.compile(r"^\s*(average|avg|mean)\b", re.IGNORECASE)


def _col_letter(idx: int) -> str:
    """0 -> A, 25 -> Z, 26 -> AA"""
    s = ""
    idx += 1
    while idx:
        idx, rem = divmod(idx - 1, 26)
        s = chr(65 + rem) + s
    return s


def find_merged_regions(sep_h: np.ndarray, sep_v: np.ndarray, nrows: int, ncols: int) -> List[Tuple[int, int, int, int]]:
    """Partition cells into rectangles separated by existing grid lines.

    sep_h[r][c] = True when a horizontal line exists between row r and r+1 at column c.
    sep_v[r][c] = True when a vertical line exists between col c and c+1 at row r.
    """
    used = [[False] * ncols for _ in range(nrows)]
    regions: List[Tuple[int, int, int, int]] = []
    for r in range(nrows):
        for c in range(ncols):
            if used[r][c]:
                continue
            c2 = c
            while c2 + 1 < ncols and (not sep_v[r, c2]) and not used[r][c2 + 1]:
                c2 += 1
            r2 = r
            while True:
                if r2 + 1 >= nrows:
                    break
                can = True
                for cc in range(c, c2 + 1):
                    if used[r2 + 1][cc] or sep_h[r2, cc]:
                        can = False
                        break
                if can and c2 > c:
                    for j in range(c, c2):
                        if sep_v[r2 + 1, j]:
                            can = False
                            break
                if not can:
                    break
                r2 += 1
            for rr in range(r, r2 + 1):
                for cc in range(c, c2 + 1):
                    used[rr][cc] = True
            if r2 > r or c2 > c:
                regions.append((r, c, r2, c2))
    return regions


def _sample_cell_colors(img: np.ndarray, xa: int, ya: int, xb: int, yb: int) -> Tuple[Optional[str], Optional[str]]:
    """Return (bg_hex, text_hex) sampled from a cell crop, or None when plain."""
    h, w = img.shape[:2]
    xa, ya, xb, yb = max(0, xa), max(0, ya), min(w - 1, xb), min(h - 1, yb)
    if xb - xa < 6 or yb - ya < 6:
        return None, None
    crop = img[ya:yb, xa:xb]
    # Background: median of the outer border ring (avoids text ink).
    ring = np.concatenate(
        [
            crop[1:4, :, :].reshape(-1, 3),
            crop[-4:-1, :, :].reshape(-1, 3),
            crop[:, 1:4, :].reshape(-1, 3),
            crop[:, -4:-1, :].reshape(-1, 3),
        ]
    )
    if ring.size == 0:
        return None, None
    bg_bgr = np.median(ring, axis=0).astype(int)
    # Text ink: significantly darker (or saturated) pixels vs background.
    diff = np.abs(crop.reshape(-1, 3).astype(int) - bg_bgr).sum(axis=1)
    ink = crop.reshape(-1, 3)[diff > 170]
    bg_hex = _bgr_to_hex(bg_bgr)
    text_hex = None
    if len(ink) > max(12, 0.01 * crop.shape[0] * crop.shape[1]):
        ink_bgr = np.median(ink, axis=0).astype(int)
        if _color_distance(ink_bgr, bg_bgr) > 90:
            text_hex = _bgr_to_hex(ink_bgr)
    return _plain_or_none(bg_hex), _plain_or_none(text_hex)


def _bgr_to_hex(bgr: np.ndarray) -> str:
    b, g, r = int(bgr[0]), int(bgr[1]), int(bgr[2])
    return f"{r:02x}{g:02x}{b:02x}"


def _color_distance(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.abs(a.astype(int) - b.astype(int)).sum())


def _plain_or_none(hex_color: Optional[str]) -> Optional[str]:
    """Don't style default white background / near-black text."""
    if hex_color is None:
        return None
    r, g, b = int(hex_color[0:2], 16), int(hex_color[2:4], 16), int(hex_color[4:6], 16)
    if r > 235 and g > 235 and b > 235:  # white
        return None
    return hex_color


def _ink_is_dark(hex_color: Optional[str]) -> Optional[bool]:
    if hex_color is None:
        return None
    r, g, b = int(hex_color[0:2], 16), int(hex_color[2:4], 16), int(hex_color[4:6], 16)
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    if lum > 150:
        return False
    if lum < 90:
        return True
    return None  # mid-tone: ambiguous, don't style


def _estimate_font_size(box_height: float, row_height: float) -> Optional[float]:
    """Rough pt size from glyph height (OCR box height ~ cap height + padding)."""
    if box_height <= 3 or row_height <= 4:
        return None
    pt = box_height * 0.72
    pt = round(pt)
    if 10 <= pt <= 12:
        return None  # default size — don't add style noise
    return float(min(36, max(7, pt)))


def _estimate_bold(img: np.ndarray, xa: int, ya: int, xb: int, yb: int) -> Optional[bool]:
    """Stroke-width heuristic: bold text survives a 1px vertical erosion better."""
    h, w = img.shape[:2]
    xa, ya, xb, yb = max(0, xa), max(0, ya), min(w - 1, xb), min(h - 1, yb)
    if xb - xa < 8 or yb - ya < 10:
        return None
    crop = img[ya:yb, xa:xb]
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    ink = gray < max(60, int(gray.min()) + 60)
    total = float(ink.sum())
    if total < 40:
        return None
    eroded = cv2.erode(ink.astype(np.uint8), np.ones((3, 1), np.uint8))
    ratio = float(eroded.sum()) / total
    if ratio > 0.62:
        return True
    if ratio < 0.38:
        return False
    return None


def _alignment(box: OcrBox, xa: int, xb: int) -> Optional[Tuple[str, str]]:
    w = xb - xa
    if w <= 4:
        return None
    off_l = (box.x1 - xa) / w
    off_r = (xb - box.x2) / w
    halign = None
    if off_r - off_l > 0.45:
        halign = "left"
    elif off_l - off_r > 0.45:
        halign = "right"
    elif abs(off_l - off_r) < 0.14:
        halign = "center"
    valign = "center"  # rows are tight; vertical centering is the safe default
    return (halign, valign) if halign else None


def _assign_box_to_cell(
    grid: TableGrid, box: OcrBox
) -> Optional[Tuple[int, int, int, int, float]]:
    """Map an OCR box to (r1, c1, r2, c2, col_overlap_fraction)."""
    rb, cb = grid.row_bounds, grid.col_bounds
    rows = [i for i in range(grid.nrows) if box.cy >= rb[i] and box.cy < rb[i + 1]]
    if not rows:
        # Fallback: nearest row by overlap
        overlaps = [
            (max(0, min(box.y2, rb[i + 1]) - max(box.y1, rb[i])), i) for i in range(grid.nrows)
        ]
        overlaps = [o for o in overlaps if o[0] > 0]
        if not overlaps:
            return None
        rows = [max(overlaps)[1]]
    r = rows[0]

    span = [j for j in range(grid.ncols) if min(box.x2, cb[j + 1]) - max(box.x1, cb[j]) > 0.3 * max(1.0, box.width)]
    if not span:
        overlaps = [
            (min(box.x2, cb[j + 1]) - max(box.x1, cb[j]), j) for j in range(grid.ncols)
        ]
        overlaps = [o for o in overlaps if o[0] > 0]
        if not overlaps:
            return None
        best = max(overlaps)
        return (r, best[1], r, best[1], 1.0)
    c1, c2 = span[0], span[-1]
    total_overlap = sum(min(box.x2, cb[j + 1]) - max(box.x1, cb[j]) for j in span)
    return (r, c1, r, c2, total_overlap / max(1.0, box.width))


def reconstruct_sheet(
    grid: TableGrid,
    boxes: List[OcrBox],
    img: np.ndarray,
    name: str,
    image_index: int,
    options: Optional[dict] = None,
) -> dict:
    """Build the sheet JSON model for one detected table."""
    options = options or {}
    conf_threshold = float(options.get("flag_threshold", 0.55))
    nrows, ncols = grid.nrows, grid.ncols
    rb, cb = grid.row_bounds, grid.col_bounds
    cells: dict = {}
    merges: List[Tuple[int, int, int, int]] = []

    allow_merge_detection = grid.line_confidence >= 0.62 and not grid.text_derived_cols
    if allow_merge_detection and grid.sep_h is not None and grid.sep_v is not None:
        merges = find_merged_regions(grid.sep_h, grid.sep_v, nrows, ncols)
    # Track which cells belong to a merge (non-anchor cells are cleared).
    covered: dict[Tuple[int, int], Tuple[int, int, int, int]] = {}
    for (r1, c1, r2, c2) in merges:
        for r in range(r1, r2 + 1):
            for c in range(c1, c2 + 1):
                covered[(r, c)] = (r1, c1, r2, c2)

    # Group boxes by anchor cell.
    per_cell: dict[Tuple[int, int], List[OcrBox]] = {}
    span_boxes: List[Tuple[OcrBox, Tuple[int, int, int, int]]] = []
    used_boxes = 0
    for box in sorted(boxes, key=lambda b: -min(b.width, b.height)):
        if box.score < 0.30:
            continue
        assign = _assign_box_to_cell(grid, box)
        if assign is None:
            continue
        r1, c1, r2, c2, _ = assign
        used_boxes += 1
        if (r2 > r1 or c2 > c1) and (r1, c1) not in covered:
            # Box spans several raw cells that were not detected as one merged cell.
            # Trust the text: synthesize a merged region when separators allow it.
            merge_ok = True
            if grid.sep_v is not None:
                for j in range(c1, c2):
                    if grid.sep_v[r1, j]:
                        merge_ok = False
                        break
            if merge_ok and grid.sep_h is not None:
                for rr in range(r1, r2):
                    for cc in range(c1, c2 + 1):
                        if grid.sep_h[rr, cc]:
                            merge_ok = False
                            break
                    if not merge_ok:
                        break
            if merge_ok:
                merges.append((r1, c1, r2, c2))
                for rr in range(r1, r2 + 1):
                    for cc in range(c1, c2 + 1):
                        covered[(rr, cc)] = (r1, c1, r2, c2)
                span_boxes.append((box, (r1, c1, r2, c2)))
                continue
        anchor = covered.get((r1, c1), (r1, c1))[:2]
        per_cell.setdefault(anchor, []).append(box)
    for box, region in span_boxes:
        per_cell.setdefault((region[0], region[1]), []).append(box)

    # Sheet geometry.
    row_heights = [max(10, rb[i + 1] - rb[i]) for i in range(nrows)]
    col_widths = [max(10, cb[j + 1] - cb[j]) for j in range(ncols)]

    numeric_matrix: dict[Tuple[int, int], float] = {}
    confidences: List[float] = []

    for (r, c), boxes_in_cell in per_cell.items():
        boxes_in_cell = sorted(boxes_in_cell, key=lambda b: (b.y1, b.x1))
        text = ""
        prev: Optional[OcrBox] = None
        for b in boxes_in_cell:
            if prev is not None and (b.y1 - prev.y2) > 0.5 * max(prev.height, b.height):
                text += "\n"
            elif prev is not None:
                text += " "
            text += b.text
            prev = b
        score = min(b.score for b in boxes_in_cell)
        x1, y1 = cb[c], rb[r]
        x2, y2 = cb[min(c + 1, ncols)], rb[min(r + 1, nrows)]
        region = covered.get((r, c))
        if region:
            r1_, c1_, r2_, c2_ = region
            x1, y1 = cb[c1_], rb[r1_]
            x2, y2 = cb[min(c2_ + 1, ncols)], rb[min(r2_ + 1, nrows)]

        parsed: ParsedValue = parse_value(text)
        conf = float(score)
        needs_review = conf < conf_threshold or parsed.needs_review
        note = parsed.note
        cell_bbox = [
            int(max(x1, min(b.x1 for b in boxes_in_cell))),
            int(max(y1, min(b.y1 for b in boxes_in_cell))),
            int(min(x2, max(b.x2 for b in boxes_in_cell))),
            int(min(y2, max(b.y2 for b in boxes_in_cell))),
        ]
        entry: dict = {
            "v": text if parsed.type in ("text", "empty") else parsed.value,
            "t": parsed.type if parsed.type != "empty" else "text",
            "nf": parsed.number_format,
            "conf": round(conf, 3),
            "needs_review": bool(needs_review),
            "bbox": cell_bbox,
        }
        if parsed.numeric is not None:
            numeric_matrix[(r, c)] = parsed.numeric
        if parsed.type not in ("text", "empty"):
            entry["v"] = parsed.value
        if note:
            entry["note"] = note
        if needs_review and note is None and conf < conf_threshold:
            entry["note"] = f"OCR confidence {int(conf * 100)}% — please verify against the image"

        # ---- style sampling ----
        pad = 2
        style: dict = {}
        bg, ink = _sample_cell_colors(img, x1 + pad, y1 + pad, x2 - pad, y2 - pad)
        if ink:
            dark = _ink_is_dark(ink)
            if dark is False:
                style["color"] = ink
            elif dark is None:
                style["color"] = ink
        if bg:
            style["bg"] = bg
        bold = _estimate_bold(img, cell_bbox[0] - pad, cell_bbox[1] - pad, cell_bbox[2] + pad, cell_bbox[3] + pad)
        if bold is True:
            style["bold"] = True
        fs = _estimate_font_size(
            float(np.median([b.height for b in boxes_in_cell])), float(y2 - y1)
        )
        if fs:
            style["size"] = fs
        align = _alignment(
            boxes_in_cell[0] if len(boxes_in_cell) == 1 else min(boxes_in_cell, key=lambda b: b.y1), x1, x2
        )
        if align:
            style["halign"], style["valign"] = align
        if style:
            entry["style"] = style
        confidences.append(conf)
        cells[f"{r}:{c}"] = entry

    # ---- borders from separator map ----
    if grid.sep_h is not None and grid.sep_v is not None:
        for r in range(nrows):
            for c in range(ncols):
                key = f"{r}:{c}"
                entry = cells.get(key)
                if entry is None:
                    entry = {"v": None, "t": "empty", "conf": None, "needs_review": False}
                    cells[key] = entry
                border = {}
                if grid.sep_h[r - 1, c] if r > 0 else True:
                    border["top"] = "thin"
                if grid.sep_h[r, c] if r < nrows - 1 else True:
                    border["bottom"] = "thin"
                if grid.sep_v[r, c - 1] if c > 0 else True:
                    border["left"] = "thin"
                if grid.sep_v[r, c] if c < ncols - 1 else True:
                    border["right"] = "thin"
                if allow_merge_detection or (border and len(border) >= 2):
                    entry.setdefault("style", {})["border"] = border
                else:
                    entry.setdefault("style", {})  # no reliable borders
    # ---- empty row/col cleanup ----
    if options.get("remove_empty_rows"):
        keep = [r for r in range(nrows) if any(cells.get(f"{r}:{c}", {}).get("v") for c in range(ncols))]
        if keep and len(keep) < nrows:
            cells, row_heights, merges = _drop_rows(cells, row_heights, merges, keep, nrows, ncols)
            nrows = len(keep)
    if options.get("remove_empty_cols"):
        keep = [c for c in range(ncols) if any(cells.get(f"{r}:{c}", {}).get("v") for r in range(nrows))]
        if keep and len(keep) < ncols:
            cells, col_widths, merges = _drop_cols(cells, col_widths, merges, keep, nrows, ncols)
            ncols = len(keep)

    # ---- duplicate row detection ----
    warnings: List[str] = []
    if options.get("detect_duplicates"):
        seen: dict[str, int] = {}
        for r in range(nrows):
            key = "|".join(str(cells.get(f"{r}:{c}", {}).get("v") or "") for c in range(ncols))
            if key.strip("|") and key in seen:
                warnings.append(f"Duplicate of row {seen[key] + 1} detected at row {r + 1} (sheet {name})")
            else:
                seen[key] = r

    # ---- formula inference (conservative, label-gated) ----
    if options.get("infer_formulas", True):
        inferred = _infer_formulas(cells, nrows, ncols, numeric_matrix)
        cells.update(inferred)

    sheet = {
        "name": name,
        "nrows": nrows,
        "ncols": ncols,
        "cells": cells,
        "merges": [{"r1": a, "c1": b, "r2": c, "c2": d} for (a, b, c, d) in merges],
        "rows": [{"height": float(hh)} for hh in row_heights],
        "cols": [{"width": float(ww)} for ww in col_widths],
        "source": {
            "imageIndex": image_index,
            "bbox": [int(grid.x1), int(grid.y1), int(grid.x2), int(grid.y2)],
        },
    }
    avg_conf = (sum(confidences) / len(confidences)) if confidences else 0.0
    flagged = sum(1 for c in cells.values() if c.get("needs_review"))
    sheet["_stats"] = {
        "cells": sum(1 for c in cells.values() if c.get("v")),
        "flagged": flagged,
        "avg_conf": round(avg_conf, 3),
        "line_confidence": round(grid.line_confidence, 3),
    }
    return sheet


def _drop_rows(cells: dict, row_heights: List[float], merges, keep: List[int], nrows: int, ncols: int):
    remap = {old: new for new, old in enumerate(keep)}
    new_cells = {}
    for k, cell in cells.items():
        r, c = map(int, k.split(":"))
        if r in remap and cell.get("v"):
            new_cells[f"{remap[r]}:{c}"] = cell
    new_merges = []
    for m in merges:
        if m[0] in remap and m[2] in remap:
            new_merges.append((remap[m[0]], m[1], remap[m[2]], m[3]))
    return new_cells, [row_heights[r] for r in keep], new_merges


def _drop_cols(cells: dict, col_widths: List[float], merges, keep: List[int], nrows: int, ncols: int):
    remap = {old: new for new, old in enumerate(keep)}
    new_cells = {}
    for k, cell in cells.items():
        r, c = map(int, k.split(":"))
        if c in remap and cell.get("v"):
            new_cells[f"{r}:{remap[c]}"] = cell
    new_merges = []
    for m in merges:
        if m[1] in remap and m[3] in remap:
            new_merges.append((m[0], remap[m[1]], m[2], remap[m[3]]))
    return new_cells, [col_widths[c] for c in keep], new_merges


def _infer_formulas(cells: dict, nrows: int, ncols: int, numeric: dict) -> dict:
    """Infer =SUM()/=AVERAGE() for labeled total rows/columns when values match exactly."""
    out: dict = {}

    def a1(r: int, c: int) -> str:
        return f"{_col_letter(c)}{r + 1}"

    # Column totals: bottom-most numeric cell in a column preceded by a numeric block.
    for c in range(ncols):
        for r in range(nrows - 1, 1, -1):
            v = numeric.get((r, c))
            if v is None:
                continue
            block = []
            rr = r - 1
            while rr >= 0 and (rr, c) in numeric:
                block.append(numeric[(rr, c)])
                rr -= 1
            if len(block) < 2:
                break
            label = ""
            for cc in range(max(0, c - 3), c):
                label += str(cells.get(f"{r}:{cc}", {}).get("v") or "") + " "
            block_vals = block
            s = sum(block_vals)
            tol = max(0.011, abs(s) * 1e-6)
            if TOTAL_RE.search(label) and abs(v - s) <= tol:
                cell = dict(cells.get(f"{r}:{c}", {}))
                cell["v"] = f"=SUM({a1(r - len(block), c)}:{a1(r - 1, c)})"
                cell["t"] = "formula"
                cell["note"] = f"Inferred formula from original value {v:g}"
                cell["needs_review"] = False
                cell["conf"] = 0.95
                out[f"{r}:{c}"] = cell
            elif AVG_RE.search(label):
                avg = s / len(block_vals)
                tol = max(0.011, abs(avg) * 1e-6)
                if abs(v - avg) <= tol:
                    cell = dict(cells.get(f"{r}:{c}", {}))
                    cell["v"] = f"=AVERAGE({a1(r - len(block), c)}:{a1(r - 1, c)})"
                    cell["t"] = "formula"
                    cell["note"] = f"Inferred formula from original value {v:g}"
                    cell["needs_review"] = False
                    cell["conf"] = 0.9
                    out[f"{r}:{c}"] = cell
            break
    return out
