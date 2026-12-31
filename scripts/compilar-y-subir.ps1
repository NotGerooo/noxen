param([switch]$Publish, [switch]$SkipSetup)
$ErrorActionPreference = 'Stop'
$rootDir = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $rootDir
$utf8 = New-Object System.Text.UTF8Encoding($false)
Write-Host "Compilando Noxen Launcher (unica compilacion)..." -ForegroundColor Cyan
$prevEap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
& npm run tauri build 2>&1 | Tee-Object -Variable buildOut
$code = $LASTEXITCODE; $ErrorActionPreference = $prevEap
if ($code -ne 0) { $txt = ($buildOut | Out-String); if ($txt.Length -gt 100000) { $txt = $txt.Substring($txt.Length - 100000) }; Set-Clipboard -Value $txt; throw "Fallo npm run tauri build ($code)" }
if ($Publish) {
    $verLine = Get-Content (Join-Path $rootDir "src\appVersion.ts") -Raw
    if ($verLine -notmatch '"([^"]+)"') { throw "No se pudo leer version en appVersion.ts" }
    $tag = "v" + $Matches[1]
    $exe = Join-Path $rootDir "src-tauri\target\release\noxen.exe"
    $stage = Join-Path ([System.IO.Path]::GetTempPath()) ("noxen-rel-" + $tag)
    $null = New-Item -ItemType Directory -Path $stage -Force
    Copy-Item $exe (Join-Path $stage "noxen.exe") -Force
    $files = @((Join-Path $stage "noxen.exe"))
    if (-not $SkipSetup) {
        $nsDir = Join-Path $rootDir "noxen-setup"
        Compress-Archive -Path $exe -DestinationPath (Join-Path $nsDir "payload.zip") -Force
        Push-Location $nsDir; & npm run tauri build; $sc = $LASTEXITCODE; Pop-Location
        if ($sc -ne 0) { throw "Fallo build de noxen-setup ($sc)" }
        Copy-Item (Join-Path $nsDir "src-tauri\target\release\noxen-setup.exe") (Join-Path $stage "Noxen-Setup.exe") -Force
        $files += (Join-Path $stage "Noxen-Setup.exe")
    }
    foreach ($f in @($files)) {
        $h = (Get-FileHash $f -Algorithm SHA256).Hash.ToLower()
        $sf = $f + ".sha256"
        [System.IO.File]::WriteAllText($sf, "$h  $(Split-Path -Leaf $f)`n", $utf8)
        $files += $sf
    }
    & gh release create $tag @files --title $tag --notes-file (Join-Path $rootDir "RELEASE_NOTES.md") --latest
    if ($LASTEXITCODE -ne 0) { throw "Fallo gh release create $tag" }
    Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host "Listo." -ForegroundColor Green
