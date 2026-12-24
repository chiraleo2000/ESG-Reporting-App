# Agent and LLM integration plan (TBD)

Status: **TBD**. This document is the implementation plan only. The in-app AI Assistant still uses local demo responses. Admin LLM settings currently cover embeddings and connection tests, not a live agent runtime.

## Goal

Add an in-app Agent that can:

- Chat about a project, activity ledger, calculations, and reports
- Summarize dashboards, reports, audit trails, and import results
- Suggest emission factors, missing Scope 3 data, and next compliance actions
- Call approved app tools through MCP and the existing REST API
- Connect to hosted APIs and local runtimes: Ollama, LM Studio, OpenCode, and other OpenAI-compatible servers

The Agent must stay behind existing auth, project membership, and rate limits. Model output is advisory. GHG calculations, signatures, and report approval stay on the current deterministic services.

## Current baseline

| Area | Today |
|------|--------|
| Admin LLM settings | `none`, `openai`, `azure`, `ollama`, `custom` in Settings → Administration → AI model |
| Embeddings | `embeddingService` + pgvector; Ollama/custom OpenAI-compatible endpoints already supported |
| Connection test | Admin test-connection against `/models` (Azure uses deployments) |
| AI Assistant UI | `frontend/src/pages/AIAssistant.tsx` with canned answers |
| Conversations table | `llm_conversations` exists for later chat persistence |
| Outbound safety | `assertAllowedOutboundUrl` blocks metadata / link-local hosts |

## Target architecture

```text
UI: Chat / Summaries / Suggestions
        |
        v
API: /api/v1/agent/*   (auth + RBAC + project membership)
        |
        +--> Agent orchestrator
        |      - prompt + citation policy
        |      - tool allow-list
        |      - conversation memory
        |
        +--> Provider adapters
        |      - OpenAI / Azure OpenAI
        |      - Ollama
        |      - LM Studio
        |      - OpenCode / other OpenAI-compatible gateways
        |      - custom base URL
        |
        +--> MCP bridge
        |      - this app as MCP server (tools for ESG data)
        |      - optional external MCP servers (docs, factors, ERP)
        |
        +--> Existing services
               calculations, reports, factors, embeddings, audit
```

## Provider connections

Use one adapter interface: `listModels`, `chat`, `embed`, `health`.

| Connection | Default endpoint | Notes |
|------------|------------------|--------|
| OpenAI API | `https://api.openai.com/v1` | API key required |
| Azure OpenAI | resource endpoint | deployment name as model |
| Ollama | `http://localhost:11434` | `/api/tags` and OpenAI-compatible `/v1` |
| LM Studio | `http://localhost:1234/v1` | OpenAI-compatible local server |
| OpenCode | user-supplied OpenAI-compatible or MCP endpoint | treat as `custom` until a dedicated adapter exists |
| Custom | admin base URL | any `/v1/models` + `/v1/chat/completions` server |

Local providers may use loopback URLs. Cloud metadata and link-local addresses stay blocked. API keys stay write-only in admin settings and are never returned to the browser.

## Agent capabilities (phased)

### Phase 1 — Chat (TBD)

- Replace canned AI Assistant replies with `/api/v1/agent/chat`
- Stream tokens when the provider supports it
- Ground answers with project-scoped retrieval from embeddings
- Persist turns in `llm_conversations`
- Show citations back to activities, factors, and help articles

### Phase 2 — Summaries (TBD)

- Dashboard summary for the selected project and year
- Report executive summary before signature
- Import / sync result summary
- Audit-log summary for auditors

### Phase 3 — Suggestions (TBD)

- Emission-factor suggestions (already have similarity search; add LLM ranking + explanation)
- Missing data / Scope 3 gap suggestions
- Goal and reduction-action suggestions
- Data-quality flags (units, outliers, missing factors)

### Phase 4 — Tools and MCP (TBD)

Read-only tools first:

- `list_projects`, `get_project_summary`
- `list_activities`, `get_calculation`
- `search_emission_factors`
- `get_report_status`

Write tools later, and only with the same role checks as the REST API:

- draft activity notes
- draft report commentary
- never auto-sign or auto-submit a report

MCP plan:

1. Expose the read-only tools as an MCP server on the backend
2. Let the in-app Agent call that MCP server
3. Optionally register extra MCP servers (internal docs, factor libraries) in admin settings
4. Allow external clients (OpenCode, Cursor, other MCP hosts) to connect with a scoped token

## API sketch (TBD)

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/api/v1/agent/chat` | Chat turn, optional stream |
| `POST` | `/api/v1/agent/summarize` | Summary for project / report / import |
| `POST` | `/api/v1/agent/suggest` | Factor, gap, or action suggestions |
| `GET` | `/api/v1/agent/providers` | Health of configured providers |
| `GET` | `/api/v1/agent/tools` | Allow-listed tools for the current role |
| MCP | `/mcp` | TBD MCP transport for the same tools |

All routes require authentication. Project-scoped calls require membership. Owner/admin configure providers.

## Security rules

- Reuse JWT auth, RBAC, project membership, and rate limits
- Keep SSRF guards on every custom base URL
- Do not send secrets, refresh tokens, or raw `.env` values to a model
- Redact PII in prompts where the task does not need it
- Log tool calls to the audit trail
- Treat model output as untrusted: no HTML injection, no automatic writes
- Time out and fail closed if the provider is down; keep the rest of the app usable

## Probe scripts

Use these before wiring a provider into admin settings:

```powershell
# Windows
.\scripts\llm\probe-providers.ps1
.\scripts\llm\probe-providers.ps1 -Provider ollama
.\scripts\llm\probe-providers.ps1 -Provider lmstudio
.\scripts\llm\probe-providers.ps1 -Provider custom -BaseUrl http://127.0.0.1:1234/v1
```

```bash
# Linux / macOS
./scripts/llm/probe-providers.sh
./scripts/llm/probe-providers.sh ollama
./scripts/llm/probe-providers.sh lmstudio
./scripts/llm/probe-providers.sh custom http://127.0.0.1:1234/v1
```

Example provider map: [`scripts/llm/providers.example.json`](../scripts/llm/providers.example.json).

The scripts only check reachability and model lists. They do not send ESG data.

## Implementation checklist (TBD)

- [ ] Provider adapter interface and health checks
- [ ] Chat API + streaming + conversation persistence
- [ ] Retrieval grounding with current embeddings
- [ ] Replace AI Assistant demo responses
- [ ] Summary endpoints for dashboard, report, import
- [ ] Suggestion endpoints for factors and data gaps
- [ ] Read-only tool layer with RBAC
- [ ] MCP server for those tools
- [ ] Admin UI: LM Studio / OpenCode presets beside Ollama and custom
- [ ] Tests: unit adapters, authz, SSRF, prompt redaction, e2e chat smoke
- [ ] Docs: API reference, user guide, admin setup

## Out of scope until a later decision

- Autonomous report signing or regulatory filing
- Training a custom foundation model
- Sending production data to a provider without an admin-configured connection
