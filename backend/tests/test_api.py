"""API integration tests: auth, upload validation, conversion flow, editing, downloads."""
import io
import sys
import time
import uuid
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient

from app.core.config import settings
from app.models import init_db
from app.main import app

SAMPLES = Path(__file__).resolve().parent.parent / "samples"


@pytest.fixture(scope="module")
def client():
    init_db()
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="module")
def auth_headers(client):
    email = f"test-{int(time.time())}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": "testpass123", "name": "Tester"})
    assert r.status_code == 200, r.text
    return {"cookies": c for c in [None]} and {}  # cookie jar is kept by TestClient


def _register(client, email):
    r = client.post("/api/auth/register", json={"email": email, "password": "testpass123", "name": "T"})
    assert r.status_code == 200, r.text
    return r


class TestAuth:
    def test_register_login_me(self, client):
        email = "auth-user-"+uuid.uuid4().hex[:6] + "@example.com"
        r = _register(client, email)
        assert "id" in r.json()
        me = client.get("/api/auth/me")
        assert me.status_code == 200 and me.json()["email"] == email

    def test_duplicate_email(self, client):
        email = "auth-user-"+uuid.uuid4().hex[:6] + "@example.com"
        assert client.post("/api/auth/register", json={"email": email, "password": "testpass123"}).status_code == 200
        r = client.post("/api/auth/register", json={"email": email, "password": "testpass123"})
        assert r.status_code == 409

    def test_weak_password(self, client):
        r = client.post("/api/auth/register", json={"email": "weak-"+uuid.uuid4().hex[:6] + "@example.com", "password": "short"})
        assert r.status_code == 422

    def test_wrong_password(self, client):
        r = client.post("/api/auth/login", json={"email": "auth-user-"+uuid.uuid4().hex[:6] + "@example.com", "password": "wrongpass1"})
        assert r.status_code == 401

    def test_me_requires_auth(self, client):
        # fresh client without cookies
        from fastapi.testclient import TestClient as TC

        with TC(app) as c2:
            r = c2.get("/api/auth/me")
            assert r.status_code == 401

    def test_logout(self):
        from fastapi.testclient import TestClient as TC

        with TC(app) as c2:
            _register(c2, "logout-user-"+uuid.uuid4().hex[:6] + "@example.com")
            r = c2.post("/api/auth/logout")
            assert r.status_code == 200
            assert c2.get("/api/auth/me").status_code == 401


class TestUploads:
    def test_upload_rejects_disallowed(self, client):
        _register(client, "upload-user-"+uuid.uuid4().hex[:6] + "@example.com")
        r = client.post("/api/upload", files=[("files", ("evil.exe", b"MZ\x90\x00", "application/x-msdownload"))])
        assert r.status_code == 400

    def test_upload_rejects_fake_image(self, client):
        r = client.post("/api/upload", files=[("files", ("fake.png", b"this is not an image at all" * 10, "image/png"))])
        assert r.status_code == 400

    def test_upload_and_list(self, client):
        img = (SAMPLES / "clean_printed.png").read_bytes()
        r = client.post("/api/upload", files=[("files", ("clean_printed.png", img, "image/png"))])
        assert r.status_code == 200
        files = r.json()
        assert len(files) == 1 and files[0]["filename"] == "clean_printed.png"
        assert files[0]["extra"]["width"] == 1500
        # fetch it back
        fid = files[0]["id"]
        r2 = client.get(f"/api/upload/{fid}/file")
        assert r2.status_code == 200 and len(r2.content) == len(img)

    def test_requires_auth(self):
        from fastapi.testclient import TestClient as TC

        with TC(app) as c2:
            r = c2.post("/api/upload", files=[("files", ("a.png", b"\x89PNG\r\n\x1a\nxxx", "image/png"))])
            assert r.status_code in (401, 400)


class TestConversionFlow:
    @pytest.fixture(scope="class")
    def conversion(self, client):
        img = (SAMPLES / "screenshot.png").read_bytes()
        r = client.post("/api/upload", files=[("files", ("screenshot.png", img, "image/png"))])
        fid = r.json()[0]["id"]
        r = client.post(
            "/api/convert",
            json={"file_ids": [fid], "table_type": "screenshot", "output": "xlsx"},
        )
        assert r.status_code == 200, r.text
        conv_id = r.json()["id"]
        # wait for the background job
        for _ in range(120):
            r = client.get(f"/api/conversion/{conv_id}")
            if r.json()["status"] in ("done", "failed"):
                break
            time.sleep(0.5)
        assert r.json()["status"] == "done", r.text
        return conv_id

    def test_progress_stages_were_real(self, client, conversion):
        r = client.get(f"/api/conversion/{conversion}")
        body = r.json()
        assert body["progress"] == 1.0
        assert body["stage"] == "complete"

    def test_preview(self, client, conversion):
        r = client.get(f"/api/conversion/{conversion}/preview")
        assert r.status_code == 200
        body = r.json()
        assert body["conversion_id"] == conversion
        assert len(body["sheets"]) == 1
        sheet = body["sheets"][0]
        assert sheet["nrows"] >= 6 and sheet["ncols"] == 5
        values = [c.get("v") for c in sheet["cells"].values() if c.get("v")]
        assert any("Widgets" in str(v) for v in values)
        assert body["images"], "processed source image missing"

    def test_edit_and_save(self, client, conversion):
        r = client.get(f"/api/conversion/{conversion}/preview")
        body = r.json()
        sheets = body["sheets"]
        # edit a cell: B2 -> "2024-01-20"
        sheet = sheets[0]
        assert "1:1" in sheet["cells"]
        sheet["cells"]["1:1"]["v"] = "2024-01-20"
        sheet["cells"]["1:1"]["t"] = "date"
        sheet["cells"]["1:1"]["needs_review"] = False
        r = client.put(f"/api/conversion/{conversion}/spreadsheet", json={"sheets": sheets})
        assert r.status_code == 200
        assert r.json()["saved"] is True
        r2 = client.get(f"/api/conversion/{conversion}/preview")
        assert r2.json()["sheets"][0]["cells"]["1:1"]["v"] == "2024-01-20"

    def test_download_xlsx_valid(self, client, conversion):
        r = client.get(f"/api/conversion/{conversion}/download?format=xlsx")
        assert r.status_code == 200
        assert "spreadsheetml" in r.headers["content-type"]
        from openpyxl import load_workbook

        wb = load_workbook(io.BytesIO(r.content))
        ws = wb.active
        assert ws.max_row >= 6
        assert ws.cell(row=2, column=2).value is not None

    def test_download_csv_and_pdf(self, client, conversion):
        r = client.get(f"/api/conversion/{conversion}/download?format=csv")
        assert r.status_code == 200 and "Widgets" in r.text
        r = client.get(f"/api/conversion/{conversion}/download?format=pdf")
        assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"

    def test_signed_download_link(self, client, conversion):
        r = client.post(f"/api/conversion/{conversion}/download-link")
        assert r.status_code == 200
        url = r.json()["url"]
        # the signed URL works without cookies too
        from fastapi.testclient import TestClient as TC

        with TC(app, cookies=None) as c2:
            r2 = c2.get(url)
            assert r2.status_code == 200

    def test_download_requires_auth(self, client, conversion):
        from fastapi.testclient import TestClient as TC

        with TC(app, cookies=None) as c2:
            r = c2.get(f"/api/conversion/{conversion}/download?format=xlsx")
            assert r.status_code == 401

    def test_history_lists_conversion(self, client, conversion):
        r = client.get("/api/history")
        assert r.status_code == 200
        ids = [c["id"] for c in r.json()]
        assert conversion in ids
        item = next(c for c in r.json() if c["id"] == conversion)
        assert item["files"] and item["stats"]["tables"] == 1

    def test_delete_conversion(self, client):
        img = (SAMPLES / "screenshot.png").read_bytes()
        r = client.post("/api/upload", files=[("files", ("del.png", img, "image/png"))])
        fid = r.json()[0]["id"]
        r = client.post("/api/convert", json={"file_ids": [fid], "table_type": "screenshot"})
        conv_id = r.json()["id"]
        for _ in range(120):
            if client.get(f"/api/conversion/{conv_id}").json()["status"] in ("done", "failed"):
                break
            time.sleep(0.5)
        r = client.delete(f"/api/conversion/{conv_id}")
        assert r.status_code == 200
        assert client.get(f"/api/conversion/{conv_id}").status_code == 404


class TestFailureHandling:
    def test_unreadable_table_fails_with_clear_error(self, client):
        # a blank white image: no text at all
        import numpy as np
        import cv2

        blank = np.full((600, 800, 3), 250, dtype=np.uint8)
        ok, enc = cv2.imencode(".png", blank)
        r = client.post("/api/upload", files=[("files", ("blank.png", enc.tobytes(), "image/png"))])
        fid = r.json()[0]["id"]
        r = client.post("/api/convert", json={"file_ids": [fid]})
        conv_id = r.json()["id"]
        for _ in range(120):
            body = client.get(f"/api/conversion/{conv_id}").json()
            if body["status"] in ("done", "failed"):
                break
            time.sleep(0.5)
        assert body["status"] == "failed"
        assert body["error"]  # human-readable message present

    def test_pdf_conversion(self, client):
        """Generate a small PDF with a table and convert it."""
        from reportlab.lib.pagesizes import A4
        from reportlab.platypus import SimpleDocTemplate, Table, TableStyle

        buf = io.BytesIO()
        data = [
            ["Product", "Qty", "Price"],
            ["Laptop", "3", "899.00"],
            ["Mouse", "10", "19.50"],
            ["Keyboard", "7", "45.00"],
        ]
        t = Table(data, colWidths=[180, 80, 120])
        t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, "#333333"), ("FONTSIZE", (0, 0), (-1, -1), 11)]))
        doc = SimpleDocTemplate(buf, pagesize=A4)
        doc.build([t])
        r = client.post("/api/upload", files=[("files", ("table.pdf", buf.getvalue(), "application/pdf"))])
        assert r.status_code == 200
        fid = r.json()[0]["id"]
        assert r.json()[0]["extra"]["page_count"] == 1
        r = client.post("/api/convert", json={"file_ids": [fid]})
        conv_id = r.json()["id"]
        for _ in range(120):
            body = client.get(f"/api/conversion/{conv_id}").json()
            if body["status"] in ("done", "failed"):
                break
            time.sleep(0.5)
        assert body["status"] == "done", body.get("error")
        pv = client.get(f"/api/conversion/{conv_id}/preview").json()
        values = [c.get("v") for c in pv["sheets"][0]["cells"].values() if c.get("v")]
        assert any("Laptop" in str(v) for v in values)


class TestTools:
    def test_spreadsheet_convert_csv(self, client):
        from openpyxl import Workbook

        buf = io.BytesIO()
        wb = Workbook()
        ws = wb.active
        ws.append(["Name", "Amount"])
        ws.append(["Alpha", 150])
        ws.append(["Beta", 250])
        wb.save(buf)
        r = client.post(
            "/api/tools/spreadsheet-convert?target=csv",
            files=[("file", ("book.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
        )
        assert r.status_code == 200
        assert "Alpha,150" in r.text

    def test_spreadsheet_convert_rejects_non_xlsx(self, client):
        r = client.post(
            "/api/tools/spreadsheet-convert?target=csv",
            files=[("file", ("fake.xlsx", b"not a zip", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
        )
        assert r.status_code == 400
