#!/usr/bin/env bash
# Move ETHX HRMS file storage (CVs, offer letters, employee documents, receipts, every upload) onto SeaweedFS.
#
#   sudo ./setup.sh <site folder>
#   e.g. sudo ./setup.sh /home/frappe/frappe-bench/sites/hr.ethxsoftcon.com
#        sudo ./setup.sh /var/lib/docker/volumes/frappe_docker_sites/_data/hr.ethxsoftcon.com
#
# What it does, in order (it stops at the first problem and changes nothing it hasn't checked):
#   1. starts SeaweedFS (docker-compose.yml) with its data in STORAGE_DIR and mounts it at MOUNT_DIR;
#   2. copies the existing private and public files into SeaweedFS and checks every file arrived;
#   3. mounts SeaweedFS over the site's private/files and public/files folders. The original files stay on the disk
#      underneath as a backup (rollback.sh switches back);
#   4. installs a boot service so the mounts come back after a restart;
#   5. writes a test file through the site folder and reads it back from SeaweedFS.
#
# Settings (environment variables): STORAGE_DIR (/srv/ethx-storage), MOUNT_DIR (/mnt/ethx-files), CACHE_MB (4096),
# RESTART_CMD - the command that restarts the ERPNext backend, run at the end so it sees the new folders
# (e.g. RESTART_CMD="docker compose -f /opt/frappe_docker/pwd.yml restart" or "sudo supervisorctl restart all").
set -euo pipefail

SITE_DIR="${1:-}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export STORAGE_DIR="${STORAGE_DIR:-/srv/ethx-storage}"
export MOUNT_DIR="${MOUNT_DIR:-/mnt/ethx-files}"
export CACHE_MB="${CACHE_MB:-4096}"
UNIT=/etc/systemd/system/ethx-files.service

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Run as root (sudo)."
[ -n "$SITE_DIR" ] || die "Give the site folder, e.g. sudo ./setup.sh /home/frappe/frappe-bench/sites/hr.ethxsoftcon.com"
SITE_DIR="$(cd "$SITE_DIR" && pwd)"
for k in private public; do [ -d "$SITE_DIR/$k/files" ] || die "$SITE_DIR/$k/files not found - is this the site folder?"; done
[ -e /dev/fuse ] || die "/dev/fuse is missing. Install fuse3 (apt install fuse3) and try again."
docker compose version >/dev/null 2>&1 || die "docker compose is not available."
command -v rsync >/dev/null || die "rsync is not installed (apt install rsync)."
if grep -q " $SITE_DIR/private/files fuse" /proc/mounts; then die "The site's files are already on SeaweedFS."; fi

OWNER="$(stat -c '%u:%g' "$SITE_DIR/private/files")"
echo "Site folder:   $SITE_DIR (files owned by $OWNER)"
echo "Storage area:  $STORAGE_DIR"
echo "Mount point:   $MOUNT_DIR"
echo "Free space:    $(df -h --output=avail "$(dirname "$STORAGE_DIR")" | tail -1 | tr -d ' ') where the storage area goes"
echo "Files now:     $(du -sh "$SITE_DIR/private/files" | cut -f1) private, $(du -sh "$SITE_DIR/public/files" | cut -f1) public"

say "1/5 Starting SeaweedFS"
mkdir -p "$STORAGE_DIR"/{master,volume,filer,cache} "$MOUNT_DIR"
# The mount point must be a shared mount so the FUSE mount made inside the container shows up on the host.
if ! findmnt -no PROPAGATION "$MOUNT_DIR" 2>/dev/null | grep -q shared; then
  mountpoint -q "$MOUNT_DIR" || mount --bind "$MOUNT_DIR" "$MOUNT_DIR"
  mount --make-rshared "$MOUNT_DIR"
fi
docker compose -f "$HERE/docker-compose.yml" up -d
for _ in $(seq 1 60); do grep -q " $MOUNT_DIR fuse" /proc/mounts && break; sleep 2; done
grep -q " $MOUNT_DIR fuse" /proc/mounts || die "SeaweedFS didn't mount at $MOUNT_DIR. See: docker compose -f $HERE/docker-compose.yml logs mount"

say "2/5 Copying existing files into SeaweedFS"
for k in private public; do
  mkdir -p "$MOUNT_DIR/$k/files"
  rsync -a --info=progress2 "$SITE_DIR/$k/files/" "$MOUNT_DIR/$k/files/"
  # A second pass picks up anything uploaded while the first one ran.
  rsync -a "$SITE_DIR/$k/files/" "$MOUNT_DIR/$k/files/"
  src_n=$(find "$SITE_DIR/$k/files" -type f | wc -l); dst_n=$(find "$MOUNT_DIR/$k/files" -type f | wc -l)
  src_b=$(du -sb --apparent-size "$SITE_DIR/$k/files" | cut -f1); dst_b=$(du -sb --apparent-size "$MOUNT_DIR/$k/files" | cut -f1)
  echo "$k: $src_n files ($src_b bytes) on disk, $dst_n files ($dst_b bytes) in SeaweedFS"
  [ "$dst_n" -ge "$src_n" ] || die "Not every $k file was copied - nothing has been switched over."
  chown -R "$OWNER" "$MOUNT_DIR/$k"
done

say "3/5 Switching the site's file folders to SeaweedFS"
for k in private public; do mount --bind "$MOUNT_DIR/$k/files" "$SITE_DIR/$k/files"; done
grep -q " $SITE_DIR/private/files fuse" /proc/mounts || die "The switch-over didn't take effect."

say "4/5 Keeping it after a reboot"
cat > "$UNIT" <<EOF
[Unit]
Description=ETHX HRMS file storage on SeaweedFS
After=docker.service network-online.target
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
Environment=STORAGE_DIR=$STORAGE_DIR MOUNT_DIR=$MOUNT_DIR CACHE_MB=$CACHE_MB
ExecStartPre=/bin/sh -c 'mountpoint -q $MOUNT_DIR || mount --bind $MOUNT_DIR $MOUNT_DIR; mount --make-rshared $MOUNT_DIR'
ExecStart=/usr/bin/docker compose -f $HERE/docker-compose.yml up -d
ExecStartPost=/bin/sh -c 'for i in \$(seq 1 60); do grep -q " $MOUNT_DIR fuse" /proc/mounts && break; sleep 2; done; for k in private public; do grep -q " $SITE_DIR/\$k/files fuse" /proc/mounts || mount --bind $MOUNT_DIR/\$k/files $SITE_DIR/\$k/files; done'
ExecStop=/bin/sh -c 'for k in private public; do umount $SITE_DIR/\$k/files 2>/dev/null || true; done'

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable ethx-files.service >/dev/null
echo "Boot service installed: ethx-files.service"

say "5/5 Checking a file written through the site folder lands in SeaweedFS"
probe=".ethx-storage-check-$(date +%s).txt"
echo "ok" > "$SITE_DIR/private/files/$probe"
sleep 1
got=$(curl -s "http://127.0.0.1:8888/hrms/private/files/$probe" || true)
rm -f "$SITE_DIR/private/files/$probe"
[ "$got" = "ok" ] || die "The test file didn't reach SeaweedFS (got: '$got')."
echo "OK - files written by ERPNext are stored in SeaweedFS."

if [ -n "${RESTART_CMD:-}" ]; then
  say "Restarting the ERPNext backend so it uses the new folders"
  sh -c "$RESTART_CMD"
else
  echo
  echo "Now restart the ERPNext backend (web and worker containers, or 'bench restart') so it uses the new folders."
fi
echo
echo "Done. The original files are still on the disk under the mount, as a backup. To switch back: sudo $HERE/rollback.sh $SITE_DIR"
