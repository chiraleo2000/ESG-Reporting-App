#!/usr/bin/env bash
# Restores a UTF-8 SQL dump into the running Docker PostgreSQL container.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "${SCRIPT_DIR}/common.sh"

BACKUP_FILE="${1:?Usage: $0 <backup.sql> [compose-file] [service]}"
COMPOSE_FILE="${2:-docker-compose.yml}"
SERVICE="${3:-postgres}"

if [[ ! -f "${BACKUP_FILE}" ]]; then
  echo "Error: Backup file '${BACKUP_FILE}' not found." >&2
  exit 1
fi

require_docker
load_postgres_compose_config "${COMPOSE_FILE}" "${SERVICE}"

if ! is_container_running "${PG_CONTAINER}"; then
  echo "Error: Container '${PG_CONTAINER}' is not running. Start it with: docker compose -f \"${RESOLVED_COMPOSE_FILE}\" up -d ${PG_SERVICE}" >&2
  exit 1
fi

echo_banner "Restoring PostgreSQL backup into ${PG_CONTAINER}"
wait_postgres_ready "${PG_CONTAINER}" "${PG_USER}" "postgres"

docker cp "${BACKUP_FILE}" "${PG_CONTAINER}:/tmp/esg_pg_restore.sql"
cleanup() {
  docker exec "${PG_CONTAINER}" rm -f /tmp/esg_pg_restore.sql >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker exec "${PG_CONTAINER}" psql -U "${PG_USER}" -d postgres -v ON_ERROR_STOP=0 -f /tmp/esg_pg_restore.sql
echo "Restore completed from: ${BACKUP_FILE}"
