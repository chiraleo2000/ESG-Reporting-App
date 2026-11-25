#!/usr/bin/env bash
# Upgrades an existing Docker PostgreSQL volume (e.g. PG 16/18) to the target
# major version configured in Docker Compose (e.g. pgvector/pgvector:pg19)
# while retaining all existing databases, roles, and data.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "${SCRIPT_DIR}/common.sh"

COMPOSE_FILE="${1:-docker-compose.yml}"
SERVICE="${2:-postgres}"
KEEP_SAFETY_VOLUME="${KEEP_SAFETY_VOLUME:-true}"

require_docker
ensure_backups_dir
load_postgres_compose_config "${COMPOSE_FILE}" "${SERVICE}"

LAYOUT_INFO="$(get_volume_pg_layout "${PG_VOLUME}")"
LAYOUT="${LAYOUT_INFO%%:*}"
OLD_MAJOR="${LAYOUT_INFO#*:}"
TARGET_MAJOR="$(printf '%s' "${PG_IMAGE}" | sed -nE 's/.*(?:pg|:)([0-9]+).*/\1/p')"
TARGET_MAJOR="${TARGET_MAJOR:-19}"

echo_banner "PostgreSQL Docker Upgrade (${PG_VOLUME})"

if [[ "${LAYOUT}" == "none" || -z "${OLD_MAJOR}" ]]; then
  echo "Volume '${PG_VOLUME}' does not exist or is empty. Starting '${PG_SERVICE}' directly..."
  docker compose -f "${RESOLVED_COMPOSE_FILE}" up -d "${PG_SERVICE}"
  exit 0
fi

if [[ "${OLD_MAJOR}" -ge "${TARGET_MAJOR}" && "${LAYOUT}" == "pg18plus" ]]; then
  echo "Volume '${PG_VOLUME}' is already on PostgreSQL ${OLD_MAJOR} (${PG_MOUNT_TARGET})."
  docker compose -f "${RESOLVED_COMPOSE_FILE}" up -d "${PG_SERVICE}"
  wait_postgres_ready "${PG_CONTAINER}" "${PG_USER}" "${PG_DB}"
  exit 0
fi

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OLD_IMAGE="pgvector/pgvector:pg${OLD_MAJOR}"
DUMP_FILE="${BACKUPS_DIR}/${PG_VOLUME}_pg${OLD_MAJOR}_pre_upgrade_${TIMESTAMP}.sql"
SAFETY_VOL="${PG_VOLUME}_pg${OLD_MAJOR}_backup_${TIMESTAMP}"

echo "Detected PostgreSQL ${OLD_MAJOR} (layout: ${LAYOUT}) in volume '${PG_VOLUME}'."
echo "Step 1/6: Stopping container '${PG_CONTAINER}'..."
if is_container_running "${PG_CONTAINER}"; then
  docker stop "${PG_CONTAINER}" >/dev/null
fi

echo "Step 2/6: Dumping full cluster from ${OLD_IMAGE} to '${DUMP_FILE}'..."
OLD_MOUNT="/var/lib/postgresql"
if [[ "${LAYOUT}" == "root" ]]; then
  OLD_MOUNT="/var/lib/postgresql/data"
fi

DUMP_CONTAINER="esg-pg-dump-${TIMESTAMP}"
docker run -d --rm --name "${DUMP_CONTAINER}" -v "${PG_VOLUME}:${OLD_MOUNT}" "${OLD_IMAGE}" >/dev/null
wait_postgres_ready "${DUMP_CONTAINER}" "${PG_USER}" "postgres"
docker exec "${DUMP_CONTAINER}" pg_dumpall -U "${PG_USER}" -f /tmp/pre_upgrade_dump.sql
docker cp "${DUMP_CONTAINER}:/tmp/pre_upgrade_dump.sql" "${DUMP_FILE}"
docker stop "${DUMP_CONTAINER}" >/dev/null

if [[ ! -s "${DUMP_FILE}" ]]; then
  echo "Error: Pre-upgrade dump '${DUMP_FILE}' is empty. Aborting without modifying volume." >&2
  exit 1
fi

if [[ "${KEEP_SAFETY_VOLUME}" == "true" ]]; then
  echo "Step 3/6: Preserving raw PG ${OLD_MAJOR} volume copy in '${SAFETY_VOL}'..."
  docker volume create "${SAFETY_VOL}" >/dev/null
  docker run --rm -v "${PG_VOLUME}:/from:ro" -v "${SAFETY_VOL}:/to" alpine sh -c "cp -a /from/. /to/"
else
  echo "Step 3/6: Skipping safety volume copy (SQL dump saved at '${DUMP_FILE}')."
fi

echo "Step 4/6: Recreating '${PG_VOLUME}' for PostgreSQL 18 layout..."
docker rm -f "${PG_CONTAINER}" >/dev/null 2>&1 || true
docker volume rm "${PG_VOLUME}" >/dev/null
docker volume create \
  --label "com.docker.compose.project=${PG_PROJECT}" \
  --label "com.docker.compose.volume=${PG_VOLUME_KEY}" \
  "${PG_VOLUME}" >/dev/null

echo "Step 5/6: Initializing ${PG_IMAGE} and restoring data..."
INIT_CONTAINER="esg-pg18-init-${TIMESTAMP}"
docker run -d --rm --name "${INIT_CONTAINER}" \
  -v "${PG_VOLUME}:/var/lib/postgresql" \
  -e "POSTGRES_USER=${PG_USER}" \
  -e "POSTGRES_PASSWORD=${PG_PASSWORD}" \
  "${PG_IMAGE}" >/dev/null

cleanup_init() {
  docker stop "${INIT_CONTAINER}" >/dev/null 2>&1 || true
}
trap cleanup_init EXIT

wait_postgres_ready "${INIT_CONTAINER}" "${PG_USER}" "postgres"
docker cp "${DUMP_FILE}" "${INIT_CONTAINER}:/tmp/pre_upgrade_dump.sql"
docker exec "${INIT_CONTAINER}" psql -U "${PG_USER}" -d postgres -v ON_ERROR_STOP=0 -f /tmp/pre_upgrade_dump.sql >/dev/null
docker exec "${INIT_CONTAINER}" rm -f /tmp/pre_upgrade_dump.sql >/dev/null 2>&1 || true
docker stop "${INIT_CONTAINER}" >/dev/null
trap - EXIT

echo "Step 6/6: Starting '${PG_SERVICE}' via Docker Compose and verifying..."
docker compose -f "${RESOLVED_COMPOSE_FILE}" up -d --force-recreate "${PG_SERVICE}"
wait_postgres_ready "${PG_CONTAINER}" "${PG_USER}" "${PG_DB}"

docker exec "${PG_CONTAINER}" psql -U "${PG_USER}" -d "${PG_DB}" -c "SELECT version();"
docker exec "${PG_CONTAINER}" psql -U "${PG_USER}" -d "${PG_DB}" -c "SELECT extname, extversion FROM pg_extension ORDER BY extname;"
echo "Upgrade complete! SQL backup retained at: ${DUMP_FILE}"
if [[ "${KEEP_SAFETY_VOLUME}" == "true" ]]; then
  echo "Safety PG ${OLD_MAJOR} volume retained: ${SAFETY_VOL} (remove later with: docker volume rm ${SAFETY_VOL})"
fi
