$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$miruNode = Get-Command node -ErrorAction SilentlyContinue
if ($miruNode) {
    & $miruNode.Source --env-file-if-exists=.env server.mjs
} else {
    $miruBundledNode = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
    if (-not (Test-Path -LiteralPath $miruBundledNode)) { throw 'Instale Node.js 24 ou superior para iniciar a egg.' }
    & $miruBundledNode --env-file-if-exists=.env server.mjs
}
