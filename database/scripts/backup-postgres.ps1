<#
.SYNOPSIS
  Creates a UTF-8 SQL cluster dump (pg_dumpall) from the Docker PostgreSQL service or volume.
#>
param(
  [string]$ComposeFile = "docker-compose.yml",
  [string]$Service = "postgres",
  [string]$OutputFile = ""
)

$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"

Require-Docker
Ensure-BackupsDir

$cfg = Get-PostgresComposeConfig -ComposeFile $ComposeFile -Service $Service
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
if (-not $OutputFile) {
  $OutputFile = Join-Path $BackupsDir "$($cfg.VolumeName)_$timestamp.sql"
}
$OutputFile = [System.IO.Path]::GetFullPath($OutputFile)

Write-Banner "Backing up PostgreSQL ($($cfg.VolumeName))"

$running = Test-ContainerRunning -ContainerName $cfg.ContainerName
$tempContainer = $null
$targetContainer = $cfg.ContainerName

try {
  if (-not $running) {
    $layout = Get-VolumePgLayout -VolumeName $cfg.VolumeName
    if (-not $layout.Exists -or -not $layout.MajorVersion) {
      throw "Volume '$($cfg.VolumeName)' does not exist or contains no initialized PostgreSQL data."
    }

    $sourceImage = "pgvector/pgvector:pg$($layout.MajorVersion)"
    $mountPath = if ($layout.Layout -eq "root") { "/var/lib/postgresql/data" } else { "/var/lib/postgresql" }
    $tempContainer = "esg-pg-backup-$timestamp"
    $targetContainer = $tempContainer

    Write-Host "Container '$($cfg.ContainerName)' is stopped; starting temporary '$sourceImage' reader..."
    docker run -d --rm --name $tempContainer -v "$($cfg.VolumeName):$mountPath" $sourceImage 1>$null
    if ($LASTEXITCODE -ne 0) {
      throw "Failed to start temporary container '$tempContainer'."
    }
    Wait-PostgresReady -ContainerName $tempContainer -PostgresUser $cfg.PostgresUser -PostgresDb "postgres"
  }

  docker exec $targetContainer pg_dumpall -U $cfg.PostgresUser -f /tmp/esg_pg_backup.sql
  if ($LASTEXITCODE -ne 0) {
    throw "pg_dumpall failed inside '$targetContainer'."
  }

  Copy-FileFromContainer -ContainerName $targetContainer -SourcePath "/tmp/esg_pg_backup.sql" -DestPath $OutputFile
  docker exec $targetContainer rm -f /tmp/esg_pg_backup.sql 1>$null 2>$null

  $size = (Get-Item $OutputFile).Length
  if ($size -le 0) {
    throw "Backup file '$OutputFile' is empty."
  }

  Write-Host "Backup saved: $OutputFile ($size bytes)"
}
finally {
  if ($tempContainer) {
    docker stop $tempContainer 1>$null 2>$null
  }
}
