$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  npm ci
  if ($LASTEXITCODE -ne 0) { throw "npm ci 失败，退出码 $LASTEXITCODE" }
  npm run check
  if ($LASTEXITCODE -ne 0) { throw "npm run check 失败，退出码 $LASTEXITCODE" }
  npm run audit:prod
  if ($LASTEXITCODE -ne 0) { throw "npm run audit:prod 失败，退出码 $LASTEXITCODE" }
  docker compose config --quiet
  if ($LASTEXITCODE -ne 0) { throw "docker compose 配置检查失败，退出码 $LASTEXITCODE" }
} finally { Pop-Location }
Write-Host 'AI 文档、代码构建、测试、依赖审计和 Compose 配置检查均已通过。' -ForegroundColor Green
