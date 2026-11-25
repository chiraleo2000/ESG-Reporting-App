<#
.SYNOPSIS
  Upgrades an existing Docker PostgreSQL volume (e.g. PG 16/18) to the target
  major version configured in Docker Compose (e.g. pgvector/pgvector:pg19)
  while retaining all existing databases, roles, and data.
#>
param(
  [string]$ComposeFile = "docker-compose.yml",
  [string]$Service = "postgres",
  [switch]$SkipSafetyVolume
)

$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"

Require-Docker
Ensure-BackupsDir

$cfg = Get-PostgresComposeConfig -ComposeFile $ComposeFile -Service $Service
$layout = Get-VolumePgLayout -VolumeName $cfg.VolumeName
$targetMajor = if ($cfg.Image -match '(?:pg|:)(\d+)') { [int]$Matches[1] } else { 19 }

Write-Banner "PostgreSQL Docker Upgrade ($($cfg.VolumeName))"

if (-not $layout.Exists -or -not $layout.MajorVersion) {
  Write-Host "Volume '$($cfg.VolumeName)' does not exist or is empty. Starting '$($cfg.Service)' directly..."
  docker compose -f $cfg.ComposeFile up -d $cfg.Service
  if ($LASTEXITCODE -ne 0) { throw "Failed to start '$($cfg.Service)'." }
  exit 0
}

if ([int]$layout.MajorVersion -ge $targetMajor -and $layout.Layout -eq "pg18plus") {
  Write-Host "Volume '$($cfg.VolumeName)' is already on PostgreSQL $($layout.MajorVersion) ($($cfg.MountTarget))."
  docker compose -f $cfg.ComposeFile up -d $cfg.Service
  if ($LASTEXITCODE -ne 0) { throw "Failed to start '$($cfg.Service)'." }
  Wait-PostgresReady -ContainerName $cfg.ContainerName -PostgresUser $cfg.PostgresUser -PostgresDb $cfg.PostgresDb
  exit 0
}

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$oldMajor = $layout.MajorVersion
$oldImage = "pgvector/pgvector:pg$oldMajor"
$dumpFile = Join-Path $BackupsDir "$($cfg.VolumeName)_pg${oldMajor}_pre_upgrade_$timestamp.sql"
$safetyVol = "$($cfg.VolumeName)_pg${oldMajor}_backup_$timestamp"

Write-Host "Detected PostgreSQL $oldMajor (layout: $($layout.Layout)) in volume '$($cfg.VolumeName)'."
Write-Host "Step 1/6: Stopping container '$($cfg.ContainerName)'..."
if (Test-ContainerRunning -ContainerName $cfg.ContainerName) {
  docker stop $cfg.ContainerName | Out-Null
}

Write-Host "Step 2/6: Dumping full cluster from $oldImage to '$dumpFile'..."
$oldMount = if ($layout.Layout -eq "root") { "/var/lib/postgresql/data" } else { "/var/lib/postgresql" }
$dumpContainer = "esg-pg-dump-$timestamp"
try {
  docker run -d --rm --name $dumpContainer -v "$($cfg.VolumeName):$oldMount" $oldImage 1>$null
  if ($LASTEXITCODE -ne 0) { throw "Failed to start temporary PG $oldMajor container." }
  Wait-PostgresReady -ContainerName $dumpContainer -PostgresUser $cfg.PostgresUser -PostgresDb "postgres"
  docker exec $dumpContainer pg_dumpall -U $cfg.PostgresUser -f /tmp/pre_upgrade_dump.sql
  if ($LASTEXITCODE -ne 0) { throw "pg_dumpall failed on PG $oldMajor." }
  Copy-FileFromContainer -ContainerName $dumpContainer -SourcePath "/tmp/pre_upgrade_dump.sql" -DestPath $dumpFile
}
finally {
  docker stop $dumpContainer 1>$null 2>$null
}

$dumpSize = (Get-Item $dumpFile).Length
if ($dumpSize -le 0) {
  throw "Pre-upgrade dump '$dumpFile' is empty. Aborting without modifying volume '$($cfg.VolumeName)'."
}
Write-Host "Verified SQL dump ($dumpSize bytes)."

if (-not $SkipSafetyVolume) {
  Write-Host "Step 3/6: Preserving raw PG $oldMajor volume copy in '$safetyVol'..."
  docker volume create $safetyVol 1>$null
  docker run --rm -v "$($cfg.VolumeName):/from:ro" -v "${safetyVol}:/to" alpine sh -c "cp -a /from/. /to/"
  if ($LASTEXITCODE -ne 0) { throw "Failed to copy volume to safety backup '$safetyVol'." }
} else {
  Write-Host "Step 3/6: Skipping safety volume copy (SQL dump saved at '$dumpFile')."
}

Write-Host "Step 4/6: Recreating '$($cfg.VolumeName)' for PostgreSQL 18 layout..."
if (Test-ContainerExists -ContainerName $cfg.ContainerName) {
  docker rm -f $cfg.ContainerName | Out-Null
}
docker volume rm $cfg.VolumeName | Out-Null
docker volume create `
  --label "com.docker.compose.project=$($cfg.ProjectName)" `
  --label "com.docker.compose.volume=$($cfg.VolumeKey)" `
  $cfg.VolumeName | Out-Null

Write-Host "Step 5/6: Initializing $($cfg.Image) and restoring data..."
$initContainer = "esg-pg18-init-$timestamp"
try {
  # Initialize without /docker-entrypoint-initdb.d or POSTGRES_DB so pg_dumpall restores cleanly without collisions.
  docker run -d --rm --name $initContainer `
    -v "$($cfg.VolumeName):/var/lib/postgresql" `
    -e "POSTGRES_USER=$($cfg.PostgresUser)" `
    -e "POSTGRES_PASSWORD=$($cfg.PostgresPass)" `
    $cfg.Image 1>$null
  if ($LASTEXITCODE -ne 0) { throw "Failed to start temporary PG 18 container." }
  Wait-PostgresReady -ContainerName $initContainer -PostgresUser $cfg.PostgresUser -PostgresDb "postgres"

  docker cp $dumpFile "${initContainer}:/tmp/pre_upgrade_dump.sql"
  if ($LASTEXITCODE -ne 0) { throw "Failed to copy SQL dump into PG 18 container." }

  docker exec $initContainer psql -U $cfg.PostgresUser -d postgres -v ON_ERROR_STOP=0 -f /tmp/pre_upgrade_dump.sql 1>$null
  if ($LASTEXITCODE -ne 0) { throw "psql restore failed into PG 18." }

  docker exec $initContainer rm -f /tmp/pre_upgrade_dump.sql 1>$null 2>$null
}
finally {
  docker stop $initContainer 1>$null 2>$null
}

Write-Host "Step 6/6: Starting '$($cfg.Service)' via Docker Compose and verifying..."
docker compose -f $cfg.ComposeFile up -d --force-recreate $cfg.Service
if ($LASTEXITCODE -ne 0) { throw "Failed to start upgraded '$($cfg.Service)' service." }
Wait-PostgresReady -ContainerName $cfg.ContainerName -PostgresUser $cfg.PostgresUser -PostgresDb $cfg.PostgresDb

docker exec $cfg.ContainerName psql -U $cfg.PostgresUser -d $cfg.PostgresDb -c "SELECT version();"
docker exec $cfg.ContainerName psql -U $cfg.PostgresUser -d $cfg.PostgresDb -c "SELECT extname, extversion FROM pg_extension ORDER BY extname;"
Write-Host "Upgrade complete! SQL backup retained at: $dumpFile"
if (-not $SkipSafetyVolume) {
  Write-Host "Safety PG $oldMajor volume retained: $safetyVol (remove later with: docker volume rm $safetyVol)"
}
