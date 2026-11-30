# BEY!M — AI-Powered Image to Excel Converter

Turn spreadsheet photos into real Excel files in seconds. BEY!M reconstructs tables
from photographs, screenshots, handwritten notes and PDFs into genuine `.xlsx`
workbooks — with cells, merged headers, colors, number formats, widths and even
`=`SUM()` formulas preserved.

```
┌──────────────────────────────────────────────────────────────────────────┐
│  Next.js 14 (React 18, TS, Tailwind, Framer Motion)  ←→  FastAPI (REST)  │
│   • Landing / dashboard / editor UI        • Uploads & validation        │
│   • Spreadsheet editor + compare view      • OpenCV table detection      │
│   • Drag&drop / camera / paste upload      • RapidOCR (Paddle models)    │
│   • Live conversion progress               • openpyxl XLSX / CSV / PDF   │
└──────────────────────────────────────────────────────────────────────────┘
```

## Feature highlights

- **Real reconstruction pipeline** — deskew → exposure enhancement → ruled-line
  extraction → row/column projection → per-cell separator maps → OCR box
  assignment → merged-cell partitioning → typed values → styling → XLSX.
- **Typed cells**: numbers, currency, percentages, dates/times, booleans —
  written with proper Excel number formats. Totals become live formulas only
  when the math matches the photographed value exactly.
- **Merged cells**: a per-boundary separator map records which grid lines exist;
  maximal rectangles between separators are rebuilt as real Excel merges.
- **Confidence scoring**: OCR score per cell. Low-confidence cells are flagged
  (never silently invented) and shown next to their photo crop for verification.
- **Interactive editor**: select ranges (shift-click/drag), edit cells, merge /
  unmerge, insert/delete rows & columns, resize columns, bold/italic/colors/
  alignment, undo/redo, find, zoom.
- **Side-by-side compare** of the original photo and the reconstruction with
  synchronised scrolling, zoom and full-screen mode.
- **Formats**: image → XLSX / CSV / TSV / PDF; PDF → XLSX; multi-image → one
  workbook or separate workbooks; XLSX → CSV / PDF re-rendering.
- **Quality tools**: duplicate-row detection, empty row/column removal,
  suspicious number-format warnings, optional DeepL/OpenAI translation.
- **Security**: argon2 password hashing, HttpOnly JWT cookies, magic-byte file
  validation, size/rate limits, HMAC-signed expiring download links, per-user
  file isolation, retention-based cleanup.
- **Responsive** mobile-first UI: camera capture on phones, adaptive sidebar,
  touch-friendly controls, no horizontal overflow.

## Repository layout

```
backend/
  app/
    main.py               FastAPI app, health/config endpoints, startup
    db.py, models.py      SQLAlchemy (SQLite dev / PostgreSQL prod)
    schemas.py            Pydantic request/response models
    core/                 settings (env), security (argon2, JWT, signed links)
    routers/              auth, uploads, conversions, tools
    services/
      vision.py           deskew, line/grid detection, separator maps
      ocr.py              RapidOCR wrapper (PaddleOCR ONNX models, offline)
      reconstruct.py      OCR→cells assignment, merges, styles, formulas
      parsing.py          numbers/currency/percent/dates parsing
      excel_gen.py        openpyxl workbook / CSV / PDF generation
      excel_read.py       XLSX → sheet model (Excel→CSV/PDF tool)
      translate.py        optional DeepL / OpenAI translation
      pipeline.py         orchestration + real progress reporting
      storage.py          local disk / S3-compatible storage
    scripts/
      generate_samples.py synthetic test photos + ground truth
    tests/                pytest: parsing, accuracy, API integration
  samples/                generated sample images + ground_truth.json
frontend/
  src/app/                landing, auth, dashboard, convert, batch, history,
                          files, settings, help
  src/components/         SpreadsheetGrid editor, ConversionFlow, CompareView,
                          Dropzone (drag&drop/paste/camera), ImageAdjustModal
  src/lib/                typed API client, auth store, format helpers
```

## Quick start (development)

Prerequisites: **Python 3.11+** and **Node 18+**.

```bash
# 1. Backend
cd backend
python3 -m venv ../.venv
../.venv/bin/pip install -r requirements.txt
cp ../.env.example ../.env          # optional: edit settings
../.venv/bin/uvicorn app.main:app --reload --port 8000

# 2. Frontend (second terminal)
cd frontend
npm install
npm run dev                         # http://localhost:3000
```

Open **http://localhost:3000**. The Next.js dev server proxies `/api/*` to the
backend (override with `BACKEND_ORIGIN`, e.g. `http://localhost:8000`).

A demo account is seeded automatically in development:
**demo@beyim.app / beyim-demo-2024** (disable with `BEYIM_SEED_DEMO_USER=0`).

### One-command start

```bash
./dev.sh   # starts backend :8000 + frontend :3000 in the background
```

## Environment variables

Copy `.env.example` to `.env` (backend) — all variables are optional in
development. Prefix: `BEYIM_`.

| Variable | Purpose |
| --- | --- |
| `BEYIM_DATABASE_URL` | `postgresql+psycopg://user:pass@host/db` for production; SQLite by default |
| `BEYIM_JWT_SECRET` | **Set a strong secret in production** (min 32 chars) |
| `BEYIM_COOKIE_SECURE` | `1` to send auth cookies over HTTPS only |
| `BEYIM_CORS_ORIGINS` | Comma-separated allowed origins when the frontend is on another domain |
| `BEYIM_STORAGE_BACKEND` | `local` (default) or `s3` |
| `BEYIM_S3_BUCKET`, `BEYIM_S3_REGION`, `BEYIM_S3_ENDPOINT_URL`, `BEYIM_S3_ACCESS_KEY_ID`, `BEYIM_S3_SECRET_ACCESS_KEY` | S3-compatible storage (AWS/MinIO/R2) |
| `BEYIM_MAX_UPLOAD_MB`, `BEYIM_MAX_FILES_PER_CONVERSION`, `BEYIM_MAX_PDF_PAGES`, `BEYIM_MAX_CONVERSIONS_PER_HOUR` | Limit tuning |
| `BEYIM_RETENTION_DAYS` | Auto-cleanup window (default 14) |
| `BEYIM_DEEPL_API_KEY` or `BEYIM_OPENAI_API_KEY` | Enables sheet translation |
| `BEYIM_GOOGLE_CLIENT_ID`, `BEYIM_GOOGLE_CLIENT_SECRET`, `BEYIM_GOOGLE_REDIRECT_URI` | Optional Google sign-in |
| `BEYIM_SEED_DEMO_USER` | Seed the demo account (default on) |

## API overview

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/auth/register`, `/api/auth/login`, `/api/auth/logout` | Email/password auth (HttpOnly cookie) |
| GET/PUT | `/api/auth/me` | Profile & settings |
| POST | `/api/upload` | Validate + store files (magic-byte checks) |
| POST | `/api/convert` | Queue a conversion job |
| GET | `/api/conversion/{id}` | Status, stage, **real** progress 0→1 |
| GET | `/api/conversion/{id}/preview` | Reconstructed sheets JSON + image metadata |
| PUT | `/api/conversion/{id}/spreadsheet` | Persist edits (regenerates the XLSX) |
| GET | `/api/conversion/{id}/download?format=xlsx\|csv\|tsv\|pdf` | Download (cookie or signed token) |
| POST | `/api/conversion/{id}/download-link` | 10-minute signed share URL |
| GET | `/api/conversion/{id}/image/{index}` | Original / enhanced source image |
| GET | `/api/history`, `/api/files` | History & file browser |
| DELETE | `/api/conversion/{id}` | Permanent deletion |
| POST | `/api/tools/spreadsheet-convert` | Excel → CSV / TSV / PDF |
| POST | `/api/tools/image/warp`, `/api/tools/image/auto-corners` | Perspective correction |
| GET | `/api/health`, `/api/config` | Health & public config |

Interactive docs: `http://localhost:8000/api/docs`.

## Accuracy & honesty

OCR is probabilistic, so BEY!M never claims 100%:

- Every cell carries an OCR confidence score; cells below the threshold are
  highlighted amber in the editor and counted in stats/warnings.
- Dates with ambiguous day/month order keep a "verify" note.
- Totals are replaced by formulas **only** when `=SUM`/`=AVERAGE` reproduces the
  photographed value exactly.
- The test suite (`backend/tests/test_accuracy.py`) measures semantic accuracy
  against generated ground truth: ≥95% for clean printed sheets and screenshots,
  ≥90% for rotated/low-light photos and multi-table pages, ≥75% for the
  handwriting sample — and asserts **no fabricated values**.

## Tests

```bash
.venv/bin/python -m pytest backend/tests/ -q

# regenerate sample images + ground truth first if needed:
.venv/bin/python backend/app/scripts/generate_samples.py
```

52 tests: value parsing, merged-region partitioning, end-to-end accuracy on six
sample types, no-fabrication checks, and the full API flow (auth, upload
validation, conversion, editing, downloads, signed links, PDF conversion,
Excel→CSV, failure handling).

## Production notes

- Serve HTTPS and set `BEYIM_COOKIE_SECURE=1`, a strong `BEYIM_JWT_SECRET`,
  and `BEYIM_CORS_ORIGINS` for a split deployment.
- Point `BEYIM_DATABASE_URL` at PostgreSQL; run `init_db()` on startup
  (tables are created automatically).
- Set `BEYIM_STORAGE_BACKEND=s3` with bucket credentials so files survive
  restarts and horizontal scaling.
- Run one API process per core (`uvicorn --workers N`); the OCR engine is
  loaded lazily and shared per process. Heavy conversions run as background
  tasks — put Redis/RQ or Celery in front for multi-node queues if needed.
- The OCR models ship inside the `rapidocr-onnxruntime` wheel — no external
  model downloads are required at runtime.
