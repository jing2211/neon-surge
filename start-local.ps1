$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$project = $PSScriptRoot
$runtime = Join-Path $project '.local'
$cloudflared = Join-Path $runtime 'cloudflared.exe'
$log = Join-Path $runtime 'tunnel.log'
New-Item -ItemType Directory -Force -Path $runtime | Out-Null

if (-not (Test-Path -LiteralPath $cloudflared)) {
    Write-Host 'Downloading cloudflared from official Cloudflare GitHub...'
    Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile $cloudflared -UseBasicParsing
}

if (Test-Path -LiteralPath $log) { Remove-Item -LiteralPath $log }
$tunnel = Start-Process -FilePath $cloudflared -ArgumentList @('tunnel', '--url', 'http://localhost:3000') -WorkingDirectory $runtime -WindowStyle Hidden -PassThru -RedirectStandardError $log

try {
    $appUrl = $null
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 1
        if ($tunnel.HasExited) { throw 'Tunnel stopped. Check .local/tunnel.log.' }
        if (Test-Path -LiteralPath $log) {
            $content = Get-Content -LiteralPath $log -Raw
            if ($content -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $appUrl = $Matches[0]; break }
        }
    }
    if (-not $appUrl) { throw 'Tunnel did not provide an HTTPS URL within 60 seconds.' }

    Write-Host "Temporary HTTPS URL: $appUrl"
    $secret = Read-Host 'Enter Telegram bot token' -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    try { $env:BOT_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
    $env:APP_URL = $appUrl
    $env:PORT = '3000'
    Write-Host 'Starting game and bot. Keep this window open. Press Ctrl+C to stop.'
    Push-Location $project
    try { node server/index.js } finally { Pop-Location }
}
finally {
    if ($tunnel -and -not $tunnel.HasExited) { Stop-Process -Id $tunnel.Id -Force }
    Remove-Item Env:BOT_TOKEN -ErrorAction SilentlyContinue
}
