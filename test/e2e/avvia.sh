#!/bin/bash
# Prima il registratore da solo, poi l'app intera. Si eseguono entrambe comunque.
bad=0
adb install -r "$(find . -path '*guardia*androidTest*' -name '*.apk' | head -1)" || bad=1
adb shell am instrument -w -r expo.modules.guardia.test/androidx.test.runner.AndroidJUnitRunner | tee /tmp/t.txt | grep -vE '^INSTRUMENTATION_STATUS: (class|id|numtests|current)' | head -80
grep -q '^OK (' /tmp/t.txt || bad=1
adb logcat -d -s Ninnolo:* | tail -30
adb logcat -c
adb install -r android/app/build/outputs/apk/release/app-release.apk || bad=1
solo=()
[ "${ASCOLTO:-0}" != 0 ] && solo=(-t "telefono del ${TELEFONO:-genitore}")
npx vitest run --config vitest.e2e.config.mts "${solo[@]}" || bad=1
exit $bad
