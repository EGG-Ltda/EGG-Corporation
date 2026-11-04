$ErrorActionPreference = 'Stop'
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$eggNode = if ($nodeCommand) { $nodeCommand.Source } else {
    Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
}
$eggName = Read-Host 'Seu nome'
$eggEmail = Read-Host 'Seu e-mail'
$eggPassword = Read-Host 'Sua senha (mínimo de 10 caracteres)' -AsSecureString
$eggSecret = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($eggPassword)
try {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    @{name=$eggName; email=$eggEmail; password=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($eggSecret)} |
        ConvertTo-Json -Compress | & $eggNode (Join-Path $PSScriptRoot 'master-sql.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível gerar o SQL.' }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($eggSecret)
    $eggPassword.Dispose()
}
