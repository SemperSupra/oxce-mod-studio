#!/usr/bin/env bash
# Exact stock binary, original-only public package, disposable user/config and virtual sink.
set -euo pipefail
case "$CONDITION" in
  zero) music=0; sound=0; ui=0;;
  music) music=64; sound=0; ui=0;;
  effects) music=0; sound=64; ui=64;;
  *) exit 2;;
esac
repo="$PWD"
engine="$RUNNER_TEMP/audio-engine"; profile="$RUNNER_TEMP/audio-profile"; evidence="$RUNNER_TEMP/audio-evidence"
mkdir -p "$engine" "$profile" "$evidence"
(cd "$RUNNER_TEMP/audio-engine-download"; sha256sum -c engine-bundle.sha256)
tar -xzf "$RUNNER_TEMP/audio-engine-download/engine-bundle.tar.gz" -C "$engine"
(cd "$engine"; sha256sum -c binary-source.sha256)
game="$RUNNER_TEMP/audio-game-download/signal-frontier-source.zip"
echo "27bca952e7f493d8672c98dcb6a2eccbbd3ed4c3dbf80d38786e78ebbfec75d9  $game" | sha256sum -c -
python3 - "$game" "$profile" <<'PY'
import pathlib,stat,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    assert len(z.infolist())==95 and len(set(z.namelist()))==95 and z.testzip() is None
    for m in z.infolist():
        p=pathlib.PurePosixPath(m.filename)
        assert not p.is_absolute() and '..' not in p.parts and not stat.S_ISLNK(m.external_attr>>16)
        assert m.filename.startswith(('data/SF_ORIGINAL/','user/mods/signal-frontier/'))
    z.extractall(sys.argv[2])
PY
test ! -e "$profile/data/UFO"; test ! -e "$profile/data/TFTD"
cp -a "$engine/data/common" "$engine/data/standard" "$profile/data/"
mkdir -p "$profile/config" "$profile/home" "$profile/tmp" "$RUNNER_TEMP/audio-pulse"
chmod 700 "$RUNNER_TEMP/audio-pulse"
printf '%s\n' 'mods:' '  - id: signal-frontier' '    active: true' 'options:' '  playIntro: false' '  lazyLoadResources: true' '  displayWidth: 640' '  displayHeight: 400' '  fullscreen: false' '  geoscapeScale: 0' '  customInitialBase: false' "  musicVolume: $music" "  soundVolume: $sound" "  uiVolume: $ui" '  audioSampleRate: 22050' '  audioBitDepth: 16' '  audioChunkSize: 1024' > "$profile/config/options.cfg"
cp "$profile/config/options.cfg" "$evidence/initial-options.cfg"
cp "$engine/binary-source.sha256" "$engine/build-provenance.txt" "$evidence/"
sha256sum "$game" | cut -d' ' -f1 > "$evidence/game.sha256"
git rev-parse HEAD > "$evidence/public-commit.txt"
printf '%s\n' "$CONDITION" > "$evidence/condition.txt"
ldd "$engine/openxcom" > "$evidence/runtime-ldd.txt"
! grep -q 'not found' "$evidence/runtime-ldd.txt"
# Start an independent local server with only one sink. No network listener.
export PULSE_RUNTIME_PATH="$RUNNER_TEMP/audio-pulse"
export PULSE_SERVER="unix:$PULSE_RUNTIME_PATH/native"
export PULSE_SINK=oxceqa
pulseaudio --daemonize=yes --exit-idle-time=-1 --log-target="file:$evidence/pulse-server.log" -n \
  --load="module-native-protocol-unix socket=$PULSE_RUNTIME_PATH/native" \
  --load="module-null-sink sink_name=oxceqa rate=44100 channels=2"
cap=''; sampler=''
stop_capture() {
  if [ -n "$cap" ]; then kill -TERM "$cap" 2>/dev/null || true; wait "$cap" 2>/dev/null || true; cap=''; fi
}
cleanup() {
  stop_capture
  if [ -n "$sampler" ]; then kill "$sampler" 2>/dev/null || true; wait "$sampler" 2>/dev/null || true; fi
  pactl exit 2>/dev/null || true
}
trap cleanup EXIT
pactl info > "$evidence/pulse-info.txt"
pactl list short sinks > "$evidence/pulse-sinks.txt"
pactl list short sources > "$evidence/pulse-sources.txt"
pactl set-default-sink oxceqa
pactl set-sink-volume oxceqa 100%
pactl set-sink-mute oxceqa 0
pactl suspend-sink oxceqa false
start_capture() {
  parec --device=oxceqa.monitor --raw --format=s16le --rate=44100 --channels=2 --latency-msec=100 > "$evidence/$1.raw" 2>> "$evidence/parec.log" &
  cap=$!
  sleep 0.6
  kill -0 "$cap"
}
python3 "$repo/rdte/native-audio/measure.py" tone "$evidence/known-tone.wav"
python3 "$repo/rdte/native-audio/measure.py" silence "$evidence/known-silence.wav"
start_capture silence
paplay --device=oxceqa "$evidence/known-silence.wav"
sleep 0.5
stop_capture
start_capture tone
paplay --device=oxceqa "$evidence/known-tone.wav"
sleep 0.5
stop_capture
python3 "$repo/rdte/native-audio/measure.py" calibrate "$evidence"
# Source corpus analysis is independent of the runtime capture.
python3 "$repo/rdte/native-audio/measure.py" corpus "$profile/data/SF_ORIGINAL" "$evidence"
# Preserve the calibrated server when isolating game filesystem roots.
export HOME="$profile/home" XDG_CONFIG_HOME="$profile/config" TMPDIR="$profile/tmp" SDL_AUDIODRIVER=pulse
unset OXCE_VALIDATE_RULESETS OXCE_COMPILE_TRACE
start_capture stock
date -u +%s%N > "$evidence/capture-start-ns.txt"
(while :; do date -u +%s%N; pactl list short sink-inputs; sleep 0.5; done) > "$evidence/sink-inputs.txt" 2>&1 &
sampler=$!
set +e
timeout --kill-after=5s 90s xvfb-run -a -s '-screen 0 640x400x24' bash "$repo/rdte/portfolio-snapshot/strategic-smoke.sh" "$engine/openxcom" "$profile" "$evidence" 2>&1 |
  while IFS= read -r line; do printf '%s %s\n' "$(date -u +%s%N)" "$line"; done | tee "$evidence/timed-driver.log"
rc=${PIPESTATUS[0]}
set -e
sleep 0.5
stop_capture
kill "$sampler" 2>/dev/null || true; wait "$sampler" 2>/dev/null || true; sampler=''
printf '%s\n' "$rc" > "$evidence/driver-exit.txt"
python3 "$repo/rdte/native-audio/measure.py" runtime "$evidence" "$CONDITION"
test "$rc" = 0
grep -qx 'strategic_new_game=PASS' "$evidence/strategic-result.txt"
grep -qx 'frontier_archive_navigation=PASS' "$evidence/strategic-result.txt"
grep -q 'SDL_mixer initialized successfully' "$evidence/strategic-engine.log"
! grep -qi 'Sound device failed\|audio disabled' "$evidence/strategic-engine.log"
