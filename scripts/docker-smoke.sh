#!/usr/bin/env bash
# Smoke test: boots the REAL compose stack (Postgres -> migrations -> API) from
# already-built images and proves it works end to end. Used by CI (every PR) and
# by the CD workflow (before anything is pushed to the registry).
#
# Checks, in order:
#   1. migrations ran and the API container became healthy (its own HEALTHCHECK),
#   2. GET /api/health/live answers,
#   3. GET /api/health answers 200 with the database reported "up",
#   4. the process is not root and the basic security headers are set.
#
# Images: pass RUNTIME_IMAGE / MIGRATE_IMAGE to test specific tags (they are tagged
# to the names compose.yaml expects); with neither set, the images must already
# exist as portfolio-api:local / portfolio-migrate:local (`docker compose build`).
#
# It writes a throwaway .env.docker with random secrets and removes it afterwards,
# so it refuses to run if you already have a real one, unless CI=true.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env.docker ] && [ "${CI:-}" != "true" ]; then
    echo "Refusing to overwrite your existing .env.docker. Move it away first." >&2
    exit 2
fi

if [ -n "${RUNTIME_IMAGE:-}" ]; then docker tag "$RUNTIME_IMAGE" portfolio-api:local; fi
if [ -n "${MIGRATE_IMAGE:-}" ]; then docker tag "$MIGRATE_IMAGE" portfolio-migrate:local; fi

pg_password="$(openssl rand -hex 24)"
cat > .env.docker <<ENV
POSTGRES_USER=portfolio
POSTGRES_PASSWORD=${pg_password}
POSTGRES_DB=portfolio
DATABASE_URL=postgresql://portfolio:${pg_password}@db:5432/portfolio?schema=public
DATABASE_POOL_SIZE=5
NODE_ENV=production
PORT=3001
FRONTEND_URL=http://localhost:3000
TRUST_PROXY_HOPS=0
USE_HTTPS=false
JWT_SECRET=$(openssl rand -hex 48)
COOKIE_SECRET=$(openssl rand -hex 48)
SNAKE_CAPTCHA_SECRET=$(openssl rand -hex 48)
ADMIN_EMAIL=admin@example.test
ADMIN_PASSWORD=$(openssl rand -hex 16)
FINGERPRINT_STRICT=true
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
RESEND_API_KEY=re_smoke_test_dummy
RESEND_FROM_ADDRESS=Portfolio <onboarding@resend.dev>
ENV
chmod 600 .env.docker

cleanup() {
    status=$?
    if [ "$status" -ne 0 ]; then
        echo "---- smoke test FAILED; last container logs ----" >&2
        docker compose logs --no-color --tail=100 >&2 || true
    fi
    docker compose down -v --remove-orphans > /dev/null 2>&1 || true
    rm -f .env.docker
    exit "$status"
}
trap cleanup EXIT

docker compose up -d --no-build

api_id="$(docker compose ps -q api)"
echo "Waiting for the API container to become healthy (migrations run first)..."
status="starting"
for _ in $(seq 1 40); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$api_id" 2> /dev/null || echo starting)"
    if [ "$status" = "healthy" ]; then break; fi
    sleep 5
done
if [ "$status" != "healthy" ]; then
    echo "API never became healthy (last status: $status)" >&2
    exit 1
fi
echo "OK  container healthy"

base="http://127.0.0.1:3001/api"
curl -fsS "$base/health/live" > /dev/null
echo "OK  GET /api/health/live"

health_body="$(curl -fsS "$base/health")"
grep -q '"up"' <<< "$health_body"
echo "OK  GET /api/health (database up)"

if [ "$(docker exec "$api_id" id -u)" = "0" ]; then
    echo "API process runs as root" >&2
    exit 1
fi
echo "OK  runs as non-root"

headers="$(curl -sI "$base/health/live")"
grep -qi '^x-content-type-options: nosniff' <<< "$headers"
if grep -qi '^x-powered-by:' <<< "$headers"; then
    echo "x-powered-by header is exposed" >&2
    exit 1
fi
echo "OK  security headers"

echo "Smoke test passed."
