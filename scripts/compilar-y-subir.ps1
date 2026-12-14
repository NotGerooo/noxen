$ErrorActionPreference = "Stop"
$rootDir = "C:\Users\geron\NOXEN"
Set-Location $rootDir
Write-Host "Iniciando compilacion de verificacion..." -ForegroundColor Cyan
npm run tauri build
if ($LASTEXITCODE -ne 0) {
    Write-Host "La compilacion fallo. No se subira nada a GitHub." -ForegroundColor Red
    exit $LASTEXITCODE
}
Write-Host "Compilacion exitosa. Sincronizando con GitHub..." -ForegroundColor Green
git add src/ src-tauri/ noxen-setup/ package.json README.md .gitignore scripts/
$status = git status --porcelain
if ($status) {
    $date = Get-Date -Format "yyyy-MM-dd HH:mm"
    git commit -m "Compilacion verificada exitosa ($date)"
    git push origin main
    Write-Host "Codigo funcional sincronizado en GitHub." -ForegroundColor Green
} else {
    Write-Host "No habia cambios pendientes de codigo." -ForegroundColor Gray
}
