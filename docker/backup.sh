#!/usr/bin/env bash
# Nightly hot backup for Anson's Christmas Tree (SQLite WAL + photos + voices archive).
#
# Cron example (runs daily at 03:15 UTC):
#   15 3 * * * /opt/anson-tree/docker/backup.sh >> /var/log/xtree-backup.log 2>&1
#
# Optional off-site upload (requires configured rclone remote):
#   15 3 * * * RCLONE_REMOTE=r2:xtree-backups /opt/anson-tree/docker/backup.sh
#
# Restore drill:
#   1. Stop app:       docker compose -f docker/compose.yml stop app
#   2. Copy DB back:   docker compose -f docker/compose.yml cp backups/xtree-YYYYMMDD-HHMMSS.db app:/data/xtree.db
#   3. Restore photos: mkdir -p /tmp/restore-photos && tar -xzf backups/photos-YYYYMMDD-HHMMSS.tar.gz -C /tmp/restore-photos
#      docker compose -f docker/compose.yml cp /tmp/restore-photos/photos/. app:/data/photos/
#   4. Restore voices: mkdir -p /tmp/restore-voices && tar -xzf backups/voices-YYYYMMDD-HHMMSS.tar.gz -C /tmp/restore-voices
#      docker compose -f docker/compose.yml cp /tmp/restore-voices/voices/. app:/data/voices/
#   5. Fix WAL & owner (required because app runs as USER node):
#      docker compose -f docker/compose.yml run --rm --user root --no-deps --entrypoint sh app -c "rm -f /data/xtree.db-wal /data/xtree.db-shm && chown -R node:node /data"
#   6. Start app:      docker compose -f docker/compose.yml start app
#   7. Verify health:  curl -fsS https://YOUR_DOMAIN/api/health

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${SCRIPT_DIR}/compose.yml}"
BACKUP_DIR="${BACKUP_DIR:-${SCRIPT_DIR}/backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
RCLONE_REMOTE="${RCLONE_REMOTE:-}"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"

DB_BACKUP="${BACKUP_DIR}/xtree-${TIMESTAMP}.db"
PHOTOS_BACKUP="${BACKUP_DIR}/photos-${TIMESTAMP}.tar.gz"
VOICES_BACKUP="${BACKUP_DIR}/voices-${TIMESTAMP}.tar.gz"
TMP_DB_BACKUP="${DB_BACKUP}.tmp"
TMP_PHOTOS_BACKUP="${PHOTOS_BACKUP}.tmp"
TMP_VOICES_BACKUP="${VOICES_BACKUP}.tmp"
TMP_DB_IN_CONTAINER="/tmp/xtree-backup-${TIMESTAMP}.db"

cleanup() {
  local exit_code=$?
  docker compose -f "${COMPOSE_FILE}" exec -T app rm -f "${TMP_DB_IN_CONTAINER}" >/dev/null 2>&1 || true
  rm -f "${TMP_DB_BACKUP}" "${TMP_PHOTOS_BACKUP}" "${TMP_VOICES_BACKUP}"
  if [[ ${exit_code} -ne 0 ]]; then
    echo "[backup] ERROR: backup aborted (exit ${exit_code})" >&2
  fi
}
trap cleanup EXIT

mkdir -p "${BACKUP_DIR}"

echo "[backup] ${TIMESTAMP} starting SQLite WAL hot snapshot..."
docker compose -f "${COMPOSE_FILE}" exec -T app \
  sqlite3 /data/xtree.db ".backup '${TMP_DB_IN_CONTAINER}'"
docker compose -f "${COMPOSE_FILE}" cp "app:${TMP_DB_IN_CONTAINER}" "${TMP_DB_BACKUP}"

if [[ ! -s "${TMP_DB_BACKUP}" ]]; then
  echo "[backup] ERROR: database snapshot is empty: ${DB_BACKUP}" >&2
  exit 1
fi

echo "[backup] archiving /data/photos..."
docker compose -f "${COMPOSE_FILE}" exec -T app \
  sh -c 'mkdir -p /data/photos && tar -czf - -C /data photos' > "${TMP_PHOTOS_BACKUP}"

if [[ ! -s "${TMP_PHOTOS_BACKUP}" ]]; then
  echo "[backup] ERROR: photos archive is empty: ${PHOTOS_BACKUP}" >&2
  exit 1
fi

echo "[backup] archiving /data/voices..."
docker compose -f "${COMPOSE_FILE}" exec -T app \
  sh -c 'mkdir -p /data/voices && tar -czf - -C /data voices' > "${TMP_VOICES_BACKUP}"

if [[ ! -s "${TMP_VOICES_BACKUP}" ]]; then
  echo "[backup] ERROR: voices archive is empty: ${VOICES_BACKUP}" >&2
  exit 1
fi

mv "${TMP_DB_BACKUP}" "${DB_BACKUP}"
mv "${TMP_PHOTOS_BACKUP}" "${PHOTOS_BACKUP}"
mv "${TMP_VOICES_BACKUP}" "${VOICES_BACKUP}"

if [[ -n "${RCLONE_REMOTE}" ]]; then
  if command -v rclone >/dev/null 2>&1; then
    echo "[backup] uploading to ${RCLONE_REMOTE}..."
    rclone copy "${DB_BACKUP}" "${RCLONE_REMOTE}"
    rclone copy "${PHOTOS_BACKUP}" "${RCLONE_REMOTE}"
    rclone copy "${VOICES_BACKUP}" "${RCLONE_REMOTE}"
  else
    echo "[backup] WARNING: RCLONE_REMOTE is set but rclone is not installed" >&2
  fi
fi

echo "[backup] pruning backups older than ${KEEP_DAYS} days..."
find "${BACKUP_DIR}" -type f \( -name 'xtree-*.db' -o -name 'photos-*.tar.gz' -o -name 'voices-*.tar.gz' \) -mtime +"${KEEP_DAYS}" -delete

echo "[backup] done: ${DB_BACKUP}, ${PHOTOS_BACKUP}, ${VOICES_BACKUP}"
