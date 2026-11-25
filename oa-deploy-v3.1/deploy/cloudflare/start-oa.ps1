param([int]$Port = 5273)

$ErrorActionPreference = 'Stop'
$Root = Resolve-Path (Join-Path $PSScriptRoot '..\..')

$listening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($listening) {
  Write-Host "OA 已在 $Port 端口运行，无需重复启动。" -ForegroundColor Green
  return
}

$node = Join-Path $Root 'runtime\node.exe'
if (-not (Test-Path $node)) {
  $node = 'node'
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw '未找到 runtime\node.exe，也未在 PATH 中找到 node。'
  }
}

Start-Process -FilePath $node `
  -ArgumentList 'server.js' `
  -WorkingDirectory $Root `
  -RedirectStandardOutput (Join-Path $Root 'server.out.log') `
  -RedirectStandardError (Join-Path $Root 'server.err.log') `
  -WindowStyle Hidden

Start-Sleep -Seconds 2
$check = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if (-not $check) {
  throw '启动失败，请查看 server.err.log 与 server.out.log。'
}
Write-Host "OA 已启动：http://localhost:$Port" -ForegroundColor Green
