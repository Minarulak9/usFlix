# Optional install for a fresh clone on Windows x64. Never starts a tunnel.
$ErrorActionPreference = 'Stop'
$target = Join-Path $PSScriptRoot '../data'
New-Item -Path $target -ItemType Directory -Force | Out-Null
$binary = Join-Path $target 'cloudflared.exe'
$expected = '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264'
if (Test-Path -LiteralPath $binary) {
    if ((Get-FileHash -LiteralPath $binary).Hash -ne $expected) {
        throw 'An existing version is already present. It was left unchanged.'
    }
} else {
    $part = Join-Path $target ('cloudflared-' + [guid]::NewGuid().ToString() + '.part')
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe' -OutFile $part
    if ((Get-FileHash -LiteralPath $part).Hash -ne $expected) { throw 'Checksum mismatch. The download will not be used.' }
    Move-Item -LiteralPath $part -Destination $binary
}
& $binary --version
