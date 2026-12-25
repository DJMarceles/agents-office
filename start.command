#!/bin/bash
# Agents Office: double-click to start (macOS), or run ./start.command (Linux). Stop: close this window or press Ctrl+C.
cd "$(dirname "$0")" || exit 1

PY=""
for cand in python3.13 python3.12 python3 /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3; do
  if command -v "$cand" >/dev/null 2>&1; then
    if "$cand" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' 2>/dev/null; then
      PY="$(command -v "$cand")"; break
    fi
  fi
done

if [ -z "$PY" ]; then
  echo "Python 3.9 or newer was not found."
  echo "Install it from https://www.python.org/downloads/ and start this file again."
  read -r -p "Press Enter to close…" _
  exit 1
fi

# The port from your settings (or OFFICE_PORT). A mistake in your settings is reported here.
PORT="$("$PY" -c 'from office.config import load_config; print(int(load_config()["port"]))')" || exit 1
URL="http://127.0.0.1:${PORT}"

# Is an Agents Office already running? Then only open the browser.
if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
  echo "Agents Office is already running on ${URL}"
  open "${URL}" 2>/dev/null || xdg-open "${URL}" 2>/dev/null
  exit 0
fi

# First time: ask for your own settings (kept in office.local.json, never in git).
if [ ! -f office.local.json ] && [ -t 0 ] && [ $# -eq 0 ]; then
  "$PY" setup.py || exit 1
fi

echo "Agents Office starts with ${PY} on ${URL}"
( sleep 1.2; open "${URL}" 2>/dev/null || xdg-open "${URL}" >/dev/null 2>&1 ) &
exec "$PY" server.py --port "${PORT}" "$@"
