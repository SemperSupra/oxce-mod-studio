#!/usr/bin/env bash
# Real stock-engine strategic probe. Never fabricate or edit a save.
set -euo pipefail
engine="$1"; profile="$2"; evidence="$3"
export SDL_VIDEO_WINDOW_POS=center
"$engine" -data "$profile/data" -user "$profile/user" -config "$profile/config" >"$evidence/strategic-stdout-stderr.log" 2>&1 &
pid=$!
cleanup() {
  rc=$?
  import -window root "$evidence/strategic-final.png" 2>/dev/null || true
  find "$profile/user" -type f -iname '*openxcom*.log' -exec cp '{}' "$evidence/strategic-engine.log" \; || true
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  printf 'driver_exit=%s\ncontrolled_cleanup=true\n' "$rc" >> "$evidence/strategic-result.txt"
  exit "$rc"
}
trap cleanup EXIT
step() { printf '%s\n' "$1" | tee -a "$evidence/strategic-actions.txt"; }
alive() { kill -0 "$pid"; }
snap() { alive; import -window root "$evidence/$1.png"; }
click() { alive; xdotool mousemove "$1" "$2" click 1; sleep 2; }
step wait-for-native-startup
for n in $(seq 1 40); do
  alive
  if grep -rsq 'OpenXcom started successfully!' "$profile/user"; then break; fi
  sleep 0.5
done
grep -rsq 'OpenXcom started successfully!' "$profile/user"
sleep 2
test "$(xdotool getdisplaygeometry)" = "640 400"
win="$(xdotool search --onlyvisible --name 'OpenXcom' | tail -n 1)"
test -n "$win"
xdotool getwindowgeometry --shell "$win" > "$evidence/strategic-window.txt"
grep -qx 'WIDTH=640' "$evidence/strategic-window.txt"
grep -qx 'HEIGHT=400' "$evidence/strategic-window.txt"
snap strategic-01-menu
step new-game
click 220 200
snap strategic-02-difficulty
step select-beginner-and-accept
click 320 82
click 238 344
snap strategic-03-geoscape-site
step ocean-placement-negative-control
read -r ocean_x ocean_y < <(python3 - "$evidence/layout/metrics.json" <<'PY'
import json, math, sys
lon,lat=json.load(open(sys.argv[1]))["oceanProbe"]
r=180
print(round(256+r*math.cos(math.radians(lat))*math.sin(math.radians(lon))),round(200+r*math.sin(math.radians(lat))))
PY
)
printf '%s %s\n' "$ocean_x" "$ocean_y" > "$evidence/ocean-click.txt"
click "$ocean_x" "$ocean_y"
snap strategic-ocean-result
xdotool key Escape
sleep 1
snap strategic-ocean-dismissed
step select-land-outside-old-triangle
click 320 205
snap strategic-04-base-name
step enter-base-name
xdotool type --clearmodifiers --delay 70 'RDTE Outpost'
xdotool key Return
sleep 2
snap strategic-05-established-base
step quicksave
xdotool key F5
for n in $(seq 1 20); do
  alive
  if find "$profile/user" -type f -name '_quick_.asav' | grep -q .; then break; fi
  sleep 0.5
done
sleep 1
mapfile -t saves < <(find "$profile/user" -type f -name '_quick_.asav')
test "${#saves[@]}" = 1
cp "${saves[0]}" "$evidence/strategic-new-game.asav"
step verify-native-save
/usr/bin/python3 - "$evidence/strategic-new-game.asav" "$evidence/strategic-state.json" <<'PY'
import json, sys, yaml
with open(sys.argv[1]) as f:
    docs=list(yaml.safe_load_all(f))
games=[d for d in docs if isinstance(d,dict) and isinstance(d.get("bases"),list)]
assert len(games)==1, "expected actual game save"
g=games[0]
bases=g["bases"]
assert len(bases)==1, "expected one starting base"
b=bases[0]
assert b["name"]=="RDTE Outpost", "wrong or missing base name"
assert len(b["facilities"])==5, "wrong facility count"
assert len(b["soldiers"])==4, "wrong roster count"
assert b["scientists"]==4, "wrong scientist count"
assert len(b["crafts"])==1, "wrong craft count"
assert abs(b["lat"])<0.08 and 0.25<b["lon"]<0.5, "base not at intended land site outside former triangle"
state={"lon":b["lon"],"lat":b["lat"],"base":b["name"],"facilities":len(b["facilities"]),"scientists":b["scientists"],"soldiers":len(b["soldiers"]),"crafts":len(b["crafts"]),"funds":g.get("funds")}
with open(sys.argv[2],"w") as f: json.dump(state,f,indent=2)
print(json.dumps(state))
PY
echo 'strategic_new_game=PASS' >> "$evidence/strategic-result.txt"
step rotate-geoscape
xdotool keydown Right
sleep 1.4
xdotool keyup Right
sleep 1
snap strategic-06-rotated
xdotool keydown Right
sleep 1.4
xdotool keyup Right
sleep 1
snap strategic-07-rotated
