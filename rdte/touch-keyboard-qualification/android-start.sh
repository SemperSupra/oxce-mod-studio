#!/usr/bin/env bash
# Disposable hosted-runner AVD, following the public runner census procedure.
set -euo pipefail
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
test -e /dev/kvm
if ! test -w /dev/kvm; then sudo setfacl -m "u:$(id -un):rw" /dev/kvm; fi
sdkmanager "emulator" "system-images;android-34;google_apis_playstore;x86_64" </dev/null
export ANDROID_USER_HOME="$RUNNER_TEMP/touch-android"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd --force -n touch-qa -k "system-images;android-34;google_apis_playstore;x86_64"
emulator @touch-qa -port 5554 -accel on -cores 2 -memory 3072 -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect >"$RUNNER_TEMP/touch-emulator.log" 2>&1 &
emu=$!
export ANDROID_SERIAL=emulator-5554
cleanup() {
  result=$?
  if [ "$result" -ne 0 ]; then tail -35 "$RUNNER_TEMP/touch-emulator.log" || true; fi
  adb reverse --remove tcp:8765 >/dev/null 2>&1 || true
  adb forward --remove tcp:9222 >/dev/null 2>&1 || true
  timeout 10 adb emu kill >/dev/null 2>&1 || kill "$emu" 2>/dev/null || true
}
trap cleanup EXIT
timeout 240 adb wait-for-device
for i in {1..120}; do
  if [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; then break; fi
  sleep 2
done
test "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1
adb shell pm path com.android.chrome | grep -q '^package:'
adb reverse tcp:8765 tcp:8765
adb shell am start -n com.android.chrome/com.google.android.apps.chrome.Main -a android.intent.action.VIEW -d about:blank
python3 rdte/touch-keyboard-qualification/android-onboard.py
adb forward tcp:9222 localabstract:chrome_devtools_remote
for i in {1..30}; do if curl -fsS http://127.0.0.1:9222/json/version >/dev/null; then break; fi; sleep 1; done
curl -fsS http://127.0.0.1:9222/json/version >/dev/null
adb shell getprop ro.build.version.release
adb shell dumpsys package com.android.chrome | grep -m1 versionName || true
node rdte/touch-keyboard-qualification/run.mjs
