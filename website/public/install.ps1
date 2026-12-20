<#
.SYNOPSIS
  Helix Installer for Windows (Desktop App or Standalone Headless Server)

.EXAMPLE
  # Install standalone headless helix-server with autostart on login:
  irm https://toolsmith-dev.github.io/helix/install.ps1 | iex

.EXAMPLE
  # Install Helix Desktop app:
  & ([scriptblock]::Create((irm https://toolsmith-dev.github.io/helix/install.ps1))) -Desktop
#>
param(
  [switch]$Server,
  [switch]$Desktop,
  [string]$HostAddr = "0.0.0.0",
  [int]$Port = 7878,
  [switch]$AutoUpdate,
  [switch]$NoAutoUpdate,
  [switch]$NoService
)

$ErrorActionPreference = "Stop"
$Repo = "toolsmith-dev/helix"

if (-not $Desktop) {
  $Server = $true
}

if ($Desktop) {
  Write-Host "==> Checking latest Helix Desktop release..." -ForegroundColor Cyan
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ Accept = "application/vnd.github+json" }
  $asset = $release.assets | Where-Object { $_.name -like "*x64-setup.exe" } | Select-Object -First 1
  if (-not $asset) {
    $asset = $release.assets | Where-Object { $_.name -like "*.msi" } | Select-Object -First 1
  }
  if (-not $asset) {
    throw "Could not find a Windows installer in the latest GitHub release."
  }

  $installerPath = Join-Path $env:TEMP $asset.name
  Write-Host "==> Downloading $($asset.name)..." -ForegroundColor Cyan
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $installerPath -UseBasicParsing
  Write-Host "==> Launching Helix Desktop installer..." -ForegroundColor Green
  Start-Process -FilePath $installerPath
  exit 0
}

# Headless Server install
$archiveUrl = "https://github.com/$Repo/releases/latest/download/helix-server-windows-x64.zip"
$installRoot = Join-Path $env:LOCALAPPDATA "helix-server\app"
$tmpDir = Join-Path $env:TEMP ("helix-server-install-" + [System.Guid]::NewGuid().ToString("N"))

try {
  New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
  $zipPath = Join-Path $tmpDir "helix-server.zip"

  Write-Host "==> Downloading helix-server (windows-x64)..." -ForegroundColor Cyan
  Invoke-WebRequest -Uri $archiveUrl -OutFile $zipPath -UseBasicParsing

  Write-Host "==> Extracting to $installRoot..." -ForegroundColor Cyan
  Expand-Archive -Path $zipPath -DestinationPath $tmpDir -Force

  $exeFile = Get-ChildItem -Path $tmpDir -Recurse -Filter "helix-server.exe" | Select-Object -First 1
  if (-not $exeFile) {
    throw "Could not find helix-server.exe inside downloaded archive."
  }
  $extractedDir = $exeFile.Directory.FullName

  New-Item -ItemType Directory -Force -Path $installRoot | Out-Null
  $destExe = Join-Path $installRoot "helix-server.exe"
  if (Test-Path $destExe) {
    $oldExe = "$destExe.old"
    Remove-Item -Force -ErrorAction SilentlyContinue $oldExe
    Move-Item -Force $destExe $oldExe -ErrorAction SilentlyContinue
  }
  Copy-Item -Force (Join-Path $extractedDir "helix-server.exe") $destExe

  $srcDist = Join-Path $extractedDir "dist"
  if (Test-Path $srcDist) {
    $destDist = Join-Path $installRoot "dist"
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $destDist
    Copy-Item -Recurse -Force $srcDist $destDist
  }

  # Add install dir to user PATH if missing
  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  if (-not $userPath) { $userPath = "" }
  if (($userPath -split ";") -notcontains $installRoot) {
    $newPath = if ($userPath) { "$userPath;$installRoot" } else { $installRoot }
    [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
    $env:Path = "$env:Path;$installRoot"
  }

  Write-Host "==> Installed: $destExe" -ForegroundColor Green

  if (-not $NoService) {
    $svcArgs = @("service", "install", "--host", $HostAddr, "--port", "$Port")
    if (-not $NoAutoUpdate) {
      $svcArgs += "--auto-update"
    }
    Write-Host "==> Installing Windows autostart Scheduled Task..." -ForegroundColor Cyan
    & $destExe @svcArgs
    Write-Host ""
    Write-Host "Helix Server is running and will automatically start on sign-in!" -ForegroundColor Green

    $ready = $false
    for ($i = 0; $i -lt 16; $i++) {
      try {
        $null = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
        $ready = $true
        break
      } catch {
        Start-Sleep -Milliseconds 500
      }
    }

    Write-Host ""
    if ($ready) {
      & $destExe pair
      Write-Host ""
      Write-Host "Useful commands:" -ForegroundColor Cyan
      Write-Host "  Pair another device anytime: helix-server pair"
      Write-Host "  Check service status:        helix-server service status"
      Write-Host "  Update manually:             helix-server update  (or Settings -> About)"
    } else {
      Write-Host "Run 'helix-server pair' to print a pairing code & QR code." -ForegroundColor Yellow
    }
  } else {
    Write-Host ""
    Write-Host "Run manually with:"
    Write-Host "  helix-server --host $HostAddr --port $Port"
  }
} finally {
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $tmpDir
}
