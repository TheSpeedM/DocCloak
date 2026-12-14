#!/usr/bin/env bash
# Start DocCloak preview server in the background if not running yet, then open it in the browser
# --tool-only -> open without the landing sections (?tool-only)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PORT=5180
URL="http://localhost:$PORT/"
PID_FILE="${XDG_RUNTIME_DIR:-/tmp}/doccloak-$PORT.pid"
LOG_FILE="${XDG_STATE_HOME:-$HOME/.local/state}/doccloak/preview.log"

if [[ "${1:-}" == "--tool-only" ]]; then
    URL+="?tool-only"
fi

# vite binds "localhost" to 127.0.0.1 or ::1 depending on the resolver -> try both, no curl needed
listening() {
    (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null || (exec 3<>"/dev/tcp/::1/$PORT") 2>/dev/null
}

if ! listening; then
    mkdir -p "$(dirname "$LOG_FILE")"
    cd "$ROOT"

    # Own session -> stop script can kill npm + vite as one process group
    setsid npm run preview -- --port "$PORT" --strictPort >"$LOG_FILE" 2>&1 </dev/null &
    echo $! >"$PID_FILE"

    # vite preview needs a sec or two
    for _ in $(seq 40); do
        sleep 0.5
        if listening; then break; fi
    done
fi

if ! listening; then
    echo "DocCloak did not start, see $LOG_FILE" >&2
    exit 1
fi

xdg-open "$URL" >/dev/null 2>&1 || echo "Open $URL in your browser"
