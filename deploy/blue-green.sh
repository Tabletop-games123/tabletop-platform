#!/usr/bin/env bash
set -euo pipefail

# Deployment script for tabletop-platform supporting two modes:
#   - blue-green (default): zero-downtime switch with automatic rollback on failure
#   - force: hard cutover (stops active slots first, optionally flushes room keys in Redis,
#            then starts a fresh slot — ideal for breaking contracts or DB migrations)
#
# Usage:
#   ./deploy/blue-green.sh [image_tag] [--mode blue-green|force] [--flush-rooms]
#   DEPLOY_MODE=force FLUSH_ROOMS=true ./deploy/blue-green.sh [image_tag]

cd "$(dirname "$0")/.."

IMAGE_TAG=""
DEPLOY_MODE="${DEPLOY_MODE:-blue-green}"
FLUSH_ROOMS="${FLUSH_ROOMS:-false}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --mode)
      DEPLOY_MODE="${2:-blue-green}"
      shift 2
      ;;
    --mode=*)
      DEPLOY_MODE="${1#*=}"
      shift
      ;;
    --force)
      DEPLOY_MODE="force"
      shift
      ;;
    --flush-rooms)
      FLUSH_ROOMS="true"
      shift
      ;;
    *)
      if [ -z "$IMAGE_TAG" ]; then
        IMAGE_TAG="$1"
      fi
      shift
      ;;
  esac
done

if [ "$DEPLOY_MODE" != "blue-green" ] && [ "$DEPLOY_MODE" != "force" ]; then
  echo "!! Unknown DEPLOY_MODE: ${DEPLOY_MODE} (expected 'blue-green' or 'force')"
  exit 1
fi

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

echo "==> Deploy mode: ${DEPLOY_MODE} (flush_rooms=${FLUSH_ROOMS})"
echo "==> Active slot: ${ACTIVE}, target slot: ${TARGET}"

# Pull or build the image BEFORE stopping anything to keep cutover minimal
if [ -n "$IMAGE_TAG" ]; then
  export APP_IMAGE="$IMAGE_TAG"
  echo "==> Pulling ${APP_IMAGE}..."
  docker pull "$APP_IMAGE"
else
  export APP_IMAGE="tabletop-platform-app:latest"
  echo "==> Building local image..."
  $COMPOSE --profile "$TARGET" build "app-${TARGET}"
fi

if [ "$DEPLOY_MODE" = "force" ]; then
  echo "==> [FORCE] Stopping all running app slots (blue & green)..."
  $COMPOSE --profile blue --profile green stop app-blue app-green >/dev/null 2>&1 || true
  $COMPOSE --profile blue --profile green rm -f app-blue app-green >/dev/null 2>&1 || true
  docker rm -f tabletop-platform-app-1 >/dev/null 2>&1 || true

  if [ "$FLUSH_ROOMS" = "true" ]; then
    echo "==> [FORCE] Flushing room keys in Redis (preserving user sessions)..."
    $COMPOSE exec -T redis sh -c '
      redis-cli --scan --pattern "room:*" | while IFS= read -r key; do
        [ -n "$key" ] && redis-cli UNLINK "$key" >/dev/null
      done
      redis-cli UNLINK rooms:public >/dev/null
    ' || true
  fi

  echo "==> [FORCE] Starting fresh app-${TARGET}..."
  $COMPOSE --profile "$TARGET" up -d --no-deps --force-recreate "app-${TARGET}"
else
  echo "==> [BLUE-GREEN] Starting app-${TARGET} alongside app-${ACTIVE}..."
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
    echo "!! Target app-${TARGET} became unhealthy!"
    docker logs --tail 40 "$CONTAINER_ID" || true
    if [ "$DEPLOY_MODE" = "blue-green" ]; then
      echo "!! Rolling back (keeping app-${ACTIVE} live)..."
      $COMPOSE --profile "$TARGET" stop "app-${TARGET}" || true
    fi
    exit 1
  fi
  sleep 2
done

if [ "$HEALTHY" -ne 1 ]; then
  echo "!! Timed out waiting for app-${TARGET} healthcheck!"
  docker logs --tail 40 "$CONTAINER_ID" || true
  if [ "$DEPLOY_MODE" = "blue-green" ]; then
    echo "!! Rolling back (keeping app-${ACTIVE} live)..."
    $COMPOSE --profile "$TARGET" stop "app-${TARGET}" || true
  fi
  exit 1
fi

echo "==> Target app-${TARGET} is healthy! Switching Caddy upstream..."
printf 'reverse_proxy app-%s:3001\n' "$TARGET" > "$UPSTREAM_FILE"

# Ensure Caddy is up and reload cleanly
$COMPOSE up -d caddy
$COMPOSE exec -T caddy caddy reload --config /etc/caddy/Caddyfile

if [ "$DEPLOY_MODE" = "blue-green" ]; then
  echo "==> Traffic switched to app-${TARGET}. Draining and stopping app-${ACTIVE}..."
  sleep 3
  $COMPOSE --profile "$ACTIVE" stop "app-${ACTIVE}" >/dev/null 2>&1 || true
  $COMPOSE --profile "$ACTIVE" rm -f "app-${ACTIVE}" >/dev/null 2>&1 || true
fi

# Clean up old single-container app if present from initial setup
docker rm -f tabletop-platform-app-1 >/dev/null 2>&1 || true

# Prune dangling images to keep NVMe clean
docker image prune -f >/dev/null 2>&1 || true

echo "==> Deploy (${DEPLOY_MODE}) complete! Live slot: ${TARGET}"
