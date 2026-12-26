param(
  [ValidateSet("primary", "backup")]
  [string]$Account = "primary"
)

$env:EAS_ACCOUNT = $Account
Write-Host "EAS_ACCOUNT set to: $Account" -ForegroundColor Cyan

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$flowDir = Split-Path -Parent $scriptDir
$cfgJson = node -e "console.log(JSON.stringify(require(process.argv[1])()))" (Join-Path $flowDir "app.config.js")
$cfg = $cfgJson | ConvertFrom-Json

$owner = if ($cfg.owner) { $cfg.owner } else { "(unset - ready for eas init)" }
$projectId = if ($cfg.extra -and $cfg.extra.eas -and $cfg.extra.eas.projectId) { $cfg.extra.eas.projectId } else { "(unset - ready for eas init)" }

Write-Host "  owner     : $owner"
Write-Host "  projectId : $projectId"
Write-Host "  package   : $($cfg.android.package)"
Write-Host ""
Write-Host "Currently logged in EAS user:" -ForegroundColor Yellow
eas whoami
