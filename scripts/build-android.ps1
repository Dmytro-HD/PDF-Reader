$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path -LiteralPath 'node_modules')) { throw 'Run npm ci first.' }
if (-not $env:ANDROID_HOME) {
  $androidSdk = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Android\Sdk'
  if (Test-Path -LiteralPath $androidSdk) { $env:ANDROID_HOME = $androidSdk }
}
if (-not $env:ANDROID_HOME) { throw 'Set ANDROID_HOME to the local Android SDK.' }
if (-not $env:JAVA_HOME) {
  $androidJbr = 'C:\Program Files\Android\Android Studio\jbr'
  if (Test-Path -LiteralPath $androidJbr) { $env:JAVA_HOME = $androidJbr }
}
& npm.cmd run build:viewer
if ($LASTEXITCODE -ne 0) { throw 'PDF viewer build failed.' }
& npx.cmd expo prebuild --platform android --no-install --no-clean
if ($LASTEXITCODE -ne 0) { throw 'Android prebuild failed.' }
Push-Location android
try {
  & .\gradlew.bat app:assembleRelease '-PreactNativeArchitectures=arm64-v8a,x86_64' --console=plain
  if ($LASTEXITCODE -ne 0) { throw 'Gradle APK build failed.' }
} finally { Pop-Location }
New-Item -ItemType Directory -Path artifacts -Force | Out-Null
Copy-Item -LiteralPath android\app\build\outputs\apk\release\app-release.apk -Destination artifacts\pdf-reader.apk -Force
Write-Host 'APK ready: artifacts\pdf-reader.apk'
Write-Host 'Local testing build signed with the debug key; not a store release.'
