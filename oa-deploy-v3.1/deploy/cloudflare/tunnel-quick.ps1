param([int]$Port = 5273)

$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot 'bin\cloudflared.exe'
if (-not (Test-Path $exe)) {
  & (Join-Path $PSScriptRoot 'install-cloudflared.ps1')
}

$local = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if (-not $local) {
  Write-Host "本机 $Port 端口未监听，先启动 OA…" -ForegroundColor Yellow
  & (Join-Path $PSScriptRoot 'start-oa.ps1') -Port $Port
  Start-Sleep -Seconds 1
  $local = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if (-not $local) { throw "OA 未能在 $Port 端口启动，已中止。" }
}

Write-Host '正在创建临时 Quick Tunnel；终端出现 https://xxxx.trycloudflare.com 即可访问。' -ForegroundColor Cyan
Write-Host '该地址每次重启都会变化，仅用于演示；正式使用请走 Token + Windows 服务。' -ForegroundColor DarkGray
& $exe tunnel --url "http://127.0.0.1:$Port" --no-autoupdate
