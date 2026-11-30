#!/usr/bin/env bash
# BEY!M one-command dev launcher: backend :8000 + frontend :3000
set -euo pipefail
cd "$(dirname "$0")"

PY=.venv/bin/python
if [ ! -x "$PY" ]; then
  echo "Creating virtualenv + installing backend deps..."
  python3 -m venv .venv
  .venv/bin/pip install -q -r backend/requirements.txt
fi

if [ ! -d frontend/node_modules ]; then
  echo "Installing frontend deps..."
  (cd frontend && npm install --no-audit --no-fund)
fi

echo "Starting backend on :8000 ..."
(cd backend && ../.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000) &
BACK_PID=$!

echo "Starting frontend on :3000 ..."
(cd frontend && npm run dev) &
FRONT_PID=$!

trap 'kill $BACK_PID $FRONT_PID 2>/dev/null' EXIT
echo
echo "BEY!M is starting:"
echo "  • Website:  http://localhost:3000"
echo "  • API docs: http://localhost:8000/api/docs"
echo "  • Demo:     demo@beyim.app / beyim-demo-2024"
echo
wait
