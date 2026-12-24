<#
.SYNOPSIS
  Probe planned LLM providers for the ESG Agent integration (TBD).

.DESCRIPTION
  Checks model-list endpoints for OpenAI, Azure OpenAI, Ollama, LM Studio,
  OpenCode, and a custom OpenAI-compatible server. Does not send ESG data.
#>
[CmdletBinding()]
param(
  [ValidateSet('all', 'openai', 'azure', 'ollama', 'lmstudio', 'opencode', 'custom')]
  [string]$Provider = 'all',
  [string]$BaseUrl = '',
  [int]$TimeoutSec = 5
)

$ErrorActionPreference = 'Continue'

function Get-EnvOrDefault([string]$Name, [string]$Default) {
  $value = [Environment]::GetEnvironmentVariable($Name)
  if ([string]::IsNullOrWhiteSpace($value)) { return $Default }
  return $value.TrimEnd('/')
}

function Invoke-Probe {
  param(
    [string]$Name,
    [string]$Url,
    [hashtable]$Headers = @{}
  )

  Write-Host ""
  Write-Host "== $Name =="
  Write-Host "GET $Url"

  $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
  if ($curl) {
    $curlArgs = @('-sS', '--connect-timeout', "$TimeoutSec", '--max-time', "$TimeoutSec", '--max-redirs', '0', '-w', "`nHTTPSTATUS:%{http_code}")
    foreach ($key in $Headers.Keys) {
      $curlArgs += @('-H', "${key}: $($Headers[$key])")
    }
    $curlArgs += $Url
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'SilentlyContinue'
    $raw = & curl.exe @curlArgs 2>&1
    $exitCode = $LASTEXITCODE
    $ErrorActionPreference = $previous
    $output = (($raw | ForEach-Object { "$_" }) -join "`n")
    $status = '000'
    if ($output -match 'HTTPSTATUS:(\d+)') { $status = $Matches[1] }
    $body = ($output -replace 'HTTPSTATUS:\d+\s*$', '').Trim()
    if ($exitCode -ne 0) {
      $detail = if ($body) { $body } else { "curl exit $exitCode" }
      Write-Host ("FAIL {0}" -f $detail)
      return $false
    }
    if ([int]$status -ge 200 -and [int]$status -lt 300) {
      Write-Host ("OK  HTTP {0}" -f $status)
      if ($body.Length -gt 400) { $body = $body.Substring(0, 400) + '...' }
      if ($body) { Write-Host $body }
      return $true
    }
    Write-Host ("FAIL HTTP {0}" -f $status)
    return $false
  }

  try {
    $response = Invoke-WebRequest -Uri $Url -Headers $Headers -TimeoutSec $TimeoutSec -MaximumRedirection 0 -UseBasicParsing
    Write-Host ("OK  HTTP {0}" -f [int]$response.StatusCode)
    $preview = $response.Content
    if ($preview.Length -gt 400) { $preview = $preview.Substring(0, 400) + '...' }
    Write-Host $preview
    return $true
  } catch {
    Write-Host ("FAIL {0}" -f $_.Exception.Message)
    return $false
  }
}

$results = @{}

if ($Provider -in @('all', 'openai')) {
  $headers = @{}
  if ($env:OPENAI_API_KEY) { $headers.Authorization = "Bearer $($env:OPENAI_API_KEY)" }
  $results.openai = Invoke-Probe -Name 'OpenAI API' -Url 'https://api.openai.com/v1/models' -Headers $headers
}

if ($Provider -in @('all', 'azure')) {
  $endpoint = Get-EnvOrDefault 'AZURE_OPENAI_ENDPOINT' ''
  if (-not $endpoint) {
    Write-Host ""
    Write-Host "== Azure OpenAI =="
    Write-Host "SKIP set AZURE_OPENAI_ENDPOINT"
    $results.azure = $false
  } else {
    $headers = @{}
    if ($env:AZURE_OPENAI_API_KEY) { $headers['api-key'] = $env:AZURE_OPENAI_API_KEY }
    $results.azure = Invoke-Probe -Name 'Azure OpenAI' -Url "$endpoint/openai/models?api-version=2024-02-01" -Headers $headers
  }
}

if ($Provider -in @('all', 'ollama')) {
  $ollama = Get-EnvOrDefault 'OLLAMA_BASE_URL' 'http://127.0.0.1:11434'
  $results.ollama = Invoke-Probe -Name 'Ollama' -Url "$ollama/api/tags"
}

if ($Provider -in @('all', 'lmstudio')) {
  $lmstudio = if ($BaseUrl -and $Provider -eq 'lmstudio') { $BaseUrl.TrimEnd('/') } else { Get-EnvOrDefault 'LMSTUDIO_BASE_URL' 'http://127.0.0.1:1234/v1' }
  $headers = @{}
  if ($env:LLM_API_KEY) { $headers.Authorization = "Bearer $($env:LLM_API_KEY)" }
  $results.lmstudio = Invoke-Probe -Name 'LM Studio' -Url "$lmstudio/models" -Headers $headers
}

if ($Provider -in @('all', 'opencode')) {
  $opencode = if ($BaseUrl -and $Provider -eq 'opencode') { $BaseUrl.TrimEnd('/') } else { Get-EnvOrDefault 'OPENCODE_BASE_URL' 'http://127.0.0.1:4096/v1' }
  $headers = @{}
  if ($env:LLM_API_KEY) { $headers.Authorization = "Bearer $($env:LLM_API_KEY)" }
  $results.opencode = Invoke-Probe -Name 'OpenCode / gateway' -Url "$opencode/models" -Headers $headers
}

if ($Provider -eq 'custom' -or ($Provider -eq 'all' -and $BaseUrl)) {
  if (-not $BaseUrl) {
    Write-Host "custom requires -BaseUrl"
    $results.custom = $false
  } else {
    $custom = $BaseUrl.TrimEnd('/')
    $headers = @{}
    if ($env:LLM_API_KEY) { $headers.Authorization = "Bearer $($env:LLM_API_KEY)" }
    $results.custom = Invoke-Probe -Name 'Custom OpenAI-compatible' -Url "$custom/models" -Headers $headers
  }
}

Write-Host ""
Write-Host "TBD Agent integration: chat / summaries / suggestions / MCP are not enabled yet."
Write-Host "See docs/AGENT-LLM-INTEGRATION.md"
$failed = @($results.GetEnumerator() | Where-Object { -not $_.Value })
if ($failed.Count -gt 0 -and $Provider -ne 'all') { exit 1 }
exit 0
