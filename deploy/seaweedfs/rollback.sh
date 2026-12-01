#!/usr/bin/env bash
# Switch ETHX HRMS file storage back from SeaweedFS to the local disk.
#
#   sudo ./rollback.sh <site folder>
#
# Files uploaded while SeaweedFS was in use are copied back to the disk first, so nothing is lost. SeaweedFS keeps
# running with its data until you stop it (docker compose -f docker-compose.yml down).
set -euo pipefail

SITE_DIR="${1:-}"
MOUNT_DIR="${MOUNT_DIR:-/mnt/ethx-files}"
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Run as root (sudo)."
[ -n "$SITE_DIR" ] || die "Give the site folder, e.g. sudo ./rollback.sh /home/frappe/frappe-bench/sites/hr.ethxsoftcon.com"
SITE_DIR="$(cd "$SITE_DIR" && pwd)"
grep -q " $SITE_DIR/private/files fuse" /proc/mounts || die "The site's files aren't on SeaweedFS - nothing to roll back."

systemctl disable --now ethx-files.service 2>/dev/null || true
for k in private public; do
  OWNER="$(stat -c '%u:%g' "$MOUNT_DIR/$k/files")"
  umount "$SITE_DIR/$k/files" 2>/dev/null || true
  echo "Copying $k files uploaded since the switch back to the disk"
  rsync -a "$MOUNT_DIR/$k/files/" "$SITE_DIR/$k/files/"
  chown -R "$OWNER" "$SITE_DIR/$k/files"
done
echo "Done. Restart the ERPNext backend so it uses the local folders again."
