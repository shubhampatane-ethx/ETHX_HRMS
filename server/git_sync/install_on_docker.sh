#!/usr/bin/env bash
# Installs (or updates) git_sync on the Docker ERPNext (erpnext2). Run on the server as root, from anywhere:
#   bash ~/HRMS/ETHX_HRMS/server/git_sync/install_on_docker.sh
# It bakes the app into an image built on top of the one erpnext2 runs now, points every erpnext2 service that uses
# that image at the new one (through an override file the compose project always loads), then installs the app on the
# site. Re-run it after pulling a new version of git_sync. Undo: see the end of this file.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND="${BACKEND:-erpnext2-backend}"
SITE="${SITE:-erp2.local}"
NEW_TAG="ethx/erpnext-gitsync:$(date +%Y%m%d%H%M)"

CUR_IMAGE=$(docker inspect "$BACKEND" --format '{{.Config.Image}}')
COMPOSE_DIR=$(docker inspect "$BACKEND" --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}')
COMPOSE_FILES=$(docker inspect "$BACKEND" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
PROJECT=$(docker inspect "$BACKEND" --format '{{index .Config.Labels "com.docker.compose.project"}}')
OVERRIDE="$COMPOSE_DIR/git_sync.override.yaml"

# The base is the image without git_sync: on a re-run, reuse the base recorded the first time.
BASE_FILE="$COMPOSE_DIR/.git_sync_base_image"
if [[ "$CUR_IMAGE" == ethx/erpnext-gitsync:* ]]; then
  BASE_IMAGE=$(cat "$BASE_FILE")
else
  BASE_IMAGE="$CUR_IMAGE"; echo "$BASE_IMAGE" > "$BASE_FILE"
fi
echo "compose project : $PROJECT ($COMPOSE_DIR)"
echo "compose files   : $COMPOSE_FILES"
echo "base image      : $BASE_IMAGE"
echo "new image       : $NEW_TAG"

docker build --build-arg BASE_IMAGE="$BASE_IMAGE" -t "$NEW_TAG" "$APP_DIR"

# Every service of the project running the base (or an earlier git_sync) image gets the new one.
mapfile -t SERVICES < <(docker ps -a --filter "label=com.docker.compose.project=$PROJECT" \
  --format '{{.Label "com.docker.compose.service"}} {{.Image}}' \
  | awk -v b="$BASE_IMAGE" '$2==b || $2 ~ /^ethx\/erpnext-gitsync:/ {print $1}' | sort -u)
[[ ${#SERVICES[@]} -gt 0 ]] || { echo "No services found running $BASE_IMAGE"; exit 1; }
echo "services        : ${SERVICES[*]}"
{ echo "services:"; for s in "${SERVICES[@]}"; do echo "  $s:"; echo "    image: $NEW_TAG"; done; } > "$OVERRIDE"

# Make plain `docker compose ...` in that folder always load the override (so a later `up` doesn't drop the app).
FILES="${COMPOSE_FILES//,/:}"
[[ "$FILES" == *git_sync.override.yaml* ]] || FILES="$FILES:$OVERRIDE"
touch "$COMPOSE_DIR/.env"
if grep -q '^COMPOSE_FILE=' "$COMPOSE_DIR/.env"; then
  sed -i "s#^COMPOSE_FILE=.*#COMPOSE_FILE=$FILES#" "$COMPOSE_DIR/.env"
else
  echo "COMPOSE_FILE=$FILES" >> "$COMPOSE_DIR/.env"
fi

cd "$COMPOSE_DIR"
docker compose up -d --no-deps "${SERVICES[@]}"
sleep 10

docker exec "$BACKEND" bash -lc "cd /home/frappe/frappe-bench/sites && sed -i -e '\$a\\' apps.txt && (grep -qx git_sync apps.txt || echo git_sync >> apps.txt)"
docker exec "$BACKEND" bash -lc "cd /home/frappe/frappe-bench && (bench --site $SITE list-apps | grep -q git_sync || bench --site $SITE install-app git_sync) && bench --site $SITE migrate"
docker exec "$BACKEND" bash -lc "cd /home/frappe/frappe-bench && bench --site $SITE list-apps"
echo
echo "Done. Every erpnext2 container now runs $NEW_TAG."
# Undo: in $COMPOSE_DIR remove git_sync.override.yaml from COMPOSE_FILE in .env, then first run
#   docker exec $BACKEND bench --site $SITE uninstall-app git_sync --yes
# and only then `docker compose up -d` (a site with git_sync installed must not run on an image without it).
