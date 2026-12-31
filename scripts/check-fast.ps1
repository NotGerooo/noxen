param([switch]$Force)
$ErrorActionPreference = 'Stop'
$rootDir = Split-Path -Parent $PSScriptRoot
$cacheDir = Join-Path $rootDir 'node_modules\.tmp'
$cacheFile = Join-Path $cacheDir 'noxen-check-cache.json'
function Get-DirSig([string[]]$paths) {
    $sb = New-Object System.Text.StringBuilder
    foreach ($p in $paths) {
        if (-not (Test-Path -LiteralPath $p)) { continue }
        $it = Get-Item -LiteralPath $p
        $files = if ($it.PSIsContainer) { Get-ChildItem -LiteralPath $p -Recurse -File | Sort-Object FullName } else { @($it) }
        foreach ($f in $files) {
            if ($f.FullName -match '[\\/](node_modules|target|dist|\.git)[\\/]') { continue }
            $null = $sb.Append($f.FullName).Append('|').Append($f.Length).Append('|').Append($f.LastWriteTimeUtc.Ticks).Append(';')
        }
    }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($sb.ToString())
    return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '')
}
function Start-Proc([string]$name, [string]$file, [string]$argStr, [string]$cwd) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $file
    $psi.Arguments = $argStr
    $psi.WorkingDirectory = $cwd
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $p = New-Object System.Diagnostics.Process
    $p.StartInfo = $psi
    $null = $p.Start()
    return @{ Name = $name; P = $p; OutTask = $p.StandardOutput.ReadToEndAsync(); ErrTask = $p.StandardError.ReadToEndAsync() }
}
$feSig = Get-DirSig @((Join-Path $rootDir 'src'), (Join-Path $rootDir 'index.html'), (Join-Path $rootDir 'package.json'), (Join-Path $rootDir 'package-lock.json'), (Join-Path $rootDir 'tsconfig.json'), (Join-Path $rootDir 'tsconfig.node.json'), (Join-Path $rootDir 'vite.config.ts'), (Join-Path $rootDir 'src-tauri\tauri.conf.json'))
$beSig = Get-DirSig @((Join-Path $rootDir 'src-tauri\src'), (Join-Path $rootDir 'src-tauri\Cargo.toml'), (Join-Path $rootDir 'src-tauri\Cargo.lock'), (Join-Path $rootDir 'src-tauri\tauri.conf.json'), (Join-Path $rootDir 'src-tauri\build.rs'), (Join-Path $rootDir 'src-tauri\.cargo\config.toml'))
$prev = $null
if ((-not $Force) -and (Test-Path -LiteralPath $cacheFile)) { try { $prev = Get-Content -LiteralPath $cacheFile -Raw | ConvertFrom-Json } catch {} }
$needFe = $Force -or (-not $prev) -or ($prev.fe -ne $feSig)
$needBe = $Force -or (-not $prev) -or ($prev.be -ne $beSig)
$sw = [System.Diagnostics.Stopwatch]::StartNew()
if ((-not $needFe) -and (-not $needBe)) {
    $sw.Stop()
    Write-Host ('SKIP ambos (sin cambios) en {0:N3}s' -f $sw.Elapsed.TotalSeconds)
    exit 0
}
$procs = @()
if ($needFe) { $procs += Start-Proc 'npm run build' 'cmd.exe' '/c npm run build' $rootDir }
if ($needBe) { $procs += Start-Proc 'cargo check' 'cargo.exe' 'check --manifest-path src-tauri\Cargo.toml' $rootDir }
$failed = $false
$report = New-Object System.Text.StringBuilder
foreach ($j in $procs) {
    $j.P.WaitForExit()
    $c = [int]$j.P.ExitCode
    $o = $j.OutTask.GetAwaiter().GetResult()
    $e = $j.ErrTask.GetAwaiter().GetResult()
    $j.P.Dispose()
    if ($c -ne 0) {
        $failed = $true
        $null = $report.AppendLine('=== FALLO ' + $j.Name + ' (code ' + $c + ') ===').AppendLine($o).AppendLine($e)
    }
}
$sw.Stop()
if ($failed) {
    Write-Output ($report.ToString())
    exit 1
}
$null = New-Item -ItemType Directory -Path $cacheDir -Force
$newCache = @{ fe = $feSig; be = $beSig } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText($cacheFile, $newCache, (New-Object System.Text.UTF8Encoding($false)))
Write-Host ('OK fe=' + $needFe + ' be=' + $needBe + (' en {0:N2}s' -f $sw.Elapsed.TotalSeconds))
exit 0