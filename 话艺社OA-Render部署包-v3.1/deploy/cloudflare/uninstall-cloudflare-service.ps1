param()

$ErrorActionPreference = 'Stop'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw '请用管理员 PowerShell 执行。' }

$exe = Join-Path $PSScriptRoot 'bin\cloudflared.exe'
if (Get-Service -Name cloudflared -ErrorAction SilentlyContinue) {
  Stop-Service cloudflared -Force -ErrorAction SilentlyContinue
  & $exe service uninstall
  Write-Host 'cloudflared 服务已卸载。' -ForegroundColor Green
} else {
  Write-Host '未发现 cloudflared 服务。'
}
