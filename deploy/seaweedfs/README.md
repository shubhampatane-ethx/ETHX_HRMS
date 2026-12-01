# File storage on SeaweedFS

All files uploaded to ETHX HRMS (CVs, offer letters, employee documents, expense bills, policies, logos) are stored
in SeaweedFS on the HRMS server, in their own storage area and collection (`hrms`).

SeaweedFS is mounted over ERPNext's own file folders. ERPNext keeps working as before: it still decides who may open a
file, and nothing in the app needs to know where files are stored. The filer is only reachable from the server itself
(`127.0.0.1:8888`).

```
uploads -> ERPNext -> sites/<site>/private/files, public/files  (mounted from SeaweedFS)
                       -> SeaweedFS filer /hrms -> volume server -> /srv/ethx-storage
```

## One-time setup (on the HRMS server, about 10 minutes plus copying time)

1. **Find the site folder.** It holds `private/files` and `public/files`:
   ```bash
   sudo find / -path '*/sites/hr.ethxsoftcon.com/private/files' -maxdepth 8 2>/dev/null
   ```
   The site folder is that path without `/private/files`. Examples:
   - `/home/frappe/frappe-bench/sites/hr.ethxsoftcon.com` (bench install);
   - `/var/lib/docker/volumes/<project>_sites/_data/hr.ethxsoftcon.com` (Docker install).

2. **Get these files onto the server.** They are in the repo at `deploy/seaweedfs` (the server's checkout is at
   `~/HRMS/ETHX_HRMS`, after this branch is deployed). Install the tools they need:
   ```bash
   sudo apt install -y fuse3 rsync
   ```

3. **Run the setup.** It starts SeaweedFS, copies the existing files in, checks they all arrived, switches the site's
   folders over, installs a boot service and tests a file end to end. It stops at the first problem:
   ```bash
   cd ~/HRMS/ETHX_HRMS/deploy/seaweedfs
   sudo ./setup.sh /path/to/sites/hr.ethxsoftcon.com
   ```
   Optional settings, placed before the command:
   - `STORAGE_DIR=/data/ethx-storage`: put the storage on another disk (default `/srv/ethx-storage`);
   - `CACHE_MB=8192`: a bigger read cache (default 4096);
   - `RESTART_CMD="..."`: restart the backend automatically at the end.

4. **Restart the ERPNext backend** so it uses the new folders: restart the web and worker containers (Docker), or
   `bench restart`.

5. **Check it in the app:** open a candidate's CV and upload a test document. On the server,
   `curl -s http://127.0.0.1:8888/hrms/private/files/?pretty=y | head` lists the stored files.

## Day to day

- Status: `docker compose -f deploy/seaweedfs/docker-compose.yml ps` (all four services should be Up; `mount` healthy).
- Space used: `sudo du -sh /srv/ethx-storage`.
- Backup: back up `/srv/ethx-storage` (stop the stack first, or use a snapshot). The original files from before the
  switch stay on the disk under the mount until you remove them.
- After a reboot the `ethx-files` service brings everything back on its own (`systemctl status ethx-files`).

## Switching back

```bash
sudo ./rollback.sh /path/to/sites/hr.ethxsoftcon.com
```
Files uploaded while SeaweedFS was in use are copied back to the disk first. Then restart the backend.

## Speed

- **Uploads:** the app now shrinks large photos and scans (JPEG/WebP over 1 MB, to at most 2400 px) before sending
  them. It also sends several files at once instead of one after another.
- **Opening files:** SeaweedFS keeps a local read cache (`CACHE_MB`), so files opened often are served from it.
  Large files are split into 4 MB chunks.
- Tested locally: writing and reading a 50 MB file through the mount took about 0.7 seconds each way.
