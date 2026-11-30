"""OCR engine wrapper.

Primary engine: RapidOCR (PaddleOCR models compiled to ONNX, bundled with the wheel —
no external model downloads required at runtime). Works fully offline after pip install.
The wrapper is lazy and process-wide so the model loads once.
"""
from __future__ import annotations

import logging
import threading
from typing import Optional

import numpy as np

logger = logging.getLogger("beyim.ocr")

_engine = None
_lock = threading.Lock()


class OcrBox:
    """One recognized text region."""

    __slots__ = ("box", "text", "score")

    def __init__(self, box: list[list[float]], text: str, score: float):
        self.box = box  # 4x2 [[x,y], ...] corners
        self.text = text
        self.score = score

    @property
    def x1(self) -> float:
        return min(p[0] for p in self.box)

    @property
    def y1(self) -> float:
        return min(p[1] for p in self.box)

    @property
    def x2(self) -> float:
        return max(p[0] for p in self.box)

    @property
    def y2(self) -> float:
        return max(p[1] for p in self.box)

    @property
    def cx(self) -> float:
        return (self.x1 + self.x2) / 2

    @property
    def cy(self) -> float:
        return (self.y1 + self.y2) / 2

    @property
    def height(self) -> float:
        return self.y2 - self.y1

    @property
    def width(self) -> float:
        return self.x2 - self.x1


def _get_engine():
    global _engine
    if _engine is None:
        with _lock:
            if _engine is None:
                from rapidocr_onnxruntime import RapidOCR

                _engine = RapidOCR()
                logger.info("RapidOCR engine initialized")
    return _engine


def _to_result(raw) -> list[OcrBox]:
    boxes: list[OcrBox] = []
    if not raw:
        return boxes
    for item in raw:
        try:
            box, text, score = item[0], item[1], float(item[2])
        except (TypeError, ValueError, IndexError):
            continue
        box = [[float(p[0]), float(p[1])] for p in box]
        text = str(text).strip()
        if text:
            boxes.append(OcrBox(box, text, score))
    return boxes


def recognize(image: np.ndarray, score_threshold: float = 0.0) -> list[OcrBox]:
    """Run detection+recognition on a BGR ndarray. Returns boxes with text and confidence."""
    if image is None or image.size == 0:
        return []
    engine = _get_engine()
    try:
        raw, _ = engine(image)
        boxes = _to_result(raw)
    except Exception:
        logger.exception("OCR failed")
        return []
    if score_threshold > 0:
        boxes = [b for b in boxes if b.score >= score_threshold]
    return boxes


def is_available() -> bool:
    try:
        _get_engine()
        return True
    except Exception:
        logger.exception("OCR engine unavailable")
        return False
