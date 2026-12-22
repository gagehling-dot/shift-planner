#!/bin/bash
# Builds android/build/shift-widget.apk with Google's basic tools (no Gradle).
# The signing key lives outside the project. Keep it: updates only install over the app if the key is the same.
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home -v 21)}"
PATH="$JAVA_HOME/bin:$PATH"
BT="$SDK/build-tools/36.0.0"; JAR="$SDK/platforms/android-36/android.jar"
KEY="$HOME/Library/Android/shift-widget.keystore"
rm -rf build; mkdir -p build/gen build/classes build/dex
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -I "$JAR" --manifest AndroidManifest.xml --java build/gen --min-sdk-version 31 --target-sdk-version 36 \
  --version-code "$(date +%y%m%d%H)" --version-name "$(date +%Y-%m-%d)" -o build/base.apk build/res.zip
javac -Xlint:-options -source 17 -target 17 -encoding UTF-8 -cp "$JAR" -d build/classes $(find src build/gen -name '*.java')
"$BT/d8" --release --min-api 31 --lib "$JAR" --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -q ../base.apk classes.dex)
"$BT/zipalign" -f 4 build/base.apk build/aligned.apk
[ -f "$KEY" ] || keytool -genkeypair -keystore "$KEY" -storepass android -alias widget -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Shift Planner widget"
"$BT/apksigner" sign --ks "$KEY" --ks-pass pass:android --out build/shift-widget.apk build/aligned.apk
"$BT/apksigner" verify build/shift-widget.apk
ls -lh build/shift-widget.apk
