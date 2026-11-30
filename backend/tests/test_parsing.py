"""Unit tests for typed value parsing and merged-region partitioning."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import numpy as np
import pytest

from app.services.parsing import parse_value
from app.services.reconstruct import find_merged_regions


class TestParseValue:
    def test_plain_integer(self):
        p = parse_value("120")
        assert p.type == "number" and p.value == "120"

    def test_thousands(self):
        p = parse_value("1,234.56")
        assert p.type == "number" and float(p.value) == 1234.56

    def test_european_decimal(self):
        p = parse_value("1.234,56")
        assert float(p.value) == 1234.56

    def test_currency(self):
        p = parse_value("$1,020.00")
        assert p.type == "currency"
        assert float(p.value) == 1020.0
        assert '"$"#,##0.00' == p.number_format

    def test_currency_code(self):
        p = parse_value("PKR 4500")
        assert p.type == "currency" and float(p.value) == 4500

    def test_percent(self):
        p = parse_value("12.5%")
        assert p.type == "percent"
        assert abs(p.numeric - 0.125) < 1e-9
        assert p.number_format == "0.0%"

    def test_percent_integer(self):
        p = parse_value("8%")
        assert p.number_format == "0%"

    def test_iso_date(self):
        p = parse_value("2024-03-12")
        assert p.type == "date" and p.value == "2024-03-12"

    def test_ambiguous_date_flagged(self):
        p = parse_value("12/03/2024")
        assert p.type == "date"
        assert p.needs_review  # DD/MM vs MM/DD cannot be resolved

    def test_unambiguous_day_first(self):
        p = parse_value("24/03/2024")
        assert p.type == "date" and not p.needs_review
        assert p.value == "2024-03-24"

    def test_negative_parentheses(self):
        p = parse_value("(500)")
        assert p.type == "number" and float(p.value) == -500

    def test_negative_dash(self):
        p = parse_value("-3.4%")
        assert p.type == "percent" and abs(p.numeric + 0.034) < 1e-9

    def test_leading_zeros_kept_as_text(self):
        p = parse_value("03001234567")
        assert p.type == "text"  # phone numbers must not become numbers

    def test_time(self):
        p = parse_value("14:30")
        assert p.type == "time" and p.value == "14:30"

    def test_bool(self):
        p = parse_value("TRUE")
        assert p.type == "bool"

    def test_text_fallback(self):
        p = parse_value("Sprockets Ltd.")
        assert p.type == "text"

    def test_empty(self):
        p = parse_value("   ")
        assert p.type == "empty"


class TestMergedRegions:
    def test_simple_grid_no_merges(self):
        sep_h = np.ones((3, 4), bool)
        sep_v = np.ones((4, 3), bool)
        assert find_merged_regions(sep_h, sep_v, 4, 4) == []

    def test_full_width_title_merge(self):
        sep_h = np.ones((3, 4), bool)
        sep_v = np.ones((4, 3), bool)
        sep_v[0, :] = False  # no vertical separators in row 0
        regions = find_merged_regions(sep_h, sep_v, 4, 4)
        assert (0, 0, 0, 3) in regions

    def test_two_row_merge(self):
        sep_h = np.ones((3, 4), bool)
        sep_v = np.ones((4, 3), bool)
        sep_h[0, 1] = False  # no horizontal line under row 0, col 1
        regions = find_merged_regions(sep_h, sep_v, 4, 4)
        assert (0, 1, 1, 1) in regions
