"""Utility tools: Excel→CSV/PDF, server-side perspective warp, auto crop suggestion."""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.routers.uploads import validate_upload
from app.services import excel_gen
from app.services.excel_read import sheets_from_xlsx

router = APIRouter(prefix="/api/tools", tags=["tools"])


@router.post("/spreadsheet-convert")
async def spreadsheet_convert(
    file: UploadFile = File(...),
    target: str = "csv",
    user: User = Depends(get_current_user),
):
    """Excel → CSV / TSV / PDF. Accepts a real .xlsx and re-renders it."""
    data = await file.read()
    validate_upload(file.filename or "book.xlsx", data)
    try:
        sheets = sheets_from_xlsx(data)
    except Exception:
        raise HTTPException(status_code=400, detail="Could not read this Excel file. Make sure it is a valid .xlsx.")
    if not sheets:
        raise HTTPException(status_code=400, detail="The workbook has no sheets")
    target = target.lower()
    import pathlib

    base = pathlib.Path(file.filename or "book").stem or "book"
    if target == "csv":
        return Response(
            content=excel_gen.csv_bytes(sheets),
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename={base}.csv"},
        )
    if target == "tsv":
        return Response(
            content=excel_gen.tsv_bytes(sheets),
            media_type="text/tab-separated-values",
            headers={"Content-Disposition": f"attachment; filename={base}.tsv"},
        )
    if target == "pdf":
        return Response(
            content=excel_gen.pdf_bytes(sheets, title="BEY!M Export"),
            media_type="application/pdf",
            headers={"Content-Disposition": f"attachment; filename={base}.pdf"},
        )
    raise HTTPException(status_code=400, detail="target must be one of: csv, tsv, pdf")


class WarpRequest(BaseModel):
    image_id: str | None = None  # uploaded FileAsset id
    data: str | None = None  # data URL (client-side edited image)
    quad: list[list[float]]  # 4 [x, y] points (TL, TR, BR, BL) in image pixels


@router.post("/image/warp")
def image_warp(body: WarpRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Perspective-correct a preview using a user-adjusted quad (P2 step of upload flow)."""
    import base64

    import cv2
    import numpy as np

    from app.models import FileAsset
    from app.services.vision import decode_image

    img = None
    if body.data and body.data.startswith("data:"):
        try:
            raw = base64.b64decode(body.data.split(",", 1)[1])
            img = decode_image(raw)
        except Exception:
            img = None
    elif body.image_id:
        from app.services.storage import get_storage

        asset = db.get(FileAsset, body.image_id)
        if asset is None or asset.user_id != user.id:
            raise HTTPException(status_code=404, detail="Image not found")
        img = decode_image(get_storage().open(asset.storage_key))
    if img is None:
        raise HTTPException(status_code=400, detail="Could not decode the image")
    if len(body.quad) != 4:
        raise HTTPException(status_code=400, detail="quad must contain exactly 4 points")
    h, w = img.shape[:2]
    src = np.array(body.quad, dtype=np.float32)
    if not (np.isfinite(src).all()):
        raise HTTPException(status_code=400, detail="Invalid quad coordinates")
    width = int(max(np.linalg.norm(src[1] - src[0]), np.linalg.norm(src[2] - src[3])))
    height = int(max(np.linalg.norm(src[3] - src[0]), np.linalg.norm(src[2] - src[1])))
    width, height = max(64, min(width, w * 3)), max(64, min(height, h * 3))
    dst = np.array([[0, 0], [width, 0], [width, height], [0, height]], dtype=np.float32)
    m = cv2.getPerspectiveTransform(src, dst)
    out = cv2.warpPerspective(img, m, (width, height), flags=cv2.INTER_CUBIC, borderValue=(255, 255, 255))
    ok, enc = cv2.imencode(".png", out)
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to render the corrected image")
    return Response(content=enc.tobytes(), media_type="image/png")


@router.post("/image/auto-corners")
async def image_auto_corners(file: UploadFile = File(...), user: User = Depends(get_current_user)):
    """Suggest document corners (normalized) for the perspective editor."""
    from app.services.vision import auto_document_quad, decode_image

    data = await file.read()
    validate_upload(file.filename or "image.jpg", data)
    img = decode_image(data)
    if img is None:
        raise HTTPException(status_code=400, detail="Could not decode the image")
    quad = auto_document_quad(img)
    if quad is None:
        return {"quad": None, "width": img.shape[1], "height": img.shape[0]}
    return {
        "quad": [[x * img.shape[1], y * img.shape[0]] for (x, y) in quad],
        "width": img.shape[1],
        "height": img.shape[0],
    }
