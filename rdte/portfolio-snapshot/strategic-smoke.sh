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
assert abs(b["lat"])<0.08 and 0.25<b["lon"]<0.5, "base not at intended new land site"
state={"lon":b["lon"],"lat":b["lat"],"base":b["name"],"facilities":len(b["facilities"]),"scientists":b["scientists"],"soldiers":len(b["soldiers"]),"crafts":len(b["crafts"]),"funds":g.get("funds")}
with open(sys.argv[2],"w") as f: json.dump(state,f,indent=2)
print(json.dumps(state))
PY
echo 'strategic_new_game=PASS' >> "$evidence/strategic-result.txt"

step open-frontier-archive
click 578 73
snap archive-01-sections
step open-field-guide
click 320 112
snap archive-02-entries
step open-cairn-article
click 320 108
snap archive-03-cairn
step next-article
click 180 24
snap archive-04-service
step next-article
click 180 24
snap archive-05-instrument
step next-article-wrap
click 180 24
snap archive-06-wrap
# Verify actual pixels against the unique existing source illustrations in
# the unoccluded right panel. Distinguishes a real article from an arbitrary
# successful click. Use ImageMagick, already installed on the runner.
python3 - "$profile" "$evidence" <<'PY'
import pathlib,subprocess,sys
profile,evidence=map(pathlib.Path,sys.argv[1:])
geo=profile/"data/SF_ORIGINAL/GEOGRAPH"
pal=(profile/"data/SF_ORIGINAL/GEODATA/PALETTES.DAT").read_bytes()
colors=[tuple(min(255,v*4) for v in pal[3*774+i*3:3*774+i*3+3]) for i in range(256)]
def score(name,art):
    raw=subprocess.check_output(["convert",str(evidence/name),"-depth","8","rgb:-"])
    assert len(raw)==640*400*3, "unexpected native screen size"
    b=(geo/art).read_bytes()
    matches=total=0
    for y in range(30,190,2):
        for x in range(167,313,2):
            c=colors[b[y*320+x]]
            p=(2*y*640+2*x)*3
            q=raw[p:p+3]
            matches+=int(max(abs(a-b) for a,b in zip(c,q))<=5)
            total+=1
    return matches/total
for name,art in [("archive-03-cairn.png","SFARC01.SCR"),("archive-04-service.png","SFARC02.SCR"),("archive-05-instrument.png","SFARC03.SCR"),("archive-06-wrap.png","SFARC01.SCR")]:
    v=score(name,art)
    print(name,art,"pixel_match",v)
    assert v>0.85, "expected actual article artwork was not rendered"
    other=[score(name,f"SFARC0{i}.SCR") for i in range(1,5) if f"SFARC0{i}.SCR"!=art]
    assert v>max(other)+0.04, "artwork identity ambiguous"
PY
echo 'frontier_archive_navigation=PASS' >> "$evidence/strategic-result.txt"
