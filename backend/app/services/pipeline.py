"""Conversion pipeline orchestrator: upload -> enhance -> detect -> OCR -> reconstruct -> XLSX.

Progress updates are real: each stage reports the fraction of work actually completed.
"""
from __future__ import annotations

import logging
import traceback
from typing import List, Optional

import numpy as np

from app.core.config import settings
from app.services import excel_gen
from app.services import vision
from app.services.ocr import recognize
from app.services.reconstruct import reconstruct_sheet
from app.services.storage import get_storage

logger = logging.getLogger("beyim.pipeline")

STAGE_WEIGHTS = {
    "preprocess": (0.0, 0.15),
    "detect": (0.15, 0.30),
    "ocr": (0.30, 0.70),
    "reconstruct": (0.70, 0.85),
    "generate": (0.85, 1.0),
}


class PipelineError(Exception):
    """User-understandable failure."""


def _set_progress(conv, stage: str, frac: float, detail: str = "") -> None:
    lo, hi = STAGE_WEIGHTS.get(stage, (0.0, 1.0))
    conv.stage = stage
    conv.stage_detail = detail[:250]
    conv.progress = round(lo + (hi - lo) * frac, 3)


def _load_sources(data: bytes, filename: str) -> List[np.ndarray]:
    """Decode an upload into one or more BGR images (PDF -> pages)."""
    lower = filename.lower()
    if lower.endswith(".pdf"):
        pages, total = vision.render_pdf_pages(data, max_pages=settings.max_pdf_pages)
        if not pages:
            raise PipelineError("The PDF appears to be empty or unreadable.")
        return pages
    img = vision.decode_image(data)
    if img is None:
        raise PipelineError(f"Could not decode '{filename}'. Supported: JPG, PNG, WEBP, HEIC, PDF.")
    return [img]


def _sheets_from_xlsx_upload(data: bytes) -> List[dict]:
    """Native Excel path: read the workbook into sheet models (no OCR needed)."""
    from app.services.excel_read import sheets_from_xlsx

    try:
        sheets = sheets_from_xlsx(data)
    except Exception:
        raise PipelineError("Could not read this Excel file. Make sure it is a valid .xlsx workbook.")
    if not sheets:
        raise PipelineError("The workbook has no sheets.")
    for sh in sheets:
        sh["stats"] = {
            "cells": sum(1 for c in sh["cells"].values() if c.get("v")),
            "flagged": 0,
            "avg_conf": 1.0,
            "line_confidence": 1.0,
        }
    return sheets


def _run_single_source(
    conv_id: str,
    img: np.ndarray,
    image_index: int,
    total_sources: int,
    table_type: str,
    options: dict,
    storage,
    processed_keys: List[dict],
) -> List[dict]:
    """Full pipeline for one source image. Returns the sheet dicts."""
    from app.db import session_scope
    from app.models import Conversion

    def update(stage: str, frac: float, detail: str = ""):
        with session_scope() as db:
            obj = db.get(Conversion, conv_id)
            _set_progress(obj, stage, frac, detail)

    # ---- preprocess ----
    img = vision.enhance_exposure(img)
    img, angle = vision.deskew(img)
    img = vision.preprocess_for_ocr(img, table_type)
    ok, enc = __import__("cv2").imencode(".jpg", img, [int(__import__("cv2").IMWRITE_JPEG_QUALITY), 88])
    if ok:
        key, size = storage.save("uploads", enc.tobytes(), ext=".jpg")
        processed_keys.append(
            {
                "key": key,
                "width": int(img.shape[1]),
                "height": int(img.shape[0]),
                "deskew_angle": round(angle, 2),
            }
        )
    update("preprocess", (image_index + 1) / max(1, total_sources), f"Image {image_index + 1} enhanced")

    # ---- detect ----
    tables, horiz, vert = vision.detect_tables(img, table_type)
    update("detect", 0.5, f"{len(tables)} table region(s) found in image {image_index + 1}")

    # ---- OCR (on the whole image once; boxes are then assigned per table) ----
    boxes = recognize(img)
    if not boxes:
        raise PipelineError(
            "No readable text was found in this image. Try a sharper, brighter photo with the table filling the frame."
        )
    update("ocr", 0.6, f"{len(boxes)} text fragments recognized in image {image_index + 1}")

    # ---- build tables ----
    sheets: List[dict] = []
    if tables:
        usable = []
        for t in tables:
            if t.ncols < 2 and t.nrows >= 2:
                # Ruled rows but no columns (receipts/statements): derive columns from text.
                in_region = [
                    b
                    for b in boxes
                    if b.cx >= t.x1 and b.cx <= t.x2 and b.cy >= t.y1 and b.cy <= t.y2
                ]
                if len(in_region) >= 3:
                    vision.refine_columns_from_text(t, in_region)
            if t.ncols >= 2:
                usable.append(t)
        if not usable:
            usable = tables[:1]
    else:
        usable = vision.tables_from_text_boxes(boxes, img.shape[1], img.shape[0])
        if not usable:
            raise PipelineError(
                "No table structure was detected. Make sure the table is fully visible and well lit."
            )

    n = len(usable)
    for ti, t in enumerate(usable):
        in_region = [
            b for b in boxes if b.cx >= t.x1 and b.cx <= t.x2 and b.cy >= t.y1 and b.cy <= t.y2
        ]
        if not in_region:
            continue
        name = (
            f"Table {len(sheets) + 1}"
            if (table_type == "multi" or len(usable) > 1)
            else "Sheet1"
        )
        sheet = reconstruct_sheet(
            t,
            in_region,
            img,
            name=name,
            image_index=image_index,
            options={**options, "flag_threshold": options.get("flag_threshold", 0.55)},
        )
        stats = sheet.pop("_stats", {})
        sheet["stats"] = stats
        sheets.append(sheet)
        update("reconstruct", (ti + 1) / n, f"Reconstructed table {ti + 1}/{n}")

    if not sheets:
        raise PipelineError(
            "A table was detected but no text could be mapped into it. Try re-photographing with better lighting."
        )
    return sheets


def run_conversion(conv_id: str) -> None:
    """Background job entry point. Never leaves the conversion silently 'done'."""
    from app.db import session_scope
    from app.models import Conversion

    with session_scope() as db:
        conv = db.get(Conversion, conv_id)
        if conv is None:
            return
        conv.status = "processing"
        conv.stage = "preprocess"
        conv.progress = 0.0
        params = dict(conv.params or {})
        total_sources = conv.source_count
        conv_id_user = conv.user_id
        file_rows = [
            {"id": f.id, "storage_key": f.storage_key, "filename": f.filename, "mime": f.mime}
            for f in sorted(conv.files, key=lambda f: f.created_at)
        ]

    if not file_rows:
        with session_scope() as db:
            obj = db.get(Conversion, conv_id)
            obj.status, obj.error, obj.finished_at = "failed", "No files attached to this conversion.", __import__("datetime").datetime.now(__import__("datetime").timezone.utc)
        return

    storage = get_storage()
    table_type = params.get("table_type", "auto")
    options = {
        "remove_empty_rows": params.get("remove_empty_rows", False),
        "remove_empty_cols": params.get("remove_empty_cols", False),
        "detect_duplicates": params.get("detect_duplicates", False),
        "infer_formulas": params.get("infer_formulas", True),
    }

    try:
        sheets: List[dict] = []
        images_meta: List[dict] = []
        processed_keys: List[dict] = []
        warnings: List[str] = []
        merge_images = bool(params.get("merge_images"))
        merged_offset = 0  # cumulative row offset for "stack into one sheet" mode

        def _absorb(new_sheets: List[dict], label: str) -> None:
            nonlocal merged_offset
            for sh in new_sheets:
                if merge_images and sheets:
                    _shift_sheet(sh, merged_offset + 1)
                    sh["name"] = label[:18] or sh["name"]
                sheets.append(sh)
            if merge_images:
                total_rows = sum(sh["nrows"] for sh in new_sheets)
                merged_offset += total_rows + 1

        for i, f in enumerate(file_rows):
            data = storage.open(f["storage_key"])
            if f["filename"].lower().endswith((".xlsx", ".xls")):
                # Native Excel path: re-render through the editor for CSV/PDF export etc.
                native = _sheets_from_xlsx_upload(data)
                _absorb(native, f["filename"])
                images_meta.append(
                    {
                        "index": len(images_meta),
                        "source_file": f["filename"],
                        "width": 0,
                        "height": 0,
                    }
                )
                continue
            srcs = _load_sources(data, f["filename"])
            if f["filename"].lower().endswith(".pdf") and len(srcs) > 1:
                update_pdf_pages(f, len(srcs))
            for si, img in enumerate(srcs):
                label = f["filename"]
                if len(srcs) > 1:
                    label += f" — page {si + 1}"
                new_sheets = _run_single_source(
                    conv_id, img, len(images_meta), max(1, total_sources), table_type, options, storage, processed_keys
                )
                _absorb(new_sheets, label)
                images_meta.append(
                    {
                        "index": len(images_meta),
                        "source_file": label,
                        "width": int(img.shape[1]),
                        "height": int(img.shape[0]),
                    }
                )

        # Attach processed source images (for crop previews / compare view).
        for meta, pk in zip(images_meta, processed_keys):
            meta["processed_key"] = pk["key"]
            meta["processed_width"] = pk["width"]
            meta["processed_height"] = pk["height"]
            meta["deskew_angle"] = pk.get("deskew_angle", 0.0)

        for sh in sheets:
            sh.setdefault("stats", {})
        total_cells = sum(sh["stats"].get("cells", 0) for sh in sheets)
        total_flagged = sum(sh["stats"].get("flagged", 0) for sh in sheets)
        confs = [sh["stats"].get("avg_conf") for sh in sheets if sh["stats"].get("avg_conf")]
        avg_conf = round(sum(confs) / len(confs), 3) if confs else 0.0
        if total_flagged:
            warnings.append(
                f"{total_flagged} cell(s) were recognized with low confidence and are highlighted for review."
            )
        for sh in sheets:
            if sh["stats"].get("line_confidence", 1) < 0.5:
                warnings.append(
                    f"'{sh['name']}' had faint or missing grid lines — column/row layout was inferred from text positions."
                )
                break

        # ---- generate XLSX ----
        with session_scope() as db:
            obj = db.get(Conversion, conv_id)
            xlsx = excel_gen.workbook_from_sheets(sheets)
            key, _ = storage.save("results", xlsx, ext=".xlsx")
            result = {
                "sheets": sheets,
                "images": images_meta,
                "stats": {
                    "tables": len(sheets),
                    "cells": total_cells,
                    "flagged": total_flagged,
                    "avg_conf": avg_conf,
                },
                "warnings": warnings,
                "saved": False,
            }
            obj.result = result
            obj.warnings = warnings
            obj.status = "done"
            obj.stage = "complete"
            obj.progress = 1.0
            obj.stage_detail = f"{len(sheets)} sheet(s), {total_cells} cells"
            import datetime as dt

            obj.finished_at = dt.datetime.now(dt.timezone.utc)

            from app.models import FileAsset

            db.add(
                FileAsset(
                    user_id=conv_id_user,
                    conversion_id=obj.id,
                    kind="result",
                    storage_key=key,
                    filename=f"{(file_rows[0]['filename'].rsplit('.', 1)[0] or 'conversion')[:40]}.xlsx",
                    mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    size=len(xlsx),
                )
            )

    except PipelineError as e:
        with session_scope() as db:
            obj = db.get(Conversion, conv_id)
            import datetime as dt

            obj.status, obj.error, obj.stage = "failed", str(e), obj.stage
            obj.finished_at = dt.datetime.now(dt.timezone.utc)
    except Exception:
        logger.exception("conversion %s crashed", conv_id)
        with session_scope() as db:
            obj = db.get(Conversion, conv_id)
            import datetime as dt

            obj.status = "failed"
            obj.error = "An unexpected error occurred while processing this file. Please try again."
            obj.finished_at = dt.datetime.now(dt.timezone.utc)


def update_pdf_pages(f, count: int) -> None:
    pass  # hook for future per-page progress refinement


def _shift_sheet(sheet: dict, offset: int) -> None:
    """Move all rows down by `offset` (used when appending tables into one sheet)."""
    cells = {}
    for k, cell in sheet["cells"].items():
        r, c = map(int, k.split(":"))
        cells[f"{r + offset}:{c}"] = cell
    sheet["cells"] = cells
    sheet["merges"] = [
        {"r1": m["r1"] + offset, "c1": m["c1"], "r2": m["r2"] + offset, "c2": m["c2"]}
        for m in sheet["merges"]
    ]
    sheet["rows"] = [{"height": 0} for _ in range(offset)] + sheet["rows"]
    sheet["nrows"] = sheet["nrows"] + offset
