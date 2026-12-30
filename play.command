#!/bin/bash
# VESPER NOIR: 1000 — one-click launcher (macOS). Serves this folder locally and opens the game.
cd "$(dirname "$0")" || exit 1
PORT=8137
if command -v python3 >/dev/null 2>&1; then
  PY=python3
elif [ -x "/Library/Frameworks/Python.framework/Versions/3.13/bin/python3" ]; then
  PY="/Library/Frameworks/Python.framework/Versions/3.13/bin/python3"
else
  PY=/usr/bin/python3
fi
# If something is already listening on the port, just open the browser.
if ! curl -s -o /dev/null "http://127.0.0.1:${PORT}/index.html"; then
  "$PY" -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
  SERVER_PID=$!
  trap 'kill "$SERVER_PID" 2>/dev/null' EXIT
  sleep 0.7
fi
open "http://127.0.0.1:${PORT}/index.html"
wait "$SERVER_PID" 2>/dev/null
