param(
  [ValidateRange(1,36500)][int]$RetentionDays = 14,
  [switch]$PassThru
)
$ErrorActionPreference = 'Stop'
$envPath = Join-Path (Split-Path -Parent $PSScriptRoot) '.env'
if (-not (Test-Path -LiteralPath $envPath)) { throw '缺少 .env，请先执行首次配置。' }
$native = Select-String -LiteralPath $envPath -Pattern '^DEPLOYMENT_MODE=native\s*$' -Quiet
& (Join-Path $PSScriptRoot '执行在线备份.ps1') -Kind uploads -Native:$native -RetentionDays $RetentionDays -PassThru:$PassThru
