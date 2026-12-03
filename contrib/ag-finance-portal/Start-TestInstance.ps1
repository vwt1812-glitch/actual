$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$testDirectory = Join-Path $PSScriptRoot 'data\test-instance'
if (-not (Test-Path -LiteralPath (Join-Path $testDirectory 'portal.sqlite'))) {
    throw 'Testinstanz fehlt. Zuerst node scripts/setup-test-instance.ts ausführen.'
}
if (-not (Test-Path -LiteralPath 'dist\server.js')) {
    throw 'Portal noch nicht gebaut. Zuerst npm run build ausführen.'
}
$testConfig = Get-Content -LiteralPath (Join-Path $testDirectory 'config.json') -Raw | ConvertFrom-Json
if ($testConfig.testMode -ne $true -or $testConfig.actual) {
    throw 'Testkonfiguration benötigt testMode und darf keine Actual-Verbindung enthalten.'
}
$env:PORTAL_DB = Join-Path $testDirectory 'portal.sqlite'
$env:PORTAL_CONFIG = Join-Path $testDirectory 'config.json'
$env:PORTAL_HOST = '127.0.0.1'
$env:PORTAL_PORT = '5010'
$env:PORTAL_ORIGIN = 'http://127.0.0.1:5010'
$env:PORTAL_ENABLE_BANK_SYNC = '0'
$env:PORTAL_ENABLE_FILE_BOOKING = '0'
$env:PORTAL_ENABLE_RECEIPT_PUBLISH = '0'
$portablePoppler = Get-ChildItem -LiteralPath (Join-Path $testDirectory 'tools\poppler') -Filter 'pdftotext.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if ($portablePoppler) { $env:PATH = "$($portablePoppler.DirectoryName);$env:PATH" }
$portableTesseract = Join-Path $testDirectory 'tools\tesseract'
if (Test-Path -LiteralPath (Join-Path $portableTesseract 'tesseract.exe')) {
    $env:PATH = "$portableTesseract;$env:PATH"
    $env:TESSDATA_PREFIX = Join-Path $portableTesseract 'tessdata'
}
foreach ($tool in @('pdfinfo', 'pdftotext', 'pdftoppm', 'tesseract')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Lokale Texterkennung benötigt $tool. Werkzeuge vor dem Start bereitstellen."
    }
}
node dist/server.js
