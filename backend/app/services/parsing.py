"""Typed value parsing: numbers, currency, percentages, dates, times, booleans.

Design rule: never silently guess. When a value is ambiguous (e.g. a date that
could be DD/MM or MM/DD) we keep the best interpretation but mark it for review.
"""
from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass
from typing import Optional

CURRENCY_SYMBOLS = "$€£¥₹₽₺₩₫฿₴₦﷼¢"
CURRENCY_CODES = {
    "PKR": "₨", "USD": "$", "EUR": "€", "GBP": "£", "INR": "₹", "JPY": "¥",
    "AUD": "$", "CAD": "$", "CHF": "CHF", "CNY": "¥", "SAR": "﷼", "AED": "د.إ",
    "BDT": "৳", "NGN": "₦", "TRY": "₺", "RUB": "₽", "KRW": "₩", "SEK": "kr",
    "NOK": "kr", "DKK": "kr", "PLN": "zł", "BRL": "R$", "ZAR": "R",
}

_MONTHS = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
}


@dataclass
class ParsedValue:
    type: str  # text|number|currency|percent|date|time|datetime|bool|empty
    value: Optional[str] = None  # canonical string (numbers serialized)
    number_format: Optional[str] = None  # Excel number format
    needs_review: bool = False
    note: Optional[str] = None
    numeric: Optional[float] = None


def _clean_number(s: str) -> Optional[tuple[float, str]]:
    """Parse a numeric string with thousands/decimal separators. Returns (value, canon)."""
    s = s.strip().replace("\u00a0", "").replace(" ", "")
    if not s or not re.search(r"\d", s):
        return None
    neg = False
    if s.startswith("(") and s.endswith(")"):
        neg, s = True, s[1:-1]
    if s.startswith("-"):
        neg, s = True, s[1:]
    if s.endswith("-"):
        neg, s = True, s[:-1]
    if not re.fullmatch(r"[\d.,'\u066c]+", s):
        return None
    s = s.replace("'", "")

    canon = None
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):  # 1.234,56 (European)
            canon = s.replace(".", "").replace(",", ".")
        else:  # 1,234.56 (English)
            canon = s.replace(",", "")
    elif "," in s:
        if re.fullmatch(r"-?\d{1,3}(,\d{3})+", s):
            canon = s.replace(",", "")
        elif re.fullmatch(r"\d+,\d{1,2}", s):
            canon = s.replace(",", ".")
        else:
            return None
    elif "." in s:
        if s.count(".") > 1:
            if re.fullmatch(r"\d{1,3}(\.\d{3})+", s):  # 1.234.567
                canon = s.replace(".", "")
            else:
                return None
        else:
            canon = s
    else:
        canon = s
    try:
        val = float(canon)
    except ValueError:
        return None
    if neg:
        val = -val
        if canon.startswith("-"):
            canon = canon[1:]
        canon = "-" + canon
    return val, canon


def _parse_date(s: str) -> Optional[ParsedValue]:
    s = s.strip()
    low = s.lower().strip(".")
    # Month-name formats: 12 Mar 2024 / Mar 12, 2024 / 12-March-24
    m = re.fullmatch(r"(\d{1,2})[\s\-/.]([a-z]{3,9})[\s\-/.](\d{2,4})", low)
    if m and m.group(2)[:3] in _MONTHS:
        day, mon, yr = int(m.group(1)), _MONTHS[m.group(2)[:3]], int(m.group(3))
        return _mk_date(day, mon, yr, None)
    m = re.fullmatch(r"([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*([\d]{2,4})", low)
    if m and m.group(1)[:3] in _MONTHS:
        mon, day, yr = _MONTHS[m.group(1)[:3]], int(m.group(2)), int(m.group(3))
        return _mk_date(day, mon, yr, None)
    # Numeric formats
    m = re.fullmatch(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", s)
    if m:
        return _mk_date(int(m.group(3)), int(m.group(2)), int(m.group(1)), None)
    m = re.fullmatch(r"(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})", s)
    if m:
        a, b, yr = int(m.group(1)), int(m.group(2)), int(m.group(3))
        note: Optional[str] = None
        if a > 12 >= b:
            day, mon = a, b  # must be DD/MM
        elif b > 12 >= a:
            day, mon = b, a  # must be MM/DD
        else:
            day, mon = b, a  # default MM/DD
            note = "date order ambiguous (DD/MM vs MM/DD)"
        return _mk_date(day, mon, yr, note)
    return None


def _mk_date(day: int, mon: int, year: Optional[int], note: Optional[str]) -> Optional[ParsedValue]:
    if year is None:
        return None
    if year < 100:
        year += 2000 if year < 70 else 1900
    try:
        d = dt.date(year, mon, day)
    except ValueError:
        return None
    review = note is not None
    return ParsedValue(
        type="date",
        value=d.isoformat(),
        number_format="yyyy-mm-dd",
        needs_review=review,
        note=note,
        numeric=None,
    )


def _parse_time(s: str) -> Optional[ParsedValue]:
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::(\d{2}))?", s.strip())
    if not m:
        return None
    h, mi = int(m.group(1)), int(m.group(2))
    sec = int(m.group(3)) if m.group(3) else 0
    if h > 23 or mi > 59 or sec > 59:
        return None
    t = dt.time(h, mi, sec)
    nf = "h:mm" if sec == 0 else "h:mm:ss"
    return ParsedValue(type="time", value=t.isoformat("seconds") if sec else t.strftime("%H:%M"), number_format=nf)


def parse_value(text: str, currency_hint: Optional[str] = None) -> ParsedValue:
    """Convert OCR text into a typed cell value. Always succeeds (falls back to text)."""
    s = (text or "").strip().strip("\u200b").replace("\u00a0", " ").strip()
    if not s:
        return ParsedValue(type="empty", value="")
    low = s.lower()
    if low in ("true", "false"):
        return ParsedValue(type="bool", value=low.capitalize(), number_format=None)
    if low in ("yes", "no") and len(s) <= 3:
        return ParsedValue(type="text", value=s)  # keep as text; yes/no is usually data, not boolean

    # Date / time first (they contain digits).
    d = _parse_date(s)
    if d:
        return d
    t = _parse_time(s)
    if t:
        return t
    # datetime like 2024-03-12 14:30
    m = re.fullmatch(r"(.+?\d)[ T](\d{1,2}:\d{2}(?::\d{2})?)", s)
    if m:
        dpart = _parse_date(m.group(1))
        tpart = _parse_time(m.group(2))
        if dpart and tpart:
            return ParsedValue(
                type="datetime",
                value=f"{dpart.value} {tpart.value}",
                number_format="yyyy-mm-dd h:mm",
            )

    # Percent
    m = re.fullmatch(r"(-?[\d.,]+)\s*%", s)
    if m:
        num = _clean_number(m.group(1))
        if num:
            val = num[0] / 100.0
            frac = re.split(r"[.,]", m.group(1))[-1]
            decimals = min(4, len(frac)) if len(re.split(r"[.,]", m.group(1))) > 1 else 0
            return ParsedValue(
                type="percent",
                value=f"{val:.10g}",
                number_format="0%" if decimals == 0 else "0." + "0" * decimals + "%",
                numeric=val,
            )
    m = re.fullmatch(r"%\s*(-?[\d.,]+)", s)
    if m:
        num = _clean_number(m.group(1))
        if num:
            val = num[0] / 100.0
            return ParsedValue(type="percent", value=f"{val:.10g}", number_format="0%", numeric=val)

    # Currency: symbol/code before or after the number.
    sym = None
    core = s
    for s_, code in CURRENCY_CODES.items():
        if s.upper().startswith(s_) and len(s) > len(s_):
            sym, core = s_, s[len(s_):].strip()
        elif s.upper().endswith(s_) and len(s) > len(s_):
            sym, core = s_, s[: -len(s_)].strip()
    for ch in CURRENCY_SYMBOLS:
        if ch in s:
            sym = sym or ch
            core = s.replace(ch, "").strip()
            break
    if sym:
        num = _clean_number(core)
        if num:
            decimals = 2 if ("." in core or "," in core) and len(core.split(".")[-1].split(",")[-1]) <= 2 else 0
            if decimals == 0:
                nf = f'"{sym}"#,##0'
            else:
                nf = f'"{sym}"#,##0.00'
            return ParsedValue(
                type="currency", value=f"{num[0]:.10g}", number_format=nf, numeric=num[0],
                note=None if sym != currency_hint or currency_hint is None else None,
            )

    # Plain number
    num = _clean_number(s)
    if num:
        val, canon = num
        # Preserve leading zeros / overly long digit strings as text (IDs, phone numbers).
        digits = canon.lstrip("-0") or "0"
        if (canon.startswith("0") and "." not in canon and len(canon) > 1 and not canon.startswith("0.")) or len(digits) > 15:
            return ParsedValue(type="text", value=s)
        if "." in canon or "e" in canon.lower():
            nf = "0.00######" if val == val else "General"
            return ParsedValue(type="number", value=f"{val:.10g}", number_format="General", numeric=val)
        return ParsedValue(type="number", value=str(int(val)), number_format="0", numeric=val)

    return ParsedValue(type="text", value=s)
