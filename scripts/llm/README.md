# LLM provider probe scripts

These scripts support the in-app LLM runtime documented in [`docs/AGENT-LLM-INTEGRATION.md`](../../docs/AGENT-LLM-INTEGRATION.md). They only probe model-list endpoints. They do not send project data.

## Probe local or custom providers

```powershell
.\scripts\llm\probe-providers.ps1
.\scripts\llm\probe-providers.ps1 -Provider ollama
.\scripts\llm\probe-providers.ps1 -Provider lmstudio
.\scripts\llm\probe-providers.ps1 -Provider opencode -BaseUrl http://127.0.0.1:4096/v1
.\scripts\llm\probe-providers.ps1 -Provider custom -BaseUrl http://127.0.0.1:1234/v1
```

```bash
chmod +x ./scripts/llm/probe-providers.sh
./scripts/llm/probe-providers.sh
./scripts/llm/probe-providers.sh ollama
./scripts/llm/probe-providers.sh lmstudio
./scripts/llm/probe-providers.sh opencode http://127.0.0.1:4096/v1
./scripts/llm/probe-providers.sh custom http://127.0.0.1:1234/v1
```

Optional environment variables:

| Variable | Used for |
|----------|----------|
| `OPENAI_API_KEY` | OpenAI probe |
| `AZURE_OPENAI_API_KEY` | Azure probe |
| `AZURE_OPENAI_ENDPOINT` | Azure resource URL |
| `LLM_API_KEY` | Custom / LM Studio / OpenCode bearer token |
| `OLLAMA_BASE_URL` | Override `http://127.0.0.1:11434` |
| `LMSTUDIO_BASE_URL` | Override `http://127.0.0.1:1234/v1` |
| `OPENCODE_BASE_URL` | Override OpenCode / gateway URL |

After a probe succeeds, save the same provider, base URL, and model in **Settings → Administration → AI model**. Chat, trend analysis, data-quality analysis, and custom narrative reports then use that connection. Full MCP transport remains TBD.
