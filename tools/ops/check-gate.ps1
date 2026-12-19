$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$root = Join-Path ([IO.Path]::GetTempPath()) ('fq-gate-' + [guid]::NewGuid().ToString('N'))
$original = $env:PATH
$gate = Join-Path $root 'ops/check.ps1'
try {
  [void][IO.Directory]::CreateDirectory((Split-Path $gate -Parent))
  Copy-Item -LiteralPath (Join-Path $repo '运维/检查部署.ps1') -Destination $gate
  foreach ($tool in @('npm','docker')) {
    Set-Content -Encoding utf8 -LiteralPath (Join-Path $root "$tool.ps1") -Value @'
$call = $MyInvocation.MyCommand.Name + ' ' + ($args -join ' ')
Write-Output $call
if ($call -eq $env:FQ_TEST_FAIL) { exit 9 }
exit 0
'@
  }
  $env:PATH = $root
  foreach ($tool in @('npm','docker')) {
    if ((Get-Command $tool).Source -ne (Join-Path $root "$tool.ps1")) { throw 'Missing mock' }
  }
  $calls = @('npm.ps1 ci', 'npm.ps1 run check', 'npm.ps1 run audit:prod', 'docker.ps1 compose config --quiet')
  foreach ($fail in ($calls + 'ok')) {
    $env:FQ_TEST_FAIL = $fail
    $lines = [Collections.Generic.List[string]]::new()
    $failed = $false
    try { & $gate 6>&1 | ForEach-Object { $lines.Add("$_") } }
    catch { if ($_.Exception.Message -notmatch '9') { throw }; $failed = $true }
    $count = if ($fail -eq 'ok') { 4 } else { 1 + $calls.IndexOf($fail) }
    if ($failed -ne ($fail -ne 'ok') -or (($lines -join '') -match '均已通过') -ne ($fail -eq 'ok') -or
        ($lines -match '^(npm|docker)\.ps1 ').Count -ne $count) { throw "Gate failure at $fail" }
  }
  Write-Output 'Deployment gate: all 5 cases passed.'
} finally {
  $env:PATH = $original
  Remove-Item -LiteralPath Env:FQ_TEST_FAIL -ErrorAction SilentlyContinue
  foreach ($file in @('npm.ps1','docker.ps1','ops/check.ps1')) {
    Remove-Item -LiteralPath (Join-Path $root $file) -ErrorAction SilentlyContinue
  }
  [IO.Directory]::Delete((Split-Path $gate -Parent))
  [IO.Directory]::Delete($root)
}
