"""Computer vision: table/grid detection from photographs of spreadsheets.

Strategy
--------
1. Deskew (estimate rotation from near-horizontal ruled lines via Hough transform).
2. Extract horizontal & vertical ruled lines with directional morphology.
3. Connected components on the line mask give candidate table regions.
4. Row/column boundaries come from projecting the line masks inside each region.
5. A per-cell "separator map" records which internal grid lines actually exist,
   which is what allows merged-cell detection during reconstruction.
6. If a sheet has no ruled grid at all (borderless tables, many handwritten
   notes), we fall back to segmenting rows/columns from OCR text boxes.
"""
from __future__ import annotations

import logging
import math
from dataclasses import dataclass, field
from typing import List, Optional, Tuple

import cv2
import numpy as np

logger = logging.getLogger("beyim.vision")


# ----------------------------------------------------------------------------- image utils


def decode_image(data: bytes) -> Optional[np.ndarray]:
    """Decode upload bytes (jpg/png/webp/heic) into a BGR ndarray."""
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        # Try Pillow (covers some WebP/HEIC variants OpenCV misses).
        try:
            from PIL import Image
            import io

            try:
                import pillow_heif  # type: ignore

                pillow_heif.register_heif_opener()
            except ImportError:
                pass
            pil = Image.open(io.BytesIO(data)).convert("RGB")
            img = cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)
        except Exception:
            return None
    return img


def render_pdf_pages(data: bytes, max_pages: int, dpi: int = 170) -> Tuple[List[np.ndarray], int]:
    """Render PDF pages to BGR images with PyMuPDF (no external poppler needed)."""
    import fitz  # PyMuPDF

    doc = fitz.open(stream=data, filetype="pdf")
    total = doc.page_count
    pages: List[np.ndarray] = []
    zoom = dpi / 72.0
    mat = fitz.Matrix(zoom, zoom)
    for i, page in enumerate(doc):
        if i >= max_pages:
            break
        pix = page.get_pixmap(matrix=mat, alpha=False)
        img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)
        pages.append(cv2.cvtColor(img, cv2.COLOR_RGB2BGR))
    doc.close()
    return pages, total


def to_gray(img: np.ndarray) -> np.ndarray:
    if img.ndim == 2:
        return img
    return cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)


def _adaptive_binary(gray: np.ndarray, table_type: str) -> np.ndarray:
    """Inverted adaptive threshold so dark ink/lines become white foreground."""
    if gray.shape[0] > 1600 or gray.shape[1] > 1600:
        gray = cv2.resize(gray, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
        gray = cv2.resize(gray, None, fx=2.0, fy=2.0, interpolation=cv2.INTER_LINEAR)
    if table_type == "handwritten":
        block, c = 35, 14
    elif table_type == "screenshot":
        block, c = 25, 10
    else:
        block, c = 25, 12
    binv = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, block, c)
    binv = cv2.morphologyEx(binv, cv2.MORPH_CLOSE, np.ones((2, 2), np.uint8))
    return binv


def _sharpen_if_blurry(img: np.ndarray) -> np.ndarray:
    gray = to_gray(img)
    if gray.size == 0:
        return img
    focus = cv2.Laplacian(gray, cv2.CV_64F).var()
    if focus < 55 and min(img.shape[:2]) > 200:
        blur = cv2.GaussianBlur(img, (0, 0), 2.2)
        return cv2.addWeighted(img, 1.6, blur, -0.6, 0)
    return img


def estimate_deskew_angle(img: np.ndarray) -> float:
    """Median angle of near-horizontal ruled lines (degrees, image coords).

    Works on raw edges rather than the 1px-high morphological line kernel, so it
    still sees ruled lines when the page is tilted by several degrees.
    """
    gray = to_gray(img)
    scale = 1.0
    if max(gray.shape) > 1600:
        scale = 1600 / max(gray.shape)
    small = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1.0 else gray
    binv = _adaptive_binary(small, "printed")
    edges = cv2.Canny(binv, 50, 150)
    lines = cv2.HoughLinesP(
        edges,
        1,
        np.pi / 720,
        threshold=40,
        minLineLength=max(60, small.shape[1] // 6),
        maxLineGap=18,
    )
    if lines is None or len(lines) < 3:
        return 0.0
    angles = []
    for l in lines[:200]:
        x1, y1, x2, y2 = l[0]
        if abs(x2 - x1) < 10:
            continue
        ang = math.degrees(math.atan2(y2 - y1, x2 - x1))
        if abs(ang) <= 12:
            angles.append(ang)
    if len(angles) < 3:
        return 0.0
    return float(np.median(angles))


def deskew(img: np.ndarray) -> Tuple[np.ndarray, float]:
    angle = estimate_deskew_angle(img)
    if abs(angle) < 0.4 or abs(angle) > 15:
        return img, 0.0
    h, w = img.shape[:2]
    center = (w // 2, h // 2)
    # In image coordinates a positive atan2 angle slopes downward to the right;
    # rotating by that angle around the center levels the lines.
    m = cv2.getRotationMatrix2D(center, angle, 1.0)
    cos, sin = abs(m[0, 0]), abs(m[0, 1])
    nw, nh = int(h * sin + w * cos), int(h * cos + w * sin)
    m[0, 2] += nw / 2 - center[0]
    m[1, 2] += nh / 2 - center[1]
    rotated = cv2.warpAffine(img, m, (nw, nh), flags=cv2.INTER_CUBIC, borderValue=(255, 255, 255))
    logger.info("deskewed by %.2f deg", angle)
    return rotated, angle


def preprocess_for_ocr(img: np.ndarray, table_type: str = "auto") -> np.ndarray:
    img = _sharpen_if_blurry(img)
    h, w = img.shape[:2]
    scale = 1.0
    if max(h, w) < 900:
        scale = min(2.0, 1100 / max(h, w))
    elif table_type == "handwritten" and max(h, w) < 1400:
        scale = 1.4
    if scale != 1.0:
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    return img


def enhance_exposure(img: np.ndarray) -> np.ndarray:
    """CLAHE on the L channel — helps with shadows and low-light photos."""
    gray = to_gray(img)
    if gray.size == 0:
        return img
    if float(gray.std()) < 46 and float(gray.mean()) < 150:
        lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
        l, a, b = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        l = clahe.apply(l)
        return cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2BGR)
    return img


# ----------------------------------------------------------------------------- line extraction


def extract_lines(binv: np.ndarray, orientation: str, min_len: int) -> np.ndarray:
    if orientation == "horizontal":
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(9, min_len), 1))
        bridge = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 7))
    else:
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(9, min_len)))
        bridge = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 1))
    # Bridge small gaps along the perpendicular direction first: hand-drawn lines
    # wobble sideways, so a fixed column/row of the raw ink is intermittent.
    bridged = cv2.morphologyEx(binv, cv2.MORPH_CLOSE, bridge)
    eroded = cv2.erode(bridged, kernel)
    return cv2.dilate(eroded, kernel)


# ----------------------------------------------------------------------------- table structure


@dataclass
class TableGrid:
    """A detected table region in processed-image pixel coordinates."""

    x1: int
    y1: int
    x2: int
    y2: int
    row_bounds: List[int] = field(default_factory=list)  # len = nrows+1
    col_bounds: List[int] = field(default_factory=list)  # len = ncols+1
    sep_h: Optional[np.ndarray] = None  # (nrows-1, ncols): line between row r,r+1 over col c
    sep_v: Optional[np.ndarray] = None  # (nrows, ncols-1): line between col c,c+1 over row r
    line_confidence: float = 1.0  # fraction of expected separators actually present
    text_derived_cols: bool = False  # columns came from OCR boxes, not ruled lines

    @property
    def nrows(self) -> int:
        return max(0, len(self.row_bounds) - 1)

    @property
    def ncols(self) -> int:
        return max(0, len(self.col_bounds) - 1)

    @property
    def bbox(self) -> Tuple[int, int, int, int]:
        return (self.x1, self.y1, self.x2, self.y2)


def _cluster_peaks(signal: np.ndarray, min_strength: int, rel_threshold: float, min_gap: int) -> List[int]:
    """Group consecutive strong indices into boundary positions (weighted centers)."""
    strong = np.where(signal > min_strength)[0]
    if len(strong) == 0:
        return []
    # Adaptive threshold: keep peaks with at least rel_threshold of the max response.
    thresh = max(min_strength, float(signal.max()) * rel_threshold)
    strong = strong[signal[strong] >= thresh]
    if len(strong) == 0:
        return []
    groups: List[List[int]] = [[int(strong[0])]]
    for idx in strong[1:]:
        if int(idx) - groups[-1][-1] <= 2:
            groups[-1].append(int(idx))
        else:
            groups.append([int(idx)])
    centers = []
    for g in groups:
        weights = signal[g].astype(float)
        centers.append(float(np.average(g, weights=weights)))
    # Merge centers that are too close (thick/double lines, band edges).
    merged: List[float] = [centers[0]]
    for c in centers[1:]:
        if c - merged[-1] < min_gap:
            merged[-1] = (merged[-1] + c) / 2
        else:
            merged.append(c)
    return [int(round(c)) for c in merged]


def _boundaries_from_projection(
    mask: np.ndarray, axis: int, rel_threshold: float = 0.18
) -> List[int]:
    proj = mask.sum(axis=axis).astype(float)
    length = proj.shape[0]
    min_strength = max(3.0, 0.05 * (mask.shape[1] if axis == 1 else mask.shape[0]))
    centers = _cluster_peaks(proj, min_strength, rel_threshold, min_gap=max(10, length // 90))
    return centers


def compute_separators(horiz: np.ndarray, vert: np.ndarray, grid: TableGrid) -> None:
    """Fill grid.sep_h / grid.sep_v by sampling the line masks along each boundary.

    The sampling window adapts to the smallest gap between boundaries, so wobbly
    hand-drawn lines (which wander several px) are still detected while tight
    grids don't get their adjacent boundaries confused.
    """
    nrows, ncols = grid.nrows, grid.ncols
    rb, cb = grid.row_bounds, grid.col_bounds

    def _window(bounds: List[int]) -> int:
        if len(bounds) < 2:
            return 3
        min_gap = min(b2 - b1 for b1, b2 in zip(bounds, bounds[1:]))
        return max(3, min(10, int(0.22 * min_gap)))

    vh = _window(rb)  # half-height for horizontal strip sampling
    vw = _window(cb)  # half-width for vertical strip sampling

    sep_h = np.ones((max(0, nrows - 1), ncols), dtype=bool)
    sep_v = np.ones((nrows, max(0, ncols - 1)), dtype=bool)

    for i in range(1, nrows):  # horizontal boundary between row i-1 and i
        y = rb[i]
        strip = horiz[max(0, y - vh) : y + vh + 1, :]
        for c in range(ncols):
            xa, xb = cb[c] + 3, cb[c + 1] - 3
            if xb - xa < 6:
                continue
            seg = strip[:, xa:xb]
            coverage = float(seg.any(axis=0).mean()) if seg.shape[1] > 0 else 0.0
            sep_h[i - 1, c] = coverage > 0.45

    for j in range(1, ncols):  # vertical boundary between col j-1 and j
        x = cb[j]
        strip = vert[:, max(0, x - vw) : x + vw + 1]
        for r in range(nrows):
            ya, yb = rb[r] + 3, rb[r + 1] - 3
            if yb - ya < 6:
                continue
            seg = strip[ya:yb, :]
            coverage = float(seg.any(axis=1).mean()) if seg.shape[0] > 0 else 0.0
            sep_v[r, j - 1] = coverage > 0.45

    grid.sep_h, grid.sep_v = sep_h, sep_v
    expected = (nrows - 1) * ncols + nrows * (ncols - 1)
    if expected > 0:
        present = int(sep_h.sum()) + int(sep_v.sum())
        grid.line_confidence = present / expected


def _merge_boxes(boxes: List[Tuple[int, int, int, int]], gap: int) -> List[Tuple[int, int, int, int]]:
    """Merge nearby/overlapping bounding boxes iteratively."""
    boxes = list(boxes)
    changed = True
    while changed:
        changed = False
        out = []
        while boxes:
            x1, y1, x2, y2 = boxes.pop()
            i = 0
            while i < len(boxes):
                bx1, by1, bx2, by2 = boxes[i]
                if not (bx1 - gap > x2 or bx2 + gap < x1 or by1 - gap > y2 or by2 + gap < y1):
                    x1, y1 = min(x1, bx1), min(y1, by1)
                    x2, y2 = max(x2, bx2), max(y2, by2)
                    boxes.pop(i)
                    changed = True
                    i = 0
                else:
                    i += 1
            out.append((x1, y1, x2, y2))
        boxes = out
    return boxes


def detect_tables(
    img: np.ndarray, table_type: str = "auto"
) -> Tuple[List[TableGrid], np.ndarray, np.ndarray]:
    """Detect ruled tables. Returns (tables, horizontal_mask, vertical_mask)."""
    h, w = img.shape[:2]
    gray = to_gray(img)
    binv = _adaptive_binary(gray, table_type)

    kh = max(40, int(w * 0.035))
    kv = max(40, int(h * 0.05))
    horiz = extract_lines(binv, "horizontal", kh)
    vert = extract_lines(binv, "vertical", kv)
    grid = cv2.bitwise_or(horiz, vert)

    # Connect fragmented lines, then find candidate regions.
    connected = cv2.dilate(grid, np.ones((9, 9), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(connected)
    candidates: List[Tuple[int, int, int, int]] = []
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if area < 900 or bw < 70 or bh < 40:
            continue
        candidates.append((int(x), int(y), int(x + bw), int(y + bh)))

    candidates = _merge_boxes(candidates, gap=14)
    candidates = [b for b in candidates if (b[2] - b[0]) > 80 and (b[3] - b[1]) > 40]

    tables: List[TableGrid] = []
    for (x1, y1, x2, y2) in candidates:
        hx = horiz[y1:y2, x1:x2]
        vx = vert[y1:y2, x1:x2]
        row_bounds = _boundaries_from_projection(hx, axis=1)
        col_bounds = _boundaries_from_projection(vx, axis=0)
        # Clamp to region edges when the table bleeds to the image border.
        row_bounds = [b + y1 for b in row_bounds]
        col_bounds = [b + x1 for b in col_bounds]
        if row_bounds and row_bounds[0] > y1 + 6:
            row_bounds = [y1] + row_bounds
        if row_bounds and row_bounds[-1] < y2 - 6:
            row_bounds = row_bounds + [y2]
        if col_bounds and col_bounds[0] > x1 + 6:
            col_bounds = [x1] + col_bounds
        if col_bounds and col_bounds[-1] < x2 - 6:
            col_bounds = col_bounds + [x2]
        if len(row_bounds) < 3 or len(col_bounds) < 3:
            continue
        # Drop degenerate boundaries that are bunched together.
        row_bounds = _dedupe_bounds(row_bounds, min_gap=9)
        col_bounds = _dedupe_bounds(col_bounds, min_gap=9)
        if len(row_bounds) < 3 or len(col_bounds) < 3:
            continue
        g = TableGrid(x1=x1, y1=y1, x2=x2, y2=y2, row_bounds=row_bounds, col_bounds=col_bounds)
        compute_separators(horiz, vert, g)
        tables.append(g)

    tables.sort(key=lambda g: (g.x2 - g.x1) * (g.y2 - g.y1), reverse=True)
    return tables, horiz, vert


def _dedupe_bounds(bounds: List[int], min_gap: int) -> List[int]:
    out: List[int] = []
    for b in bounds:
        if not out or b - out[-1] >= min_gap:
            out.append(b)
    return out


def refine_columns_from_text(grid: TableGrid, boxes: List["object"], pad: int = 6) -> None:
    """Replace column bounds with intervals derived from OCR boxes (borderless tables)."""
    if grid.nrows < 1:
        return
    heights = [b.height for b in boxes if b.height > 0] or [20]
    med_h = float(np.median(heights))
    intervals: List[List[int]] = []
    for b in boxes:
        x1, x2 = b.x1 - pad, b.x2 + pad
        if intervals and x1 - intervals[-1][1] < max(10, 0.35 * med_h):
            intervals[-1][1] = max(intervals[-1][1], x2)
        else:
            intervals.append([x1, x2])
    col_bounds = [grid.x1]
    for iv in intervals:
        col_bounds.append(int((iv[0] + iv[1]) / 2))
        col_bounds.append(iv[1])
    col_bounds.append(grid.x2)
    col_bounds = _dedupe_bounds(sorted(set(col_bounds)), min_gap=8)
    if len(col_bounds) >= 3:
        grid.col_bounds = col_bounds
        grid.text_derived_cols = True
        grid.sep_v = np.ones((grid.nrows, grid.ncols - 1), dtype=bool)
        grid.line_confidence = min(grid.line_confidence, 0.5)


def tables_from_text_boxes(
    boxes: List["object"], width: int, height: int
) -> List[TableGrid]:
    """Borderless fallback: segment rows and tables purely from text-box layout."""
    if not boxes:
        return []
    heights = [b.height for b in boxes if b.height > 0]
    med_h = float(np.median(heights)) if heights else 20.0
    ordered = sorted(boxes, key=lambda b: (b.y1, b.x1))

    # Group into rows.
    rows: List[List] = []
    for b in ordered:
        placed = False
        if rows:
            last = rows[-1]
            last_y = np.mean([x.cy for x in last])
            if abs(b.cy - last_y) < max(8, 0.55 * med_h):
                last.append(b)
                placed = True
        if not placed:
            rows.append([b])

    # Split rows into tables on large vertical gaps.
    tables_rows: List[List[List]] = []
    prev_bottom: Optional[float] = None
    for row in rows:
        top = min(b.y1 for b in row)
        bottom = max(b.y2 for b in row)
        if prev_bottom is not None and top - prev_bottom > max(28, 1.8 * med_h):
            tables_rows.append([])
        if not tables_rows:
            tables_rows.append([])
        tables_rows[-1].append(row)
        prev_bottom = bottom

    grids: List[TableGrid] = []
    for trows in tables_rows:
        if len(trows) < 1:
            continue
        all_boxes = [b for row in trows for b in row]
        x1 = int(max(0, min(b.x1 for b in all_boxes) - 8))
        y1 = int(max(0, min(b.y1 for b in all_boxes) - 8))
        x2 = int(min(width, max(b.x2 for b in all_boxes) + 8))
        y2 = int(min(height, max(b.y2 for b in all_boxes) + 8))
        row_bounds = [y1]
        for i in range(len(trows) - 1):
            gap_mid = (max(b.y2 for b in trows[i]) + min(b.y1 for b in trows[i + 1])) / 2
            row_bounds.append(int(gap_mid))
        row_bounds.append(y2)
        col_bounds = [x1]
        ivs = []
        for b in sorted(all_boxes, key=lambda b: b.x1):
            if ivs and b.x1 - ivs[-1][1] < max(10, 0.4 * med_h):
                ivs[-1][1] = max(ivs[-1][1], b.x2)
            else:
                ivs.append([b.x1, b.x2])
        for iv in ivs:
            col_bounds.append(int((iv[0] + iv[1]) / 2))
            col_bounds.append(int(iv[1]))
        col_bounds.append(x2)
        col_bounds = _dedupe_bounds(col_bounds, min_gap=8)
        if len(col_bounds) < 3:
            continue
        g = TableGrid(x1=x1, y1=y1, x2=x2, y2=y2, row_bounds=row_bounds, col_bounds=col_bounds)
        g.text_derived_cols = True
        g.line_confidence = 0.35
        grids.append(g)
    return grids


def auto_document_quad(img: np.ndarray) -> Optional[List[List[float]]]:
    """Suggest the 4 document corners (normalized 0..1) for perspective correction."""
    gray = to_gray(img)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blur, 60, 160)
    edges = cv2.dilate(edges, np.ones((3, 3), np.uint8))
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    h, w = img.shape[:2]
    best = None
    best_area = 0
    for c in contours:
        area = cv2.contourArea(c)
        if area < 0.15 * h * w:
            continue
        peri = cv2.arcLength(c, True)
        approx = cv2.approxPolyDP(c, 0.02 * peri, True)
        if len(approx) == 4 and area > best_area:
            best, best_area = approx, area
    if best is None:
        return None
    pts = [(float(p[0][0]) / w, float(p[0][1]) / h) for p in best.reshape(-1, 2)]
    pts.sort(key=lambda p: p[0] + p[1])
    tl, br = pts[0], pts[3]
    tr_bl = sorted(pts[1:3], key=lambda p: p[0] - p[1])
    return [
        [tl[0], tl[1]],
        [tr_bl[1][0], tr_bl[1][1]],
        [br[0], br[1]],
        [tr_bl[0][0], tr_bl[0][1]],
    ]
