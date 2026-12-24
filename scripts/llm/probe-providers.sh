#!/usr/bin/env bash
# Probe planned LLM providers for the ESG Agent integration (TBD).
# Checks model-list endpoints only. Does not send ESG data.

set -u

PROVIDER="${1:-all}"
BASE_URL="${2:-}"
TIMEOUT="${LLM_PROBE_TIMEOUT:-5}"

trim_slash() {
  local value="$1"
  while [[ "$value" == */ ]]; do
    value="${value%/}"
  done
  printf '%s' "$value"
}

probe() {
  local name="$1"
  local url="$2"
  shift 2
  echo
  echo "== ${name} =="
  echo "GET ${url}"
  if curl -fsS --max-time "$TIMEOUT" --max-redirs 0 "$@" "$url"; then
    echo
    echo "OK"
    return 0
  fi
  echo "FAIL"
  return 1
}

status=0

if [[ "$PROVIDER" == "all" || "$PROVIDER" == "openai" ]]; then
  headers=()
  if [[ -n "${OPENAI_API_KEY:-}" ]]; then
    headers=(-H "Authorization: Bearer ${OPENAI_API_KEY}")
  fi
  probe "OpenAI API" "https://api.openai.com/v1/models" "${headers[@]}" || status=1
fi

if [[ "$PROVIDER" == "all" || "$PROVIDER" == "azure" ]]; then
  if [[ -z "${AZURE_OPENAI_ENDPOINT:-}" ]]; then
    echo
    echo "== Azure OpenAI =="
    echo "SKIP set AZURE_OPENAI_ENDPOINT"
    status=1
  else
    endpoint="$(trim_slash "$AZURE_OPENAI_ENDPOINT")"
    headers=()
    if [[ -n "${AZURE_OPENAI_API_KEY:-}" ]]; then
      headers=(-H "api-key: ${AZURE_OPENAI_API_KEY}")
    fi
    probe "Azure OpenAI" "${endpoint}/openai/models?api-version=2024-02-01" "${headers[@]}" || status=1
  fi
fi

if [[ "$PROVIDER" == "all" || "$PROVIDER" == "ollama" ]]; then
  ollama="$(trim_slash "${OLLAMA_BASE_URL:-http://127.0.0.1:11434}")"
  probe "Ollama" "${ollama}/api/tags" || status=1
fi

if [[ "$PROVIDER" == "all" || "$PROVIDER" == "lmstudio" ]]; then
  lmstudio="$(trim_slash "${BASE_URL:-${LMSTUDIO_BASE_URL:-http://127.0.0.1:1234/v1}}")"
  headers=()
  if [[ -n "${LLM_API_KEY:-}" ]]; then
    headers=(-H "Authorization: Bearer ${LLM_API_KEY}")
  fi
  probe "LM Studio" "${lmstudio}/models" "${headers[@]}" || status=1
fi

if [[ "$PROVIDER" == "all" || "$PROVIDER" == "opencode" ]]; then
  opencode="$(trim_slash "${BASE_URL:-${OPENCODE_BASE_URL:-http://127.0.0.1:4096/v1}}")"
  headers=()
  if [[ -n "${LLM_API_KEY:-}" ]]; then
    headers=(-H "Authorization: Bearer ${LLM_API_KEY}")
  fi
  probe "OpenCode / gateway" "${opencode}/models" "${headers[@]}" || status=1
fi

if [[ "$PROVIDER" == "custom" ]]; then
  if [[ -z "$BASE_URL" ]]; then
    echo "custom requires a base URL argument"
    exit 1
  fi
  custom="$(trim_slash "$BASE_URL")"
  headers=()
  if [[ -n "${LLM_API_KEY:-}" ]]; then
    headers=(-H "Authorization: Bearer ${LLM_API_KEY}")
  fi
  probe "Custom OpenAI-compatible" "${custom}/models" "${headers[@]}" || status=1
fi

echo
echo "TBD Agent integration: chat / summaries / suggestions / MCP are not enabled yet."
echo "See docs/AGENT-LLM-INTEGRATION.md"

if [[ "$PROVIDER" != "all" ]]; then
  exit "$status"
fi
exit 0
