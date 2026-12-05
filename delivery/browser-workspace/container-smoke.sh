#!/usr/bin/env bash
set -euo pipefail
evidence=${1:?evidence directory}
mkdir -p "$evidence"
docker exec --user abc oxce-workshop oxce-workspace init
docker exec --user abc oxce-workshop sha256sum -c /opt/oxce/seed/package.sha256
docker exec --user abc oxce-workshop oxce-workspace import /opt/oxce/seed/signal-frontier-source.zip
docker exec --user abc oxce-workshop oxce-workspace check > "$evidence/environment.json"
python3 - "$evidence/environment.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
assert all(d[k] for k in ['engine_available','game_imported','display_connection','audio_connection']),d
PY
docker exec --user abc oxce-workshop oxce-workspace play > "$evidence/native-launch.log" 2>&1 &
native_pid=$!
for _ in $(seq 1 40); do
  if docker exec --user abc oxce-workshop sh -c 'test -f "$OXCE_WORKSPACE_ROOT/project/user/openxcom.log" && grep -q "Loading ended." "$OXCE_WORKSPACE_ROOT/project/user/openxcom.log"'; then break; fi
  sleep 1
done
docker exec --user abc oxce-workshop sh -c 'grep -q "Loading ended." "$OXCE_WORKSPACE_ROOT/project/user/openxcom.log" && ! grep -q "\[FATAL\]" "$OXCE_WORKSPACE_ROOT/project/user/openxcom.log"'
docker exec --user abc oxce-workshop sh -c 'size=$(xdpyinfo | awk "/dimensions:/{print \$2}"); ffmpeg -y -f x11grab -video_size "$size" -i "$DISPLAY" -frames:v 1 /tmp/native-desktop.png' > "$evidence/capture.log" 2>&1
docker cp oxce-workshop:/tmp/native-desktop.png "$evidence/native-desktop.png"
# Audio must be decoded at the browser, not merely present at the host sink.
node delivery/browser-workspace/browser-smoke.mjs > "$evidence/browser-driver.log" 2>&1 &
browser_pid=$!
for _ in $(seq 1 30);do test -f "$evidence/browser-ready" && break;sleep 1;done
docker exec --user abc oxce-workshop sh -c 'ffmpeg -y -f lavfi -i "sine=frequency=440:sample_rate=48000:duration=5" /tmp/calibration.wav >/tmp/tone.log 2>&1 && paplay /tmp/calibration.wav'
set +e
wait "$browser_pid"
browser_rc=$?
set -e
docker exec --user abc oxce-workshop sh -c 'xdotool search --name OpenXcom windowactivate --sync key Alt+F4' || true
for _ in $(seq 1 15);do if ! kill -0 "$native_pid" 2>/dev/null;then break;fi;sleep 1;done
docker cp oxce-workshop:/workspaces/workshop/.oxce-workspace/project/user/openxcom.log "$evidence/engine.log"
docker exec --user abc oxce-workshop oxce-workspace export > "$evidence/backup-path.txt"
printf 'native_startup=PASS\nbrowser_transport_exit=%s\ncodespaces_private_url=NOT_RUN\ngameplay=NOT_RUN\n' "$browser_rc" > "$evidence/result.txt"
exit "$browser_rc"
