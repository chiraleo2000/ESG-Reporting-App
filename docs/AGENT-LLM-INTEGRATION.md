# Agent and LLM integration

Status: **implemented** for in-app chat, project-scoped trend analysis, data-quality analysis, and custom narrative reports. A full MCP server remains **TBD**.

The AI Assistant, Analytics, and Reports pages call authenticated `/api/v1/agent/*` routes. Those routes use the saved admin LLM settings (or environment fallback), ground prompts in calculated project data, and keep API keys on the server.

GHG calculations, signatures, and report approval stay on the existing deterministic services. Model output is advisory narrative and commentary.

## Goal

The in-app assistant can:

- Chat about ESG reporting and, when a project is selected, about that project's ledger
- Analyze emissions trends over time, scopes, and categories
- Inspect activities, missing factors, outliers, and data-quality gaps
- Generate a narrative report with custom tone, language, wording, and export format
- Connect to hosted APIs and local runtimes: OpenAI, Azure OpenAI, Ollama, LM Studio, and other OpenAI-compatible servers

The Agent stays behind existing auth, project membership, and rate limits.

## Current baseline

| Area | Today |
|------|--------|
| Admin LLM settings | `none`, `openai`, `azure`, `ollama`, `custom` in Settings → Administration → AI model |
| Chat runtime | Saved settings override environment (`OPENAI_API_KEY`, `AZURE_OPENAI_*`, `OLLAMA_BASE_URL`, `LLM_BASE_URL`) |
| Embeddings | `embeddingService` + pgvector; Ollama/custom OpenAI-compatible endpoints already supported |
| Connection test | Admin test-connection against `/models` (Azure uses deployments) |
| AI Assistant UI | Live `/api/v1/agent/chat` with project grounding |
| Analytics / Reports | Trend, data-quality, and custom narrative controls |
| Conversations | Turns persist in `llm_conversations` when the table is available |
| Outbound safety | `assertSafeOutboundUrl` blocks metadata / link-local hosts; redirects are not followed |
| Fallback | If no provider is configured or the provider is down, project-scoped calls return a **non-LLM** summary from real calculated data |

## Architecture

```text
UI: AI Assistant / Analytics / Reports
        |
        v
API: /api/v1/agent/*   (auth + project membership)
        |
        +--> Agent orchestrator
        |      - grounding from calculated activities
        |      - advisory prompt policy
        |      - conversation persistence
        |
        +--> Provider adapters
        |      - OpenAI / Azure OpenAI
        |      - Ollama (/v1/chat/completions)
        |      - LM Studio / custom OpenAI-compatible base URL
        |
        +--> Read-only tool surface
        |      - REST tools for project summary, activities, quality, trends
        |      - full MCP transport: TBD
        |
        +--> Existing services
               calculations, reports, factors, embeddings, audit
```

## Provider connections

| Connection | Default endpoint | Chat path |
|------------|------------------|-----------|
| OpenAI API | `https://api.openai.com/v1` | `/chat/completions` |
| Azure OpenAI | resource endpoint | `/openai/deployments/{model}/chat/completions?api-version=2024-10-21` |
| Ollama | `http://localhost:11434` | `/v1/chat/completions` |
| LM Studio | `http://localhost:1234/v1` | `/chat/completions` (`custom`) |
| Custom | admin base URL | `/chat/completions` |

Local providers may use loopback URLs. Cloud metadata and link-local addresses stay blocked. API keys stay write-only in admin settings and are never returned to the browser.

If the admin provider is `none`, the backend uses environment variables when they are present. If neither source is configured, chat without a project returns a clear unconfigured message. Project-scoped analysis and reports still return a labeled non-LLM summary so the rest of the app stays usable.

## Implemented capabilities

### Chat

- `POST /api/v1/agent/chat`
- Optional `projectId` grounds the prompt in calculated totals
- History is accepted (bounded) and turns are stored when possible

### Trends and data analysis

- `POST /api/v1/agent/trends`
- `POST /api/v1/agent/analyze`
- Official totals, missing factors, uncalculated rows, and |z| ≥ 2 outliers come from the database and are returned in response metadata

### Custom narrative reports

- `POST /api/v1/agent/reports/generate`
- Tone: executive, auditor, operations, technical
- Language and wording instructions
- Formats: markdown, text, JSON, CSV, PDF, Excel
- Existing compliance report PDF/Excel/CSV/JSON exports are unchanged
- Generated narratives are never signed or submitted

### Read-only tools

- `GET /api/v1/agent/tools`
- `POST /api/v1/agent/tools/:name` with `{ projectId }`
- Tools: `get_project_summary`, `list_activities`, `get_data_quality`, `get_trend_metrics`

## Remaining TBD

- Full MCP server transport (`/mcp`) for in-app and external MCP hosts
- Token streaming
- Retrieval grounding from embeddings inside chat (owner-only embedding search already exists)
- Write tools (draft notes / commentary) with the same role checks as the REST API
- Dedicated LM Studio / OpenCode admin presets (both work today as `custom` or Ollama-compatible URLs)
- Dashboard / import / audit-log summary shortcuts beyond the current project analysis endpoints

## API

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/api/v1/agent/status` | Configured provider and model (no secrets) |
| `POST` | `/api/v1/agent/chat` | Chat turn |
| `POST` | `/api/v1/agent/trends` | Trend analysis for a project |
| `POST` | `/api/v1/agent/analyze` | Data-quality analysis for a project |
| `POST` | `/api/v1/agent/reports/generate` | Custom narrative report |
| `GET` | `/api/v1/agent/tools` | Allow-listed read-only tools |
| `POST` | `/api/v1/agent/tools/:name` | Invoke a read-only tool |
| MCP | `/mcp` | TBD |

All routes require authentication. Project-scoped calls require membership. Owners/admins configure providers.

## Security rules

- Reuse JWT auth, RBAC, project membership, and rate limits
- Keep SSRF guards on every custom base URL
- Do not send secrets, refresh tokens, or raw `.env` values to a model
- Treat model output as untrusted: no HTML injection, no automatic writes
- Time out and fall back if the provider is down; keep the rest of the app usable
- Never auto-sign or auto-submit a report from LLM output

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

The scripts only check reachability and model lists. After a probe succeeds, save the provider in **Settings → Administration → AI model**.

## Implementation checklist

- [x] Provider adapter interface and chat completions
- [x] Chat API + conversation persistence
- [x] Grounding from calculated project data
- [x] Replace AI Assistant demo responses
- [x] Trend and data-quality analysis endpoints
- [x] Custom narrative report generation
- [x] Read-only tool layer with RBAC
- [ ] MCP server for those tools
- [ ] Token streaming
- [x] Tests: unit adapters, authz, grounding, fallback, UI states
- [x] Docs: API reference, user guide, admin setup

## Out of scope until a later decision

- Autonomous report signing or regulatory filing
- Training a custom foundation model
- Sending production data to a provider without an admin-configured connection
