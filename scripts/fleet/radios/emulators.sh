#!/usr/bin/env bash
# Android emulators as phones that share nearby (docs/fleet-simulation.md, Real radios): a Mac with Android Studio.
#   emulators.sh build                 the test app: the module's Kotlin as it is, behind a socket (app/Main.kt)
#   emulators.sh up <avd>:<port> ...   read-only copies, so nothing in the avd changes; ports are even, from 5554
#   emulators.sh put <port> ...        installs the test app and allows it the radios
#   emulators.sh down                  stops the ones `up` started
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
sdk=${ANDROID_HOME:-$HOME/Library/Android/sdk}
out=${RADIOS_OUT:-${TMPDIR:-/tmp}/langquest-radios}
adb=$sdk/platform-tools/adb
# RADIOS_KOTLIN: another copy of the module's Kotlin, to try a change or to log more.
kotlin_from=${RADIOS_KOTLIN:-$root/apps/mobile/modules/nearby-link/android/src/main/java}
mkdir -p "$out"

build() {
  local studio="/Applications/Android Studio.app/Contents" tools platform annotation kotlin
  export JAVA_HOME=${JAVA_HOME:-$studio/jbr/Contents/Home}
  export PATH="$JAVA_HOME/bin:$PATH"
  tools=$(ls -d "$sdk"/build-tools/* | sort -V | tail -1)
  platform=$(ls -d "$sdk"/platforms/android-* | sort -V | tail -1)/android.jar
  annotation=$(find "$HOME/.gradle/caches/modules-2/files-2.1/androidx.annotation/annotation-jvm" -name 'annotation-jvm-*[0-9].jar' | sort -V | tail -1)
  kotlin=$studio/plugins/Kotlin/kotlinc
  rm -rf "$out/app"
  mkdir -p "$out/app/dex"
  # Everything but the two files that need Expo and AndroidX.
  find "$kotlin_from" -name '*.kt' ! -name NearbyLinkModule.kt ! -name InstallFileShare.kt > "$out/app/sources"
  "$kotlin/bin/kotlinc" -nowarn -no-jdk -jvm-target 17 -cp "$platform:$annotation" -d "$out/app/app.jar" "$here/app/Main.kt" $(cat "$out/app/sources")
  "$tools/d8" --min-api 29 --lib "$platform" --output "$out/app/dex" "$out/app/app.jar" "$kotlin/lib/kotlin-stdlib.jar" "$annotation"
  "$tools/aapt2" link -o "$out/app/base.apk" -I "$platform" --manifest "$here/app/AndroidManifest.xml"
  (cd "$out/app/dex" && zip -q ../base.apk classes*.dex)
  "$tools/zipalign" -f 4 "$out/app/base.apk" "$out/app/aligned.apk"
  [ -f "$out/key" ] || keytool -genkeypair -keystore "$out/key" -storepass testtest -alias a -keyalg RSA -dname CN=test -validity 1000 > /dev/null 2>&1
  "$tools/apksigner" sign --ks "$out/key" --ks-pass pass:testtest --out "$out/radios.apk" "$out/app/aligned.apk"
  echo "built $out/radios.apk from $kotlin_from"
}

up() {
  local x avd port package
  for x in "$@"; do
    avd=${x%%:*} port=${x##*:}
    nohup "$sdk/emulator/emulator" -avd "$avd" -port "$port" -read-only -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > "$out/emulator-$port.log" 2>&1 &
    echo "$port $!" >> "$out/pids"
    sleep 2
  done
  for x in "$@"; do
    port=${x##*:}
    for _ in $(seq 1 120); do
      # LangQuest itself, if this avd has it, keeps off the radios and the network.
      for package in $("$adb" -s "emulator-$port" shell pm list packages langquest 2> /dev/null | tr -d '\r' | sed 's/^package://'); do "$adb" -s "emulator-$port" shell pm disable-user --user 0 "$package" > /dev/null 2>&1 || true; done
      [ "$("$adb" -s "emulator-$port" shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ] && break
      sleep 1
    done
    echo "$x is up; LangQuest off: $("$adb" -s "emulator-$port" shell pm list packages -d langquest | tr -d '\r' | tr '\n' ' ')"
  done
}

put() {
  local port
  for port in "$@"; do
    "$adb" -s "emulator-$port" uninstall test.nearbyradio > /dev/null 2>&1 || true
    "$adb" -s "emulator-$port" install -g "$out/radios.apk" | tail -1
    # Joining a teammate's hotspot asks the person; here the answer is always yes. Only root may say so.
    "$adb" -s "emulator-$port" root > /dev/null
    "$adb" -s "emulator-$port" wait-for-device shell cmd wifi network-requests-set-user-approved test.nearbyradio yes
  done
}

down() {
  local port pid
  [ -f "$out/pids" ] || return 0
  while read -r port pid; do
    # Only the process `up` started, and only while it is still that emulator.
    if ps -p "$pid" -o command= | grep -q -- "-port $port"; then "$adb" -s "emulator-$port" emu kill || true; fi
  done < "$out/pids"
  rm -f "$out/pids"
}

"$@"
