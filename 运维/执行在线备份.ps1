param(
  [Parameter(Mandatory)][ValidateSet('uploads','database')][string]$Kind,
  [ValidateRange(1,36500)][int]$RetentionDays = 14,
  [switch]$Native,
  [switch]$PassThru
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Get-Command -Name 'python3','python' -CommandType Application -ErrorAction SilentlyContinue |
  Where-Object { $_.Source -notmatch '\\WindowsApps\\python(3)?\.exe$' } |
  Select-Object -First 1
if (-not $python) { throw '未找到 Python 3.10+，跳过本次备份，应用保持在线。' }
$options = @('-I','-B',(Join-Path $PSScriptRoot 'online_backup.py'),'--single',$Kind,'--retention',$RetentionDays)
if ($Native) { $options += '--native' }
$name = & $python.Source @options
if ($LASTEXITCODE -ne 0 -or $name -isnot [string] -or $name -notmatch '^fengqi-(uploads-)?\d{8}-\d{6}-\d{6}\.(dump|tar\.gz)$') {
  throw '在线备份未通过，已放弃本次副本，不执行停机操作。'
}
$file = Get-Item -LiteralPath (Join-Path (Join-Path $root 'backups') $name)
if ($file.Length -le 0) { throw '备份文件为空。' }
Write-Host "在线备份完成 $($file.Name)" -ForegroundColor Green
if ($PassThru) { $file }
