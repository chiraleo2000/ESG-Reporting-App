#!/usr/bin/env bash
# Shared helpers for Docker PostgreSQL backup, restore, and upgrade scripts.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATABASE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
APP_ROOT="$(cd "${DATABASE_DIR}/.." && pwd)"
BACKUPS_DIR="${DATABASE_DIR}/backups"

ensure_backups_dir() {
  mkdir -p "${BACKUPS_DIR}"
}

require_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    echo "Error: docker CLI not found. Install Docker and retry." >&2
    exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "Error: Docker daemon is not running." >&2
    exit 1
  fi
}

resolve_compose_file() {
  local compose_file="$1"
  if [[ -f "${compose_file}" ]]; then
    cd "$(dirname "${compose_file}")" && echo "$(pwd)/$(basename "${compose_file}")"
  elif [[ -f "${APP_ROOT}/${compose_file}" ]]; then
    echo "${APP_ROOT}/${compose_file}"
  else
    echo "Error: Compose file '${compose_file}' not found." >&2
    exit 1
  fi
}

load_postgres_compose_config() {
  local compose_file="${1:-docker-compose.yml}"
  local service="${2:-postgres}"
  RESOLVED_COMPOSE_FILE="$(resolve_compose_file "${compose_file}")"

  local json
  json="$(docker compose -f "${RESOLVED_COMPOSE_FILE}" config --format json)"

  eval "$(node -e '
    const cfg = JSON.parse(process.argv[1]);
    const svcName = process.argv[2];
    const svc = (cfg.services || {})[svcName];
    if (!svc) { console.error("Service not found: " + svcName); process.exit(1); }
    const vol = (svc.volumes || []).find(v => v.type === "volume");
    if (!vol) { console.error("No named volume on service: " + svcName); process.exit(1); }
    const volDef = (cfg.volumes || {})[vol.source] || {};
    const volName = volDef.name || (cfg.name + "_" + vol.source);
    const env = svc.environment || {};
    const q = (v) => JSON.stringify(String(v ?? ""));
    console.log("PG_PROJECT=" + q(cfg.name));
    console.log("PG_SERVICE=" + q(svcName));
    console.log("PG_CONTAINER=" + q(svc.container_name || (cfg.name + "-" + svcName + "-1")));
    console.log("PG_IMAGE=" + q(svc.image || "pgvector/pgvector:pg18"));
    console.log("PG_VOLUME_KEY=" + q(vol.source));
    console.log("PG_VOLUME=" + q(volName));
    console.log("PG_MOUNT_TARGET=" + q(vol.target || "/var/lib/postgresql"));
    console.log("PG_USER=" + q(env.POSTGRES_USER || "postgres"));
    console.log("PG_PASSWORD=" + q(env.POSTGRES_PASSWORD || ""));
    console.log("PG_DB=" + q(env.POSTGRES_DB || "esg_reporting"));
  ' "${json}" "${service}")"
}

get_volume_pg_layout() {
  local volume_name="$1"
  if ! docker volume inspect "${volume_name}" >/dev/null 2>&1; then
    echo "none:"
    return 0
  fi

  docker run --rm -v "${volume_name}:/vol:ro" alpine sh -c '
    for f in /vol/*/docker/PG_VERSION; do
      if [ -f "$f" ]; then
        echo "pg18plus:$(cat "$f")"
        exit 0
      fi
    done
    if [ -f /vol/PG_VERSION ]; then
      echo "root:$(cat /vol/PG_VERSION)"
    elif [ -f /vol/data/PG_VERSION ]; then
      echo "data:$(cat /vol/data/PG_VERSION)"
    else
      echo "empty:"
    fi
  '
}

is_container_running() {
  local container_name="$1"
  local running
  running="$(docker inspect -f '{{.State.Running}}' "${container_name}" 2>/dev/null || echo "false")"
  [[ "${running}" == "true" ]]
}

wait_postgres_ready() {
  local container_name="$1"
  local pg_user="$2"
  local pg_db="${3:-postgres}"
  local timeout="${4:-60}"
  local elapsed=0

  while (( elapsed < timeout )); do
    if docker exec "${container_name}" pg_isready -U "${pg_user}" -d "${pg_db}" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
    elapsed=$((elapsed + 2))
  done

  echo "Error: Timed out waiting for PostgreSQL in '${container_name}'." >&2
  exit 1
}

echo_banner() {
  echo "========================================"
  echo "$1"
  echo "========================================"
}
