param(
  [Parameter(Mandatory = $true)]
  [string]$Token
)

$ErrorActionPreference = 'Stop'

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  throw '请用“以管理员身份运行”的 PowerShell 执行本脚本；安装 Windows 服务需要管理员权限。'
}

$exe = Join-Path $PSScriptRoot 'bin\cloudflared.exe'
if (-not (Test-Path $exe)) {
  & (Join-Path $PSScriptRoot 'install-cloudflared.ps1')
}

if ([string]::IsNullOrWhiteSpace($Token)) {
  throw 'Token 为空。请从 Cloudflare Zero Trust → Networks → Tunnels 复制连接器 Token。'
}

if (Get-Service -Name cloudflared -ErrorAction SilentlyContinue) {
  throw 'cloudflared 服务已存在。请先运行 .\uninstall-cloudflare-service.ps1，再重新安装。'
}

Write-Host '正在安装 cloudflared Windows 服务…'
& $exe service install $Token
Start-Sleep -Seconds 2

$svc = Get-Service -Name cloudflared -ErrorAction SilentlyContinue
if (-not $svc) {
  throw '服务未创建成功。请确认 Token 有效，并以管理员身份重试。'
}
if ($svc.Status -ne 'Running') { Start-Service cloudflared }
Get-Service cloudflared | Format-List Name,Status,StartType
Write-Host '安装完成。回到 Cloudflare 后台给隧道添加 Public Hostname，服务填 http://127.0.0.1:5273。' -ForegroundColor Green
