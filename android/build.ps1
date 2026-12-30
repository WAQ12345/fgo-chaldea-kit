# Standalone Windows Android SDK APK build script (PowerShell 5.1+ / 7+).
# Mirrors android/build.sh. Manifest minSdk 26, targetSdk 35.
# Release signing: set KEYSTORE_PATH, KEYSTORE_PASS, KEY_ALIAS (never commit keystores).
param(
    [string]$KeystorePath = $env:KEYSTORE_PATH,
    [string]$KeystorePass = $env:KEYSTORE_PASS,
    [string]$KeyAlias = $env:KEY_ALIAS
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

try {
    # Locate Android SDK
    $sdk = $env:ANDROID_HOME
    if (-not $sdk -or -not (Test-Path $sdk)) {
        foreach ($cand in @(
            "$env:LOCALAPPDATA\Android\Sdk",
            'D:\Application\AppData\AndroidSDK',
            'C:\Android\Sdk',
            'D:\Android\Sdk'
        )) {
            if (Test-Path $cand) { $sdk = $cand; break }
        }
    }
    if (-not $sdk -or -not (Test-Path $sdk)) {
        throw 'Set ANDROID_HOME to your Android SDK directory.'
    }

    $btDir = Get-ChildItem "$sdk\build-tools" -Directory | Sort-Object { [version]($_.Name -replace '-.*$','') } | Select-Object -Last 1
    if (-not $btDir) { throw "No build-tools found under $sdk\build-tools" }
    $tools = $btDir.FullName

    $plat = Get-ChildItem "$sdk\platforms\android-*\android.jar" | Sort-Object FullName | Select-Object -Last 1
    if (-not $plat) { throw "No android.jar found under $sdk\platforms" }
    $jar = $plat.FullName

    # Locate JDK 11+ (prefer JDK 17 if available)
    $jdkBin = $null
    foreach ($cand in @(
        (Join-Path $env:JAVA_HOME 'bin'),
        'D:\Application\Java\jdk-17.0.2\bin',
        (Split-Path -Parent (Get-Command javac -ErrorAction SilentlyContinue).Source)
    )) {
        if ($cand -and (Test-Path (Join-Path $cand 'javac.exe'))) { $jdkBin = $cand; break }
    }
    if (-not $jdkBin) { throw 'JDK 11+ (javac.exe) not found. Set JAVA_HOME.' }

    # Locate Python for zipping classes.dex into app.apk
    $py = Join-Path $RepoRoot 'capture\.venv\Scripts\python.exe'
    if (-not (Test-Path $py)) { $py = (Get-Command python -ErrorAction Stop).Source }

    # Rebuild demo offline terminal
    node terminal/scripts/build.mjs
    if ($LASTEXITCODE -ne 0) { throw 'terminal/scripts/build.mjs failed' }

    $work = Join-Path ([System.IO.Path]::GetTempPath()) ("chaldea-apk-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Force -Path "$work\assets", "$work\classes", "$work\res\drawable", "$RepoRoot\dist" | Out-Null

    try {
        Copy-Item "$RepoRoot\terminal\index.html" "$work\assets\index.html"
        Copy-Item "$RepoRoot\terminal\icons\icon-192.png" "$work\res\drawable\archive.png"

        & "$tools\aapt2.exe" compile --dir "$work\res" -o "$work\res.zip"
        if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile failed' }

        & "$tools\aapt2.exe" link -I "$jar" --manifest "$RepoRoot\android\AndroidManifest.xml" -A "$work\assets" -o "$work\app.apk" "$work\res.zip"
        if ($LASTEXITCODE -ne 0) { throw 'aapt2 link failed' }

        $javaFiles = Get-ChildItem "$RepoRoot\android\src\local\chaldea\archive\*.java" | Select-Object -ExpandProperty FullName
        & "$jdkBin\javac.exe" --release 11 -encoding UTF-8 -classpath "$jar" -d "$work\classes" @javaFiles
        if ($LASTEXITCODE -ne 0) { throw 'javac failed' }

        $classFiles = Get-ChildItem "$work\classes\local\chaldea\archive\*.class" | Select-Object -ExpandProperty FullName
        & "$tools\d8.bat" --lib "$jar" --min-api 26 --output "$work" @classFiles
        if ($LASTEXITCODE -ne 0) { throw 'd8 failed' }

        & $py -c "import zipfile; z=zipfile.ZipFile(r'$work\app.apk','a',zipfile.ZIP_DEFLATED); z.write(r'$work\classes.dex','classes.dex'); z.close()"
        if ($LASTEXITCODE -ne 0) { throw 'zip classes.dex failed' }

        & "$tools\zipalign.exe" -f 4 "$work\app.apk" "$work\aligned.apk"
        if ($LASTEXITCODE -ne 0) { throw 'zipalign failed' }

        if (-not $KeystorePath) { $KeystorePath = Join-Path $RepoRoot 'dist\test-only.jks' }
        if (-not $KeystorePass) { $KeystorePass = 'android' }
        if (-not $KeyAlias) { $KeyAlias = 'test' }

        if (-not (Test-Path $KeystorePath)) {
            $ksDir = Split-Path -Parent $KeystorePath
            if ($ksDir -and -not (Test-Path $ksDir)) { New-Item -ItemType Directory -Force -Path $ksDir | Out-Null }
            & "$jdkBin\keytool.exe" -genkeypair -keystore $KeystorePath -storepass $KeystorePass -keypass $KeystorePass `
                -alias $KeyAlias -keyalg RSA -keysize 2048 -validity 3650 -dname 'CN=Chaldea Local Capture'
            if ($LASTEXITCODE -ne 0) { throw 'keytool failed' }
        }

        $manifestText = Get-Content "$RepoRoot\android\AndroidManifest.xml" -Raw -Encoding UTF8
        $mVer = [regex]::Match($manifestText, 'android:versionName="([^"]+)"')
        if (-not $mVer.Success) { throw 'Missing android:versionName in AndroidManifest.xml' }
        $version = $mVer.Groups[1].Value

        $outApk = Join-Path $RepoRoot "dist\chaldea-capture-v$version.apk"
        $env:JAVA_HOME = Split-Path -Parent $jdkBin
        & "$tools\apksigner.bat" sign --v2-signing-enabled true --v3-signing-enabled true `
            --ks $KeystorePath --ks-key-alias $KeyAlias --ks-pass "pass:$KeystorePass" --out $outApk "$work\aligned.apk"
        if ($LASTEXITCODE -ne 0) { throw 'apksigner sign failed' }

        & "$tools\apksigner.bat" verify --print-certs $outApk
        if ($LASTEXITCODE -ne 0) { throw 'apksigner verify failed' }

        Copy-Item -Force $outApk (Join-Path $RepoRoot 'dist\chaldea-test.apk')
        $item = Get-Item $outApk
        Write-Output "BUILT: $($item.FullName) ($($item.Length) bytes)"
    } finally {
        if (Test-Path $work) { Remove-Item -Recurse -Force $work }
    }
} finally {
    Pop-Location
}
