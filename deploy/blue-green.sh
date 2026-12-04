#!/usr/bin/env bash
set -euo pipefail

# Blue-Green zero-downtime deployment script for tabletop-platform.
# Usage: ./deploy/blue-green.sh [image_tag]
# If image_tag is passed (e.g. ghcr.io/owner/repo:main), pulls that image;
# otherwise builds locally from Dockerfile.

cd "$(dirname "$0")/.."

IMAGE_TAG="${1:-}"
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod"
UPSTREAM_FILE="upstream.caddy"

# Ensure base stateful services are running
$COMPOSE up -d postgres redis

# Determine active and target slots
if [ -f "$UPSTREAM_FILE" ] && grep -q "app-blue:3001" "$UPSTREAM_FILE"; then
  ACTIVE="blue"
  TARGET="green"
else
  ACTIVE="green"
  TARGET="blue"
fi

echo "==> Active slot: ${ACTIVE}, deploying to target slot: ${TARGET}"

if [ -n "$IMAGE_TAG" ]; then
  export APP_IMAGE="$IMAGE_TAG"
  echo "==> Pulling ${APP_IMAGE}..."
  docker pull "$APP_IMAGE"
  $COMPOSE --profile "$TARGET" up -d --no-deps --force-recreate "app-${TARGET}"
else
  export APP_IMAGE="tabletop-platform-app:latest"
  echo "==> Building local image..."
  $COMPOSE --profile "$TARGET" build "app-${TARGET}"
  $COMPOSE --profile "$TARGET" up -d --no-deps --force-recreate "app-${TARGET}"
fi

# Wait for target container healthcheck
CONTAINER_ID=$($COMPOSE --profile "$TARGET" ps -q "app-${TARGET}")
echo "==> Waiting for app-${TARGET} (${CONTAINER_ID}) to become healthy..."
HEALTHY=0
for i in $(seq 1 30); do
  STATUS=$(docker inspect --format='{{.State.Health.Status}}' "$CONTAINER_ID" 2>/dev/null || echo "starting")
  if [ "$STATUS" = "healthy" ]; then
    HEALTHY=1
    break
  fi
  if [ "$STATUS" = "unhealthy" ]; then
    echo "!! Target app-${TARGET} became unhealthy! Rolling back..."
    docker logs --tail 40 "$CONTAINER_ID" || true
    $COMPOSE --profile "$TARGET" stop "app-${TARGET}" || true
    exit 1
  fi
  sleep 2
done

if [ "$HEALTHY" -ne 1 ]; then
  echo "!! Timed out waiting for app-${TARGET} healthcheck! Rolling back..."
  docker logs --tail 40 "$CONTAINER_ID" || true
  $COMPOSE --profile "$TARGET" stop "app-${TARGET}" || true
  exit 1
fi

echo "==> Target app-${TARGET} is healthy! Switching Caddy upstream..."
printf 'reverse_proxy app-%s:3001\n' "$TARGET" > "$UPSTREAM_FILE"

# Ensure Caddy is up and reload cleanly
$COMPOSE up -d caddy
$COMPOSE exec -T caddy caddy reload --config /etc/caddy/Caddyfile

echo "==> Traffic switched to app-${TARGET}. Draining and stopping app-${ACTIVE}..."
sleep 3
$COMPOSE --profile "$ACTIVE" stop "app-${ACTIVE}" >/dev/null 2>&1 || true
$COMPOSE --profile "$ACTIVE" rm -f "app-${ACTIVE}" >/dev/null 2>&1 || true

# Clean up old single-container app if present from initial setup
docker rm -f tabletop-platform-app-1 >/dev/null 2>&1 || true

# Prune dangling images to keep NVMe clean
docker image prune -f >/dev/null 2>&1 || true

echo "==> Blue-Green deploy complete! Live slot: ${TARGET}"
