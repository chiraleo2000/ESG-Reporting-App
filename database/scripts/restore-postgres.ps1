<#
.SYNOPSIS
  Restores a UTF-8 SQL dump into the running Docker PostgreSQL container.
#>
param(
  [Parameter(Mandatory)][string]$BackupFile,
  [string]$ComposeFile = "docker-compose.yml",
  [string]$Service = "postgres"
)

$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"

Require-Docker
$resolvedBackup = (Resolve-Path $BackupFile).Path
$cfg = Get-PostgresComposeConfig -ComposeFile $ComposeFile -Service $Service

if (-not (Test-ContainerRunning -ContainerName $cfg.ContainerName)) {
  throw "Container '$($cfg.ContainerName)' is not running. Start it first with: docker compose -f `"$($cfg.ComposeFile)`" up -d $($cfg.Service)"
}

Write-Banner "Restoring PostgreSQL backup into $($cfg.ContainerName)"
Wait-PostgresReady -ContainerName $cfg.ContainerName -PostgresUser $cfg.PostgresUser -PostgresDb "postgres"

docker cp $resolvedBackup "$($cfg.ContainerName):/tmp/esg_pg_restore.sql"
if ($LASTEXITCODE -ne 0) {
  throw "Failed to copy backup file into '$($cfg.ContainerName)'."
}

try {
  docker exec $cfg.ContainerName psql -U $cfg.PostgresUser -d postgres -v ON_ERROR_STOP=0 -f /tmp/esg_pg_restore.sql
  if ($LASTEXITCODE -ne 0) {
    throw "psql restore exited with code $LASTEXITCODE."
  }
  Write-Host "Restore completed from: $resolvedBackup"
}
finally {
  docker exec $cfg.ContainerName rm -f /tmp/esg_pg_restore.sql 1>$null 2>$null
}
