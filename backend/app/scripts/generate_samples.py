"""Generate sample test images (photos/screenshots of spreadsheets) + ground truth JSON.

These samples feed the automated accuracy tests and the landing-page demo. They are
synthetic but realistic: rotation, noise, shadows, colored fills, merged cells.
"""
from __future__ import annotations

import json
import math
import random
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

SAMPLES_DIR = Path(__file__).resolve().parent.parent.parent / "samples"
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"

INK = (20, 24, 33)  # BGR-ish (dark navy)
LINE = (60, 70, 90)


def _font(size: int, bold: bool = False):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REG, size)


MAIN_TABLE = {
    "title": "Quarterly Sales Report - 2024",
    "headers": ["Item", "Order Date", "Units", "Unit Price", "Revenue"],
    "rows": [
        ["Widgets", "2024-01-15", "120", "$4.50", "$540.00"],
        ["Gadgets", "2024-02-03", "85", "$12.00", "$1,020.00"],
        ["Gizmos", "2024-02-18", "210", "$7.25", "$1,522.50"],
        ["Sprockets", "2024-03-07", "64", "$19.99", "$1,279.36"],
        ["Total", "", "479", "", "$4,361.86"],
    ],
}


def draw_table(
    rows_data: list[list[str]],
    x0: int,
    y0: int,
    col_widths: list[int],
    row_height: int,
    draw_grid: bool = True,
    header_fill=None,
    title: str | None = None,
    grid_color=LINE,
    font_size: int = 26,
    ink=INK,
    line_width: int = 2,
    bold_header: bool = True,
) -> tuple[int, int, int, int]:
    """Draw a ruled table with PIL. Returns bbox (x1, y1, x2, y2)."""
    ncols = len(rows_data[0])
    nrows = len(rows_data)
    table_h = row_height * (nrows + (1 if title else 0))
    if title:
        table_h += row_height
    x1, y1 = x0, y0
    x2 = x0 + sum(col_widths)
    y2 = y0 + table_h

    # We render on a transparent overlay then composite, so fills go under grid.
    return (x1, y1, x2, y2, ncols, nrows, col_widths, row_height)


def render_table_on(draw: ImageDraw.ImageDraw, base: Image.Image, rows_data, x0, y0, col_widths, row_height,
                    header_fill=None, title=None, grid_color=LINE, font_size=26, ink=INK,
                    line_width=2, bold_header=True, title_fill=None):
    ncols = len(rows_data[0])
    y = y0
    x2 = x0 + sum(col_widths)

    if title:
        if title_fill:
            draw.rectangle([x0, y, x2, y + row_height], fill=title_fill)
        f = _font(font_size + 4, bold=True)
        tw = draw.textlength(title, font=f)
        draw.text((x0 + (x2 - x0 - tw) / 2, y + (row_height - font_size - 4) / 2), title, font=f, fill=ink)
        y += row_height

    for ri, row in enumerate(rows_data):
        is_header = ri == 0
        if is_header and header_fill:
            draw.rectangle([x0, y, x2, y + row_height], fill=header_fill)
        cx = x0
        for ci, val in enumerate(row):
            w = col_widths[ci]
            if val:
                f = _font(font_size, bold=(bold_header and is_header))
                align_right = False
                # Right-align numeric-looking cells like Excel does for currency/numbers.
                if val and (val[0].isdigit() or val[0] in "$(") and ci > 0:
                    align_right = True
                tw = draw.textlength(val, font=f)
                if align_right:
                    draw.text((cx + w - 14 - tw, y + (row_height - font_size) / 2), val, font=f, fill=ink)
                else:
                    draw.text((cx + 14, y + (row_height - font_size) / 2), val, font=f, fill=ink)
            cx += w
        y += row_height

    # Grid lines
    y = y0 + (row_height if title else 0)
    bottom = y0 + row_height * (len(rows_data)) + (row_height if title else 0)
    if title:
        # outline the whole block including title
        draw.rectangle([x0, y0, x2, bottom], outline=grid_color, width=line_width)
        draw.line([x0, y, x2, y], fill=grid_color, width=line_width)
    else:
        draw.rectangle([x0, y0, x2, bottom], outline=grid_color, width=line_width)
    for i in range(1, len(rows_data)):
        yy = y0 + (row_height if title else 0) + i * row_height
        draw.line([x0, yy, x2, yy], fill=grid_color, width=line_width)
    cx = x0
    for w in col_widths[:-1]:
        cx += w
        start = y0 + (row_height if title else 0)
        draw.line([cx, start, cx, bottom], fill=grid_color, width=line_width)
    return x0, y0, x2, bottom


def make_clean_sample() -> tuple[np.ndarray, dict]:
    W, H = 1500, 900
    img = Image.new("RGB", (W, H), (252, 251, 249))
    draw = ImageDraw.Draw(img)
    col_widths = [300, 260, 200, 220, 260]
    data = [MAIN_TABLE["headers"], *MAIN_TABLE["rows"]]
    bbox = render_table_on(draw, img, data, 90, 70, col_widths, 64, title=MAIN_TABLE["title"])
    arr = np.array(img)[:, :, ::-1].copy()

    truth_rows = [MAIN_TABLE["headers"], *MAIN_TABLE["rows"]]
    truth = {
        "tables": [
            {
                "name": "Sheet1",
                "nrows": len(truth_rows),
                "ncols": len(col_widths),
                "cells": {
                    f"{r}:{c}": v
                    for r, row in enumerate(truth_rows)
                    for c, v in enumerate(row)
                    if v
                },
                "title": {"text": MAIN_TABLE["title"]},
            }
        ]
    }
    return arr, truth


def rotate_image(img: np.ndarray, degrees: float) -> np.ndarray:
    pil = Image.fromarray(img[:, :, ::-1])
    rotated = pil.rotate(degrees, resample=Image.BICUBIC, expand=True, fillcolor=(250, 249, 247))
    return np.array(rotated)[:, :, ::-1].copy()


def add_photograph_effects(img: np.ndarray, seed: int = 7) -> np.ndarray:
    rng = np.random.default_rng(seed)
    h, w = img.shape[:2]
    # Soft shadow gradient from one corner
    gx, gy = np.meshgrid(np.linspace(-1, 1, w), np.linspace(-1, 1, h))
    shadow = 0.86 + 0.14 * np.clip((gx * 0.5 + gy * 0.8 + 1.4) / 2.8, 0, 1)
    img = np.clip(img.astype(np.float32) * shadow[:, :, None], 0, 255).astype(np.uint8)
    # Mild sensor noise
    noise = rng.normal(0, 5.5, (h, w, 1))
    img = np.clip(img.astype(np.float32) + noise, 0, 255).astype(np.uint8)
    # Slight blur
    img = cv2.GaussianBlur(img, (3, 3), 0.7)
    # Background desk
    return img


def make_rotated_sample() -> tuple[np.ndarray, dict]:
    arr, truth = make_clean_sample()
    rotated = rotate_image(arr, 3.0)
    rotated = add_photograph_effects(rotated, seed=11)
    return rotated, truth


def make_noisy_sample() -> tuple[np.ndarray, dict]:
    arr, truth = make_clean_sample()
    out = add_photograph_effects(arr, seed=23)
    # Extra low-light tint
    out = np.clip(out.astype(np.float32) * 0.72 + 8, 0, 255).astype(np.uint8)
    ok, enc = cv2.imencode(".jpg", out, [int(cv2.IMWRITE_JPEG_QUALITY), 55])
    out = cv2.imdecode(enc, 1)
    return out, truth


def make_screenshot_sample() -> tuple[np.ndarray, dict]:
    W, H = 1500, 860
    img = Image.new("RGB", (W, H), (240, 241, 245))
    draw = ImageDraw.Draw(img)
    # App chrome hint: toolbar strip
    draw.rectangle([0, 0, W, 56], fill=(224, 226, 232))
    for i in range(6):
        draw.rounded_rectangle([24 + i * 84, 12, 96 + i * 84, 44], radius=8, fill=(255, 255, 255), outline=(200, 203, 212))
    sheet_bg = Image.new("RGB", (W, H - 56), (255, 255, 255))
    sheet_draw = ImageDraw.Draw(sheet_bg)
    col_widths = [280, 240, 180, 200, 240]
    data = [MAIN_TABLE["headers"], *MAIN_TABLE["rows"]]
    render_table_on(
        sheet_draw,
        sheet_bg,
        data,
        24,
        30,
        col_widths,
        58,
        header_fill=(225, 235, 250),
        grid_color=(155, 163, 178),
        line_width=1,
    )
    img.paste(sheet_bg, (0, 56))
    arr = np.array(img)[:, :, ::-1].copy()
    truth_rows = [MAIN_TABLE["headers"], *MAIN_TABLE["rows"]]
    truth = {
        "tables": [
            {
                "name": "Sheet1",
                "nrows": len(truth_rows),
                "ncols": len(col_widths),
                "cells": {
                    f"{r}:{c}": v
                    for r, row in enumerate(truth_rows)
                    for c, v in enumerate(row)
                    if v
                },
            }
        ]
    }
    return arr, truth


def _elastic_text(text: str, font, ink, amt: float = 2.2, seed: int = 0) -> Image.Image:
    """Render text then apply a mild elastic distortion to feel hand-written."""
    rng = random.Random(seed)
    f = _font(30)
    tmp = Image.new("RGBA", (int(f.getlength(text)) + 40, 60), (0, 0, 0, 0))
    d = ImageDraw.Draw(tmp)
    d.text((10, 8), text, font=f, fill=ink)
    arr = np.array(tmp)
    h, w = arr.shape[:2]
    small = 6
    def rnd(a, b):
        return rng.uniform(a, b)
    dx = np.random.default_rng(seed).uniform(-amt, amt, (h // small + 2, w // small + 2)).astype(np.float32)
    dy = np.random.default_rng(seed + 1).uniform(-amt, amt, (h // small + 2, w // small + 2)).astype(np.float32)
    dx = cv2.resize(dx, (w, h), interpolation=cv2.INTER_CUBIC)
    dy = cv2.resize(dy, (w, h), interpolation=cv2.INTER_CUBIC)
    gx, gy = np.meshgrid(np.arange(w).astype(np.float32), np.arange(h).astype(np.float32))
    map_x = (gx + dx).astype(np.float32)
    map_y = (gy + dy).astype(np.float32)
    out = cv2.remap(arr, map_x, map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    return Image.fromarray(out)


def make_handwritten_sample() -> tuple[np.ndarray, dict]:
    W, H = 1100, 700
    img = Image.new("RGB", (W, H), (250, 248, 240))
    draw = ImageDraw.Draw(img)
    ink = (52, 60, 130)  # ballpoint blue
    rng = random.Random(3)
    x0, y0 = 80, 60
    col_widths = [330, 280, 300]
    row_height = 90
    ncols, nrows = 3, 4
    table_w = sum(col_widths)
    table_h = row_height * nrows
    x2, y2 = x0 + table_w, y0 + table_h
    data = [
        ["Item", "Qty", "Price"],
        ["Notebooks", "12", "3.50"],
        ["Pens", "40", "1.20"],
        ["Markers", "8", "2.75"],
    ]
    # Wobbly grid: draw each line as a jittered polyline.
    def wobble_line(p1, p2, width=3):
        steps = 24
        pts = []
        for i in range(steps + 1):
            t = i / steps
            x = p1[0] + (p2[0] - p1[0]) * t + rng.uniform(-2.5, 2.5)
            y = p1[1] + (p2[1] - p1[1]) * t + rng.uniform(-2.5, 2.5)
            pts.append((x, y))
        draw.line(pts, fill=(90, 100, 160), width=width, joint="curve")

    for i in range(nrows + 1):
        yy = y0 + i * row_height
        wobble_line((x0, yy), (x2, yy))
    cx = x0
    for w in col_widths[:-1]:
        cx += w
        wobble_line((cx, y0), (cx, y2))
    wobble_line((x2, y0), (x2, y2))

    for ri, row in enumerate(data):
        cx = x0
        for ci, val in enumerate(row):
            if val:
                glyph = _elastic_text(val, None, ink, amt=2.0, seed=ri * 10 + ci)
                tw, th = glyph.size
                px = cx + 18 + rng.uniform(-4, 4)
                py = y0 + ri * row_height + (row_height - th) / 2 + rng.uniform(-4, 4)
                img.paste(glyph, (int(px), int(py)), glyph)
            cx += col_widths[ci]

    arr = np.array(img)[:, :, ::-1].copy()
    arr = add_photograph_effects(arr, seed=31)
    truth = {
        "tables": [
            {
                "name": "Sheet1",
                "nrows": nrows,
                "ncols": ncols,
                "cells": {
                    f"{r}:{c}": v
                    for r, row in enumerate(data)
                    for c, v in enumerate(row)
                    if v
                },
                "handwritten": True,
            }
        ]
    }
    return arr, truth


def make_multi_table_sample() -> tuple[np.ndarray, dict]:
    W, H = 1400, 900
    img = Image.new("RGB", (W, H), (252, 251, 249))
    draw = ImageDraw.Draw(img)
    t1 = [
        ["Region", "Sales", "Growth"],
        ["North", "4,320", "12.5%"],
        ["South", "3,180", "8.2%"],
        ["East", "5,010", "15.9%"],
        ["West", "2,760", "-3.4%"],
    ]
    t2 = [
        ["Month", "Orders"],
        ["January", "1,204"],
        ["February", "1,377"],
        ["March", "1,522"],
    ]
    cw1 = [240, 220, 200]
    cw2 = [260, 220]
    b1 = render_table_on(draw, img, t1, 100, 90, cw1, 62)
    b2 = render_table_on(draw, img, t2, 100, 560, cw2, 62)
    arr = np.array(img)[:, :, ::-1].copy()
    truth = {
        "tables": [
            {
                "name": "Table 1",
                "nrows": len(t1),
                "ncols": len(cw1),
                "cells": {f"{r}:{c}": v for r, row in enumerate(t1) for c, v in enumerate(row) if v},
            },
            {
                "name": "Table 2",
                "nrows": len(t2),
                "ncols": len(cw2),
                "cells": {f"{r}:{c}": v for r, row in enumerate(t2) for c, v in enumerate(row) if v},
            },
        ]
    }
    return arr, truth


SAMPLES = {
    "clean_printed.png": make_clean_sample,
    "rotated_photo.png": make_rotated_sample,
    "lowlight_photo.png": make_noisy_sample,
    "screenshot.png": make_screenshot_sample,
    "handwritten.png": make_handwritten_sample,
    "multi_tables.png": make_multi_table_sample,
}


def main() -> None:
    SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
    all_truth = {}
    for name, fn in SAMPLES.items():
        arr, truth = fn()
        # Save as PNG (or JPEG for photo-likes to be realistic)
        if "photo" in name or name == "handwritten.png":
            out = SAMPLES_DIR / name.replace(".png", ".jpg")
            ok, enc = cv2.imencode(".jpg", arr, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
            out.write_bytes(enc.tobytes())
            all_truth[out.name] = truth
        else:
            out = SAMPLES_DIR / name
            ok, enc = cv2.imencode(".png", arr)
            out.write_bytes(enc.tobytes())
            all_truth[out.name] = truth
        print(f"wrote {out.name} {arr.shape[1]}x{arr.shape[0]}")
    (SAMPLES_DIR / "ground_truth.json").write_text(json.dumps(all_truth, indent=2))
    print("ground truth written")


if __name__ == "__main__":
    main()
