#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME="${TMPDIR:-/tmp}/coderoom-qa-runtime"
PID_FILE="$RUNTIME/php-server.pid"
LOG_FILE="$RUNTIME/php-server.log"
PORT=8000

mkdir -p "$RUNTIME"
cp -a "$ROOT/src" "$ROOT/public" "$RUNTIME/"

cat > "$RUNTIME/config.php" <<PHP
<?php
\$cfg = require '$ROOT/config.php';
\$cfg['db']['name'] = 'coderoom_qa_1796870632';
return \$cfg;
PHP

# Verify the copied app resolves only to the isolated QA clone.
php -r 'require $argv[1]; $actual = db()->query("SELECT DATABASE()")->fetchColumn(); if ($actual !== "coderoom_qa_1796870632") { fwrite(STDERR, "Unexpected QA database target.\n"); exit(1); } echo "QA database connection verified.\n";' "$RUNTIME/src/db.php"

if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
  if [[ -f "$PID_FILE" ]]; then
    PID="$(cat "$PID_FILE")"
    ARGS="$(ps -p "$PID" -o args= 2>/dev/null || true)"
    if [[ "$ARGS" == *"$RUNTIME/public/index.php"* ]]; then
      echo "Isolated CodeRoom QA API is already running on port $PORT."
      exit 0
    fi
  fi
  echo "Port $PORT is already serving another process; refusing to reuse it." >&2
  exit 1
fi

if ss -ltn 2>/dev/null | grep -Fq "127.0.0.1:$PORT"; then
  echo "Port $PORT is occupied; refusing to replace the listener." >&2
  exit 1
fi

nohup php -S "127.0.0.1:$PORT" -t "$RUNTIME/public" "$RUNTIME/public/index.php" >"$LOG_FILE" 2>&1 </dev/null &
echo "$!" > "$PID_FILE"

for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >"$RUNTIME/health.json" 2>/dev/null; then
    php -r '$d = json_decode(file_get_contents($argv[1]), true); if (empty($d["database"]["ok"]) || empty($d["frontend"]["dist_ready"])) exit(1);' "$RUNTIME/health.json"
    echo "Isolated CodeRoom QA API ready at http://127.0.0.1:$PORT."
    exit 0
  fi
  sleep 1
done

echo "QA API failed to become healthy; inspect $LOG_FILE." >&2
exit 1
