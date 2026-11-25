# Shared helpers for Docker PostgreSQL backup, restore, and upgrade scripts (Windows PowerShell).

$ErrorActionPreference = "Stop"

$ScriptDir = $PSScriptRoot
if (-not $ScriptDir) {
  $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$DatabaseDir = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$AppRoot = (Resolve-Path (Join-Path $DatabaseDir "..")).Path
$BackupsDir = Join-Path $DatabaseDir "backups"

function Ensure-BackupsDir {
  New-Item -ItemType Directory -Force -Path $BackupsDir | Out-Null
}

function Require-Docker {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "docker CLI not found. Install Docker Desktop and retry."
  }
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  docker info 1>$null 2>$null
  $code = $LASTEXITCODE
  $ErrorActionPreference = $prevPref
  if ($code -ne 0) {
    throw "Docker daemon is not running. Start Docker Desktop and retry."
  }
}

function Resolve-ComposeFile([string]$ComposeFile) {
  if ([System.IO.Path]::IsPathRooted($ComposeFile)) {
    return (Resolve-Path $ComposeFile).Path
  }
  $candidate = Join-Path $AppRoot $ComposeFile
  if (Test-Path $candidate) {
    return (Resolve-Path $candidate).Path
  }
  return (Resolve-Path $ComposeFile).Path
}

function Get-PostgresComposeConfig {
  param(
    [string]$ComposeFile = "docker-compose.yml",
    [string]$Service = "postgres"
  )

  $resolvedCompose = Resolve-ComposeFile $ComposeFile
  $jsonRaw = docker compose -f $resolvedCompose config --format json
  if ($LASTEXITCODE -ne 0) {
    throw "Failed to parse compose configuration from '$resolvedCompose'."
  }
  $cfg = $jsonRaw | ConvertFrom-Json
  $svc = $cfg.services.$Service
  if (-not $svc) {
    throw "Service '$Service' not found in '$resolvedCompose'."
  }

  $volMount = $svc.volumes | Where-Object { $_.type -eq "volume" } | Select-Object -First 1
  if (-not $volMount) {
    throw "No named volume found on service '$Service' in '$resolvedCompose'."
  }

  $volKey = $volMount.source
  $volDef = $cfg.volumes.$volKey
  $volumeName = if ($volDef -and $volDef.name) { $volDef.name } else { "$($cfg.name)_$volKey" }

  return [PSCustomObject]@{
    ComposeFile   = $resolvedCompose
    ProjectName   = $cfg.name
    Service       = $Service
    ContainerName = if ($svc.container_name) { $svc.container_name } else { "$($cfg.name)-$Service-1" }
    Image         = $svc.image
    VolumeKey     = $volKey
    VolumeName    = $volumeName
    MountTarget   = $volMount.target
    PostgresUser  = if ($svc.environment.POSTGRES_USER) { $svc.environment.POSTGRES_USER } else { "postgres" }
    PostgresPass  = $svc.environment.POSTGRES_PASSWORD
    PostgresDb    = if ($svc.environment.POSTGRES_DB) { $svc.environment.POSTGRES_DB } else { "esg_reporting" }
  }
}

function Get-VolumePgLayout {
  param([Parameter(Mandatory)][string]$VolumeName)

  $existingVol = (docker volume ls -q --filter "name=^${VolumeName}$")
  if (-not $existingVol) {
    return [PSCustomObject]@{ Exists = $false; MajorVersion = $null; Layout = "none" }
  }

  $probeCmd = 'for f in /vol/*/docker/PG_VERSION; do if [ -f $f ]; then printf pg18plus:; cat $f; exit 0; fi; done; if [ -f /vol/PG_VERSION ]; then printf root:; cat /vol/PG_VERSION; elif [ -f /vol/data/PG_VERSION ]; then printf data:; cat /vol/data/PG_VERSION; else echo empty:; fi'
  $probe = docker run --rm -v "${VolumeName}:/vol:ro" alpine sh -c $probeCmd
  if ($LASTEXITCODE -ne 0) {
    throw "Failed to inspect PostgreSQL version inside volume '$VolumeName'."
  }

  $parts = ($probe.Trim() -split ":", 2)
  $layout = $parts[0]
  $ver = if ($parts.Length -gt 1 -and $parts[1]) { $parts[1].Trim() } else { $null }

  return [PSCustomObject]@{
    Exists       = $true
    MajorVersion = $ver
    Layout       = $layout
  }
}

function Test-ContainerRunning {
  param([Parameter(Mandatory)][string]$ContainerName)
  $id = (docker ps -q --filter "name=^/${ContainerName}$")
  return [bool]($id -and $id.Trim())
}

function Test-ContainerExists {
  param([Parameter(Mandatory)][string]$ContainerName)
  $id = (docker ps -aq --filter "name=^/${ContainerName}$")
  return [bool]($id -and $id.Trim())
}

function Wait-PostgresReady {
  param(
    [Parameter(Mandatory)][string]$ContainerName,
    [Parameter(Mandatory)][string]$PostgresUser,
    [string]$PostgresDb = "postgres",
    [int]$TimeoutSeconds = 60
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    docker exec $ContainerName pg_isready -U $PostgresUser -d $PostgresDb 1>$null 2>$null
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
    if ($code -eq 0) {
      return
    }
    Start-Sleep -Seconds 2
  }
  throw "Timed out waiting for PostgreSQL in container '$ContainerName' to become ready."
}

function Copy-FileFromContainer {
  param(
    [Parameter(Mandatory)][string]$ContainerName,
    [Parameter(Mandatory)][string]$SourcePath,
    [Parameter(Mandatory)][string]$DestPath
  )
  docker cp "${ContainerName}:${SourcePath}" $DestPath
  if ($LASTEXITCODE -ne 0) {
    throw "docker cp failed copying '${SourcePath}' from '${ContainerName}'."
  }
}

function Write-Banner([string]$Message) {
  Write-Host "========================================"
  Write-Host $Message
  Write-Host "========================================"
}
