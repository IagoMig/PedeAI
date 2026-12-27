# Compila PedeAiPrintBridge.cs usando csc.exe (.NET Framework 4.x) para apps/print-bridge/dist/PedeAiPrintBridge.exe
# Compativel com Windows PowerShell 5.1 (sem && ou ||).

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppRoot = Split-Path -Parent $ScriptDir
$SourceFile = Join-Path $ScriptDir 'PedeAiPrintBridge.cs'
$DistDir = Join-Path $AppRoot 'dist'
$OutputExe = Join-Path $DistDir 'PedeAiPrintBridge.exe'
$CscPath = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path $CscPath)) {
    Write-Error "Compilador csc.exe nao encontrado em: $CscPath"
    exit 1
}

if (-not (Test-Path $SourceFile)) {
    Write-Error "Arquivo fonte nao encontrado: $SourceFile"
    exit 1
}

if (-not (Test-Path $DistDir)) {
    New-Item -ItemType Directory -Path $DistDir -Force | Out-Null
}

Write-Host "[PedeAi Print Bridge] Compilando $SourceFile ..."

& $CscPath `
    /nologo `
    /target:winexe `
    /optimize+ `
    /codepage:65001 `
    /out:"$OutputExe" `
    /reference:System.dll `
    /reference:System.Core.dll `
    /reference:System.Drawing.dll `
    /reference:System.Windows.Forms.dll `
    "$SourceFile"

if ($LASTEXITCODE -ne 0) {
    Write-Error "Falha na compilacao (codigo $LASTEXITCODE)."
    exit $LASTEXITCODE
}

if (-not (Test-Path $OutputExe)) {
    Write-Error "Executavel nao foi gerado em: $OutputExe"
    exit 1
}

$FileInfo = Get-Item $OutputExe
Write-Host "[PedeAi Print Bridge] Compilado com sucesso: $($FileInfo.FullName) ($($FileInfo.Length) bytes)"
exit 0
