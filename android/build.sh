#!/bin/sh
# Standalone Android SDK build. Manifest minSdk 26, targetSdk 35. Tested with SDK 36.
set -eu
cd "$(dirname "$0")/.."

sdk="${ANDROID_HOME:-}"
if [ -z "$sdk" ] || [ ! -d "$sdk" ]; then
  for cand in "$HOME/Android/sdk" "$HOME/Library/Android/sdk"; do
    if [ -d "$cand" ]; then
      sdk="$cand"
      break
    fi
  done
fi
[ -n "$sdk" ] && [ -d "$sdk" ] || { echo "Set ANDROID_HOME to Android SDK directory" >&2; exit 1; }

if [ -n "${BUILD_TOOLS:-}" ] && [ -d "$sdk/build-tools/$BUILD_TOOLS" ]; then
  tools="$sdk/build-tools/$BUILD_TOOLS"
else
  tools=$(ls -d "$sdk/build-tools"/* 2>/dev/null | sort -V | tail -n 1)
fi
[ -n "$tools" ] && [ -d "$tools" ] || { echo "No Android build-tools found under $sdk/build-tools" >&2; exit 1; }

if [ -n "${ANDROID_API:-}" ] && [ -f "$sdk/platforms/android-$ANDROID_API/android.jar" ]; then
  jar="$sdk/platforms/android-$ANDROID_API/android.jar"
else
  jar=$(ls "$sdk/platforms"/android-*/android.jar 2>/dev/null | sort -V | tail -n 1)
fi
[ -n "$jar" ] && [ -f "$jar" ] || { echo "No android.jar found under $sdk/platforms" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/assets" "$work/classes" "$work/res/drawable" dist

node terminal/scripts/build.mjs
cp terminal/index.html "$work/assets/"
cp terminal/icons/icon-192.png "$work/res/drawable/archive.png"

"$tools/aapt2" compile --dir "$work/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$jar" --manifest android/AndroidManifest.xml -A "$work/assets" -o "$work/app.apk" "$work/res.zip"

javac --release 11 -encoding UTF-8 -classpath "$jar" -d "$work/classes" \
  android/src/local/chaldea/archive/*.java

"$tools/d8" --lib "$jar" --min-api 26 --output "$work" \
  "$work"/classes/local/chaldea/archive/*.class

(cd "$work" && zip -q app.apk classes.dex)
"$tools/zipalign" -f 4 "$work/app.apk" "$work/aligned.apk"

key="${KEYSTORE_PATH:-dist/test-only.jks}"
ks_pass="${KEYSTORE_PASS:-android}"
key_alias="${KEY_ALIAS:-test}"
if [ ! -f "$key" ]; then
  (umask 077; keytool -genkeypair -keystore "$key" -storepass "$ks_pass" -keypass "$ks_pass" \
    -alias "$key_alias" -keyalg RSA -validity 3650 -dname 'CN=Chaldea Local Capture')
fi

version=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' android/AndroidManifest.xml)
[ -n "$version" ] || { echo "Missing versionName" >&2; exit 1; }
out_apk="dist/chaldea-capture-v$version.apk"
"$tools/apksigner" sign --v2-signing-enabled true --v3-signing-enabled true \
  --ks "$key" --ks-pass "pass:$ks_pass" --out "$out_apk" "$work/aligned.apk"
"$tools/apksigner" verify --verbose "$out_apk"
cp -f "$out_apk" dist/chaldea-test.apk
ls -lh "$out_apk"
