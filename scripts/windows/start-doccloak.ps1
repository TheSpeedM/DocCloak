# Start DocCloak preview server (hidden) if not running yet, then open it in the browser
# -ToolOnly -> open without the landing sections (?tool-only)
param([switch]$ToolOnly)

$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$port = 5180
$url = "http://localhost:$port/"

if ($ToolOnly) {
    $url += "?tool-only"
}

function Test-Listening {
    $null -ne (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

if (-not (Test-Listening)) {
    Start-Process -FilePath "npm.cmd" -ArgumentList "run", "preview", "--", "--port", "$port", "--strictPort" `
        -WorkingDirectory $root -WindowStyle Hidden

    # vite preview needs a sec or two
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 500
        if (Test-Listening) { break }
    }
}

Start-Process $url
