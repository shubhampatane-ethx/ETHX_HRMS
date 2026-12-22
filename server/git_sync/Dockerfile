# Bakes git_sync into the ERPNext image so every container (web, workers, scheduler) has it and it survives
# `docker compose up` recreating the containers. Build from this folder:
#   docker build --build-arg BASE_IMAGE=<image erpnext2-backend runs now> -t ethx/erpnext-gitsync:<tag> .
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
COPY --chown=frappe:frappe . /home/frappe/frappe-bench/apps/git_sync
# Same effect as an editable install, without needing pip or network inside the image.
RUN cd /home/frappe/frappe-bench \
 && SP=$(./env/bin/python -c "import sysconfig; print(sysconfig.get_paths()['purelib'])") \
 && echo /home/frappe/frappe-bench/apps/git_sync > "$SP/git_sync.pth" \
 && ./env/bin/python -c "import git_sync, git_sync.hooks; print('git_sync', git_sync.__version__)"
