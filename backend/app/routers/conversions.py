"""Conversion endpoints: run pipeline, poll status, preview, edit, download, history."""
from __future__ import annotations

import datetime as dt
import urllib.parse
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import sign_download_token, verify_download_token
from app.db import get_db
from app.deps import check_conversion_quota, get_current_user, record_rate_event
from app.models import Conversion, FileAsset, User
from app.schemas import ConversionOut, ConvertRequest, HistoryItem, ResultOut, SheetSave
from app.services import excel_gen
from app.services.pipeline import run_conversion
from app.services.storage import get_storage
from app.services.translate import TranslationNotConfigured, is_configured, translate_cells

router = APIRouter(prefix="/api", tags=["conversions"])


def _get_conversion(db: Session, conv_id: str, user: User) -> Conversion:
    conv = db.get(Conversion, conv_id)
    if conv is None or conv.user_id != user.id:
        raise HTTPException(status_code=404, detail="Conversion not found")
    return conv


@router.post("/convert", response_model=ConversionOut)
def convert(
    body: ConvertRequest,
    background: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    check_conversion_quota(db, user)
    files = []
    for fid in body.file_ids:
        asset = db.get(FileAsset, fid)
        if asset is None or asset.user_id != user.id or asset.kind != "upload":
            raise HTTPException(status_code=404, detail=f"Uploaded file {fid} not found")
        files.append(asset)
    conv = Conversion(
        user_id=user.id,
        status="queued",
        stage="upload",
        params={
            "table_type": body.table_type,
            "output": body.output,
            "multi_table": body.multi_table,
            "merge_images": body.merge_images,
            "remove_empty_rows": body.remove_empty_rows,
            "remove_empty_cols": body.remove_empty_cols,
            "detect_duplicates": body.detect_duplicates,
            "infer_formulas": body.infer_formulas,
        },
        source_count=len(files),
    )
    db.add(conv)
    db.flush()
    for asset in files:
        asset.conversion_id = conv.id
    db.commit()
    record_rate_event(db, user)
    db.commit()
    background.add_task(run_conversion, conv.id)
    return conv


@router.get("/history", response_model=list[HistoryItem])
def history(limit: int = 50, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    convs = (
        db.query(Conversion)
        .filter(Conversion.user_id == user.id)
        .order_by(Conversion.created_at.desc())
        .limit(min(limit, 100))
        .all()
    )
    out = []
    for c in convs:
        item = HistoryItem.model_validate(c).model_dump()
        item["files"] = [
            {"id": f.id, "filename": f.filename, "size": f.size, "mime": f.mime, "kind": f.kind, "extra": f.extra or {}}
            for f in c.files
            if f.kind == "upload"
        ]
        item["stats"] = (c.result or {}).get("stats") if c.result else None
        out.append(item)
    return out


@router.get("/files")
def my_files(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    assets = (
        db.query(FileAsset)
        .filter(FileAsset.user_id == user.id)
        .order_by(FileAsset.created_at.desc())
        .limit(200)
        .all()
    )
    return [
        {
            "id": a.id,
            "filename": a.filename,
            "size": a.size,
            "mime": a.mime,
            "kind": a.kind,
            "conversion_id": a.conversion_id,
            "created_at": a.created_at,
            "extra": a.extra or {},
        }
        for a in assets
    ]


@router.get("/conversion/{conv_id}", response_model=ConversionOut)
def get_conversion(conv_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _get_conversion(db, conv_id, user)


@router.get("/conversion/{conv_id}/preview", response_model=ResultOut)
def preview(conv_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conv = _get_conversion(db, conv_id, user)
    if conv.status == "failed":
        raise HTTPException(status_code=422, detail=conv.error or "Conversion failed")
    if conv.status != "done" or not conv.result:
        raise HTTPException(status_code=409, detail="Conversion is still processing")
    return ResultOut(
        conversion_id=conv.id,
        **{k: conv.result[k] for k in ("sheets", "images", "stats", "warnings", "saved") if k in conv.result},
    )


@router.put("/conversion/{conv_id}/spreadsheet", response_model=ResultOut)
def save_spreadsheet(
    conv_id: str, body: SheetSave, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    """Persist user edits and regenerate the Excel artifact so downloads stay in sync."""
    conv = _get_conversion(db, conv_id, user)
    if conv.status != "done" or not conv.result:
        raise HTTPException(status_code=409, detail="Conversion is not ready")
    sheets = [s.model_dump() for s in body.sheets]
    if not sheets:
        raise HTTPException(status_code=400, detail="Workbook needs at least one sheet")
    storage = get_storage()
    xlsx = excel_gen.workbook_from_sheets(sheets)
    key, size = storage.save("results", xlsx, ext=".xlsx")
    old = [a for a in conv.files if a.kind == "result"]
    for a in old:
        storage.delete(a.storage_key)
        db.delete(a)
    db.add(
        FileAsset(
            user_id=user.id,
            conversion_id=conv.id,
            kind="result",
            storage_key=key,
            filename=(old[0].filename if old else "workbook.xlsx"),
            mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            size=size,
        )
    )
    result = dict(conv.result)
    result["sheets"] = sheets
    result["saved"] = True
    if body.warnings is not None:
        result["warnings"] = body.warnings
    conv.result = result
    conv.updated_at = dt.datetime.now(dt.timezone.utc)
    db.commit()
    return ResultOut(
        conversion_id=conv.id,
        **{k: result[k] for k in ("sheets", "images", "stats", "warnings", "saved") if k in result},
    )


@router.get("/conversion/{conv_id}/download")
def download(
    conv_id: str,
    format: str = "xlsx",
    sheet: str = "all",
    token: str | None = None,
    request: Request = None,
    db: Session = Depends(get_db),
):
    """Download the workbook. Auth via session cookie OR a signed expiring token."""
    conv = db.get(Conversion, conv_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversion not found")
    authorized = False
    if token:
        authorized = verify_download_token(conv.id, token)
    if not authorized:
        try:
            u = get_current_user(request, db)
            authorized = u.id == conv.user_id
        except HTTPException:
            authorized = False
    if not authorized:
        raise HTTPException(status_code=401, detail="Not authorized to download this file")
    if conv.status != "done" or not conv.result:
        raise HTTPException(status_code=409, detail="Conversion is not ready")

    fmt = format.lower()
    sheets = conv.result["sheets"]
    if sheet != "all" and sheet.isdigit():
        idx = int(sheet)
        if idx < 0 or idx >= len(sheets):
            raise HTTPException(status_code=400, detail="Sheet index out of range")
        sheets = [sheets[idx]]
    base = Path(conv.files[0].filename if conv.files else "workbook").stem or "workbook"
    if fmt == "xlsx":
        data = excel_gen.workbook_from_sheets(sheets)
        mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        fname = f"{base}.xlsx"
    elif fmt == "csv":
        data = excel_gen.csv_bytes(sheets)
        mime = "text/csv"
        fname = f"{base}.csv"
    elif fmt == "tsv":
        data = excel_gen.tsv_bytes(sheets)
        mime = "text/tab-separated-values"
        fname = f"{base}.tsv"
    elif fmt == "pdf":
        data = excel_gen.pdf_bytes(sheets, title="BEY!M Conversion")
        mime = "application/pdf"
        fname = f"{base}.pdf"
    else:
        raise HTTPException(status_code=400, detail="Unsupported format (use xlsx, csv, tsv or pdf)")
    disposition = urllib.parse.quote(fname)
    return Response(
        content=data,
        media_type=mime,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{disposition}",
            "Cache-Control": "no-store",
        },
    )


@router.post("/conversion/{conv_id}/download-link")
def download_link(conv_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Issue a short-lived signed URL for sharing a download."""
    conv = _get_conversion(db, conv_id, user)
    token = sign_download_token(conv.id, ttl_seconds=600)
    return {"url": f"/api/conversion/{conv.id}/download?token={token}&format=xlsx", "expires_in": 600}


@router.get("/conversion/{conv_id}/image/{index}")
def source_image(
    conv_id: str,
    index: int,
    processed: int = 0,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Serve the (original or enhanced) source image of a conversion for the compare view."""
    conv = _get_conversion(db, conv_id, user)
    images = (conv.result or {}).get("images", [])
    if conv.status != "done" or index < 0 or index >= len(images):
        raise HTTPException(status_code=404, detail="Image not found")
    meta = images[index]
    if processed and meta.get("processed_key"):
        key = meta["processed_key"]
    else:
        ups = [f for f in conv.files if f.kind == "upload"]
        if not ups:
            raise HTTPException(status_code=404, detail="Image not found")
        key = ups[min(index, len(ups) - 1)].storage_key
    data = get_storage().open(key)
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


@router.delete("/conversion/{conv_id}")
def delete_conversion(conv_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conv = _get_conversion(db, conv_id, user)
    storage = get_storage()
    for f in conv.files:
        storage.delete(f.storage_key)
        db.delete(f)
    db.delete(conv)
    db.commit()
    return {"ok": True}


@router.post("/conversion/{conv_id}/translate")
def translate(conv_id: str, body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conv = _get_conversion(db, conv_id, user)
    if conv.status != "done" or not conv.result:
        raise HTTPException(status_code=409, detail="Conversion is not ready")
    target = str(body.get("target_lang", "en"))
    sheet_index = int(body.get("sheet_index", 0))
    sheets = conv.result["sheets"]
    if sheet_index < 0 or sheet_index >= len(sheets):
        raise HTTPException(status_code=400, detail="Sheet index out of range")
    sheet = sheets[sheet_index]
    texts = []
    keys = []
    for k, cell in sheet["cells"].items():
        v = cell.get("v")
        if v and cell.get("t") in ("text",):
            texts.append(str(v))
            keys.append(k)
    if not is_configured():
        raise HTTPException(
            status_code=501,
            detail="Translation needs a provider: set BEYIM_DEEPL_API_KEY (or BEYIM_OPENAI_API_KEY) on the server and restart.",
        )
    try:
        translated = translate_cells(texts, target)
    except TranslationNotConfigured:
        raise HTTPException(status_code=501, detail="Translation provider is not configured on the server")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Translation provider error: {e}")
    for k, t in zip(keys, translated):
        sheet["cells"][k]["v"] = t
    result = dict(conv.result)
    result["sheets"] = sheets
    result["saved"] = True
    conv.result = result
    db.commit()
    return {"ok": True, "translated": len(keys), "sheet": sheet["name"]}
