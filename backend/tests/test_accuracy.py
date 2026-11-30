"""End-to-end pipeline accuracy tests on the generated sample images.

The ground truth lives in backend/samples/ground_truth.json (regenerate with
`python -m app.scripts.generate_samples`). Comparison is semantic: "$540.00"
matches the reconstructed numeric 540 with a currency format, "12.5%" matches
0.125 with a percent format, and formula cells match when they evaluate to the
truth value.
"""
import json
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services import vision
from app.services.ocr import recognize
from app.services.parsing import parse_value
from app.services.reconstruct import reconstruct_sheet

SAMPLES = Path(__file__).resolve().parent.parent / "samples"
TRUTH = json.loads((SAMPLES / "ground_truth.json").read_text())


def run_pipeline(name: str, table_type: str = "auto"):
    data = (SAMPLES / name).read_bytes()
    img = vision.decode_image(data)
    assert img is not None
    img = vision.enhance_exposure(img)
    img, _ = vision.deskew(img)
    img = vision.preprocess_for_ocr(img, table_type)
    tables, _, _ = vision.detect_tables(img, table_type)
    boxes = recognize(img)
    sheets = []
    for ti, t in enumerate(sorted(tables, key=lambda g: -(g.x2 - g.x1) * (g.y2 - g.y1))):
        in_region = [b for b in boxes if b.cx >= t.x1 and b.cx <= t.x2 and b.cy >= t.y1 and b.cy <= t.y2]
        if not in_region:
            continue
        sheets.append(reconstruct_sheet(t, in_region, img, f"T{ti}", 0))
    return sheets


def _alnum(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(s).lower())


def _numeric(cell_value, cell_type):
    try:
        return float(cell_value)
    except (TypeError, ValueError):
        return None


def _eval_formula(cell_value: str, sheet) -> float | None:
    """Evaluate the =SUM/=AVERAGE ranges this reconstruction produces."""
    m = re.fullmatch(r"=(SUM|AVERAGE)\(([A-Z]+\d+):([A-Z]+\d+)\)", str(cell_value))
    if not m:
        return None

    def a1_to_rc(ref: str):
        col_letters = re.match(r"[A-Z]+", ref).group(0)
        row = int(re.search(r"\d+", ref).group(0)) - 1
        col = 0
        for ch in col_letters:
            col = col * 26 + (ord(ch) - 64)
        return row, col - 1

    (r1, c1), (r2, c2) = a1_to_rc(m.group(2)), a1_to_rc(m.group(3))
    vals = []
    for r in range(r1, r2 + 1):
        for c in range(c1, c2 + 1):
            cell = sheet["cells"].get(f"{r}:{c}")
            if not cell:
                continue
            v = _numeric(cell.get("v"), cell.get("t"))
            if v is not None:
                vals.append(v)
    if not vals:
        return None
    return sum(vals) if m.group(1) == "SUM" else sum(vals) / len(vals)


def semantic_match(cell: dict, truth_text: str, sheet) -> bool:
    t = cell.get("t")
    v = cell.get("v")
    if v is None:
        return False
    if t == "formula":
        got = _eval_formula(v, sheet)
        want = parse_value(truth_text).numeric
        return got is not None and want is not None and abs(got - want) <= max(0.011, abs(want) * 1e-6)
    want = parse_value(truth_text)
    if want.type in ("number", "currency", "percent") and t in ("number", "currency", "percent"):
        got_num = _numeric(v, t)
        return got_num is not None and want.numeric is not None and abs(got_num - want.numeric) <= max(0.005, abs(want.numeric) * 1e-6)
    if want.type == "date" and t == "date":
        # Ambiguous-order truth dates accept either order.
        if cell.get("note") and "ambiguous" in str(cell.get("note")):
            parts = re.split(r"[-/.]", truth_text)
            if len(parts) == 3 and len(parts[2]) == 4:
                a, b, y = parts
                alt = f"{y}-{b}-{a}"
                return v in (want.value, alt)
        return _alnum(v) == _alnum(want.value)
    return _alnum(v) == _alnum(truth_text) or _alnum(v) == _alnum(want.value)


def sheet_accuracy(sheet: dict, truth_table: dict):
    """Fraction of truth cells found (anywhere in this sheet) with a semantic match."""
    cells = sheet["cells"]
    matched = 0
    total = 0
    for key, truth_text in truth_table["cells"].items():
        total += 1
        for cell in cells.values():
            if semantic_match(cell, truth_text, sheet):
                matched += 1
                break
    return matched, total


@pytest.mark.parametrize(
    "name,table_type,min_accuracy,min_tables",
    [
        ("clean_printed.png", "auto", 0.95, 1),
        ("screenshot.png", "screenshot", 0.95, 1),
        ("rotated_photo.jpg", "auto", 0.9, 1),
        ("lowlight_photo.jpg", "auto", 0.9, 1),
        ("multi_tables.png", "multi", 0.9, 2),
        ("handwritten.jpg", "handwritten", 0.75, 1),
    ],
)
def test_sample_accuracy(name, table_type, min_accuracy, min_tables):
    sheets = run_pipeline(name, table_type)
    assert len(sheets) >= min_tables, f"expected >= {min_tables} tables, got {len(sheets)}"
    truth_tables = TRUTH[name]["tables"]
    total_matched = total = 0
    for i, sheet in enumerate(sheets):
        if i >= len(truth_tables):
            break
        m, t = sheet_accuracy(sheet, truth_tables[i])
        total_matched += m
        total += t
    acc = total_matched / total if total else 0
    assert acc >= min_accuracy, f"{name}: accuracy {acc:.2%} < {min_accuracy:.0%} ({total_matched}/{total})"


@pytest.mark.parametrize("name", ["clean_printed.png", "screenshot.png", "rotated_photo.jpg"])
def test_no_fabricated_values(name):
    """Every reconstructed value must originate from the ground truth (no invention)."""
    sheets = run_pipeline(name, "auto")
    truth_tables = TRUTH[name]["tables"]
    all_truth = list(truth_tables[0]["cells"].values())
    if truth_tables[0].get("title"):
        all_truth.append(truth_tables[0]["title"]["text"])
    truth_norms = {_alnum(t) for t in all_truth}
    truth_preds = [parse_value(t) for t in all_truth]
    for sheet in sheets:
        for cell in sheet["cells"].values():
            v = cell.get("v")
            if v is None or cell.get("t") == "empty":
                continue
            if cell.get("t") == "formula":
                continue  # formulas reference truth values; checked in accuracy test
            ok = _alnum(v) in truth_norms
            if not ok and cell.get("t") in ("number", "currency", "percent", "date", "time"):
                def _num_ok(p):
                    if p.numeric is not None:
                        try:
                            return abs(float(v) - p.numeric) < 1e-6
                        except (TypeError, ValueError):
                            return False
                    if p.type == "date":
                        # accept swapped DD/MM order (the OCR text may differ)
                        parts = re.split(r"[-/.]", str(p.value or ""))
                        if len(parts) == 3 and len(parts[2]) == 4:
                            y, m_, d = parts
                            try:
                                alt = f"{y}-{d}-{m_}"
                            except ValueError:
                                return False
                            return _alnum(v) == _alnum(alt)
                    return False
                ok = any(_num_ok(p) for p in truth_preds)
            assert ok, f"fabricated value {v!r} in {name}"
