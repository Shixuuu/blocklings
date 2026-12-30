#!/bin/sh
# Tests and builds the Android app and puts it where the plugin gives it out. Needs JDK 21 (JAVA_HOME) and the Android SDK
# (ANDROID_HOME); android/README.md says how it is signed. Raise versionCode in android/app/build.gradle.kts first.
set -e
cd "$(dirname "$0")/../android"
../scripts/fetch-speech.sh
./gradlew --no-daemon --console=plain -q :app:testDebugUnitTest :app:assembleRelease
cp app/build/outputs/apk/release/app-release.apk ../assets/pi.apk
ls -l ../assets/pi.apk
