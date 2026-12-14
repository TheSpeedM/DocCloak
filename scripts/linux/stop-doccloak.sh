#!/usr/bin/env bash
# Stop the DocCloak preview server started by start-doccloak.sh
set -euo pipefail

PORT=5180
PID_FILE="${XDG_RUNTIME_DIR:-/tmp}/doccloak-$PORT.pid"

if [[ -f "$PID_FILE" ]]; then
    # Negative pid -> whole process group (npm + vite), started under setsid
    kill -- "-$(cat "$PID_FILE")" 2>/dev/null || true
    rm -f "$PID_FILE"
fi

# Server started some other way (npm run preview by hand) -> whatever listens on the port
if command -v fuser >/dev/null; then
    fuser -k "$PORT/tcp" >/dev/null 2>&1 || true
fi
