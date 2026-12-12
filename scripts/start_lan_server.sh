#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PORT="${PORT:-8080}"
WORKERS="${WORKERS:-24}"

if [[ ! -f "public/dist/index.html" ]]; then
  echo "Error: public/dist/index.html not found. Build frontend first:"
  echo "  cd frontend && npm install && npm run build"
  exit 1
fi

# Ensure static assets are readable by any web server user
chmod -R a+rX public/dist

echo "=== Starting CodeRoom LAN Server ==="
echo "  Bind:    0.0.0.0:${PORT}"
echo "  Workers: ${WORKERS} (PHP_CLI_SERVER_WORKERS)"
echo
echo "Students on the switch can open:"
while IFS= read -r ip_cidr; do
  ip="${ip_cidr%%/*}"
  [[ -n "$ip" ]] && echo "  http://${ip}:${PORT}"
done < <(ip -4 -o addr show scope global 2>/dev/null | awk '$2 !~ /^(docker|br-|veth|tailscale)/ {print $4}')
echo
echo "Health check: http://127.0.0.1:${PORT}/api/health"
echo "Press Ctrl+C to stop."
echo

exec env PHP_CLI_SERVER_WORKERS="$WORKERS" php -S "0.0.0.0:${PORT}" -t public
