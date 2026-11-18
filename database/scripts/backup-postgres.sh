#!/usr/bin/env bash
# Creates a UTF-8 SQL cluster dump (pg_dumpall) from the Docker PostgreSQL service or volume.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "${SCRIPT_DIR}/common.sh"

COMPOSE_FILE="${1:-docker-compose.yml}"
SERVICE="${2:-postgres}"
OUTPUT_FILE="${3:-}"

require_docker
ensure_backups_dir
load_postgres_compose_config "${COMPOSE_FILE}" "${SERVICE}"

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
if [[ -z "${OUTPUT_FILE}" ]]; then
  OUTPUT_FILE="${BACKUPS_DIR}/${PG_VOLUME}_${TIMESTAMP}.sql"
fi

echo_banner "Backing up PostgreSQL (${PG_VOLUME})"

TEMP_CONTAINER=""
TARGET_CONTAINER="${PG_CONTAINER}"

cleanup() {
  if [[ -n "${TEMP_CONTAINER}" ]]; then
    docker stop "${TEMP_CONTAINER}" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

if ! is_container_running "${PG_CONTAINER}"; then
  LAYOUT_INFO="$(get_volume_pg_layout "${PG_VOLUME}")"
  LAYOUT="${LAYOUT_INFO%%:*}"
  MAJOR="${LAYOUT_INFO#*:}"
  if [[ -z "${MAJOR}" || "${LAYOUT}" == "none" ]]; then
    echo "Error: Volume '${PG_VOLUME}' does not exist or has no initialized PostgreSQL data." >&2
    exit 1
  fi

  SOURCE_IMAGE="pgvector/pgvector:pg${MAJOR}"
  MOUNT_PATH="/var/lib/postgresql"
  if [[ "${LAYOUT}" == "root" ]]; then
    MOUNT_PATH="/var/lib/postgresql/data"
  fi
  TEMP_CONTAINER="esg-pg-backup-${TIMESTAMP}"
  TARGET_CONTAINER="${TEMP_CONTAINER}"

  echo "Container '${PG_CONTAINER}' is stopped; starting temporary '${SOURCE_IMAGE}' reader..."
  docker run -d --rm --name "${TEMP_CONTAINER}" -v "${PG_VOLUME}:${MOUNT_PATH}" "${SOURCE_IMAGE}" >/dev/null
  wait_postgres_ready "${TEMP_CONTAINER}" "${PG_USER}" "postgres"
fi

docker exec "${TARGET_CONTAINER}" pg_dumpall -U "${PG_USER}" -f /tmp/esg_pg_backup.sql
docker cp "${TARGET_CONTAINER}:/tmp/esg_pg_backup.sql" "${OUTPUT_FILE}"
docker exec "${TARGET_CONTAINER}" rm -f /tmp/esg_pg_backup.sql >/dev/null 2>&1 || true

if [[ ! -s "${OUTPUT_FILE}" ]]; then
  echo "Error: Backup file '${OUTPUT_FILE}' is empty." >&2
  exit 1
fi

echo "Backup saved: ${OUTPUT_FILE}"
