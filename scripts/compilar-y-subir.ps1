$ErrorActionPreference = "Continue"
$rootDir = Split-Path -Parent $PSScriptRoot
Set-Location $rootDir
Write-Host "Iniciando compilacion de verificacion..." -ForegroundColor Cyan
$buildOutput = & npm run tauri build 2>&1
$buildCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"

if ($buildCode -ne 0) {
    $buildText = ($buildOutput | Out-String)
    $errorLines = @()
    $lines = $buildOutput | ForEach-Object { $_.ToString() }
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match "(error\[|error:|Error |failed to build|Found \d+ error)") {
            $start = [Math]::Max(0, $i - 2)
            $end = [Math]::Min($lines.Count - 1, $i + 14)
            for ($j = $start; $j -le $end; $j++) { $errorLines += $lines[$j] }
            break
        }
    }
    $clipboardContent = if ($errorLines.Count -gt 0) { ($errorLines -join "`r`n") } else { ($lines | Select-Object -Last 35) -join "`r`n" }
    $clipboardContent | Set-Clipboard
    Write-Host "`n=======================================================" -ForegroundColor Red
    Write-Host "LA COMPILACION FALLO (Codigo de salida: $buildCode)" -ForegroundColor Red
    Write-Host "El error exacto fue COPIADO AUTOMATICAMENTE a tu portapapeles." -ForegroundColor Yellow
    Write-Host "Solo presiona Ctrl + V en el chat para enviarmelo." -ForegroundColor White
    Write-Host "No se subio nada a GitHub para proteger tu repositorio." -ForegroundColor Gray
    Write-Host "=======================================================" -ForegroundColor Red
    exit $buildCode
}

Write-Host "Compilacion 100% exitosa. Sincronizando con GitHub..." -ForegroundColor Green
git add src/ src-tauri/ noxen-setup/ package.json README.md .gitignore scripts/
$status = git status --porcelain
if ($status) {
    $date = Get-Date -Format "yyyy-MM-dd HH:mm"
    git commit -m "Compilacion verificada exitosa ($date)"
    git push origin main
    Write-Host "Codigo funcional sincronizado en GitHub." -ForegroundColor Green
} else {
    Write-Host "El repositorio ya estaba al dia." -ForegroundColor Gray
}
