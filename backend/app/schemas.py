"""Pydantic schemas for request/response validation."""
from __future__ import annotations

import datetime as dt
from typing import Any, Literal, Optional

from pydantic import BaseModel, EmailStr, Field, field_validator


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(default="", max_length=120)

    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        if not any(c.isdigit() for c in v) or not any(c.isalpha() for c in v):
            raise ValueError("Password must contain letters and numbers")
        return v


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    created_at: dt.datetime
    settings: dict = Field(default_factory=dict, alias="settings_json")

    model_config = {"from_attributes": True, "populate_by_name": True}


class UserSettingsUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=120)
    default_export_format: Optional[Literal["xlsx", "csv", "pdf"]] = None
    default_table_type: Optional[Literal["auto", "printed", "handwritten", "screenshot", "multi"]] = None
    remove_empty_rows: Optional[bool] = None
    flag_low_confidence_threshold: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class UploadOut(BaseModel):
    id: str
    filename: str
    size: int
    mime: str
    kind: str
    extra: dict = Field(default_factory=dict)

    model_config = {"from_attributes": True}


class ConvertRequest(BaseModel):
    file_ids: list[str] = Field(min_length=1, max_length=20)
    table_type: Literal["auto", "printed", "handwritten", "screenshot", "multi"] = "auto"
    output: Literal["xlsx", "csv", "pdf", "tsv"] = "xlsx"
    multi_table: bool = True  # split multiple tables in one image into sheets
    merge_images: bool = False  # True: one workbook, sheet per image; False: one conversion per image
    remove_empty_rows: bool = False
    remove_empty_cols: bool = False
    detect_duplicates: bool = False
    infer_formulas: bool = True


class CellStyle(BaseModel):
    bold: Optional[bool] = None
    italic: Optional[bool] = None
    underline: Optional[bool] = None
    size: Optional[float] = None
    color: Optional[str] = None  # hex RGB
    bg: Optional[str] = None
    halign: Optional[Literal["left", "center", "right"]] = None
    valign: Optional[Literal["top", "center", "bottom"]] = None
    border: Optional[dict] = None  # {top,bottom,left,right: "thin"|"medium"|"thick"|None}


class Cell(BaseModel):
    v: Optional[str] = None  # display value as text (numbers/date serialized)
    t: str = "text"  # text|number|currency|percent|date|time|bool|empty|formula
    nf: Optional[str] = None  # number format for Excel
    conf: Optional[float] = None
    needs_review: Optional[bool] = None
    bbox: Optional[list[int]] = None  # [x1,y1,x2,y2] px in source image
    style: Optional[CellStyle] = None
    note: Optional[str] = None


class Merge(BaseModel):
    r1: int
    c1: int
    r2: int
    c2: int


class Sheet(BaseModel):
    name: str
    nrows: int
    ncols: int
    cells: dict[str, Cell] = Field(default_factory=dict)  # "r:c" keys
    merges: list[Merge] = Field(default_factory=list)
    rows: list[dict] = Field(default_factory=list)  # [{height: px}]
    cols: list[dict] = Field(default_factory=list)  # [{width: px}]
    source: Optional[dict] = None  # {imageIndex, bbox:[x1,y1,x2,y2]}


class SheetSave(BaseModel):
    sheets: list[Sheet]
    warnings: Optional[list[str]] = None


class ConversionOut(BaseModel):
    id: str
    status: str
    stage: str
    stage_detail: str = ""
    progress: float
    params: dict = Field(default_factory=dict)
    error: Optional[str] = None
    warnings: list = Field(default_factory=list)
    source_count: int
    created_at: dt.datetime
    updated_at: dt.datetime
    finished_at: Optional[dt.datetime] = None

    model_config = {"from_attributes": True}


class HistoryItem(ConversionOut):
    files: list[UploadOut] = Field(default_factory=list)
    stats: Optional[dict] = None


class ResultOut(BaseModel):
    conversion_id: str
    sheets: list[Sheet]
    images: list[dict] = Field(default_factory=list)
    stats: dict = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)
    saved: bool = False  # True if the user has edited/saved the spreadsheet


class TranslateRequest(BaseModel):
    target_lang: str = Field(min_length=2, max_length=8)
    sheet_index: int = 0
