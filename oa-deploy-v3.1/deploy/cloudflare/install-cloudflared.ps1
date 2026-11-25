param()

$ErrorActionPreference = 'Stop'
$binDir = Join-Path $PSScriptRoot 'bin'
$exe = Join-Path $binDir 'cloudflared.exe'
$url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'

New-Item -ItemType Directory -Force -Path $binDir | Out-Null

if (-not (Test-Path $exe)) {
  Write-Host '正在从 Cloudflare 官方 GitHub 下载 cloudflared（约 53 MB）…'
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest -Uri $url -OutFile $exe -UseBasicParsing
  Unblock-File -Path $exe
} else {
  Write-Host "已存在连接器：$exe"
}

& $exe --version
Write-Host 'cloudflared 就绪。' -ForegroundColor Green
