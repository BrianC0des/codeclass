#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PASS=0
WARN=0
FAIL=0

ok()   { echo "  [OK]   $1"; PASS=$((PASS + 1)); }
warn() { echo "  [WARN] $1"; WARN=$((WARN + 1)); }
fail() { echo "  [FAIL] $1"; FAIL=$((FAIL + 1)); }

echo "=== CodeRoom Offline / LAN Classroom Pre-Flight Check ==="
echo

# 1. Frontend bundle & permissions
if [[ -f "public/dist/index.html" ]]; then
  ok "Frontend bundle exists (public/dist/index.html)"
  if [[ -r "public/dist/index.html" ]]; then
    ok "public/dist/index.html is readable"
  else
    fail "public/dist/index.html is not readable — run: chmod -R a+rX public/dist"
  fi
else
  fail "Frontend bundle missing — run: cd frontend && npm install && npm run build"
fi

# 2. .env & OFFLINE_MODE
if [[ -f ".env" ]]; then
  ok ".env file exists"
  if grep -qE '^OFFLINE_MODE=true' .env; then
    ok "OFFLINE_MODE=true is set (SMTP skipped immediately)"
  else
    warn "OFFLINE_MODE=true not set in .env (if SMTP_USER is set, OTP may wait 5s on timeout offline)"
  fi
else
  fail ".env file missing — run: cp .env.example .env"
fi

# 3. PHP & workers
if command -v php >/dev/null 2>&1; then
  PHP_VER=$(php -r 'echo PHP_VERSION;')
  ok "PHP $PHP_VER installed"
else
  fail "php CLI not found"
fi

# 4. Docker daemon, MySQL container, and required offline images
REQUIRED_IMAGES=(
  "mysql:8.4"
  "gcc:13"
  "python:3.12-alpine"
  "eclipse-temurin:21-jdk"
)

if command -v docker >/dev/null 2>&1; then
  if docker info >/dev/null 2>&1; then
    ok "Docker daemon is running"
    if docker ps --format '{{.Names}}' | grep -q '^coderoom-mysql$'; then
      ok "coderoom-mysql container is running"
    else
      warn "coderoom-mysql container is not running — start with: docker compose up -d"
    fi

    for img in "${REQUIRED_IMAGES[@]}"; do
      if docker image inspect "$img" >/dev/null 2>&1; then
        ok "Docker image cached locally: $img"
      else
        fail "Missing Docker image: $img — pull while online: docker pull $img"
      fi
    done
  else
    fail "Docker daemon is not reachable (start docker service or check permissions)"
  fi
else
  fail "docker not found"
fi

if command -v dnsmasq >/dev/null 2>&1; then
  ok "dnsmasq installed (needed for --switch)"
else
  warn "dnsmasq not installed: with --switch, student PCs would need addresses typed in by hand"
fi

# 5. Network interfaces (LAN IP)
echo
echo "=== Detected LAN IPv4 Addresses ==="
ip -4 -o addr show scope global 2>/dev/null | awk '{print "  " $2 ": " $4}' || true

echo
echo "Summary: $PASS ok, $WARN warning(s), $FAIL failure(s)"
if [[ $FAIL -gt 0 ]]; then
  exit 1
fi
