#!/usr/bin/env bash
# Real stock-engine settings navigation; no settings applied and no campaign edits.
# Coordinates: pinned upstream MainMenuState, OptionsBaseState, OptionsDefaultsState;
# native 320x200, display 640x400. Use actual screenshots/logs, not mock menus.
set -euo pipefail
engine="$1"; profile="$2"; evidence="$3"
export SDL_VIDEO_WINDOW_POS=center
"$engine" -data "$profile/data" -user "$profile/user" -config "$profile/config" >"$evidence/options-stdout-stderr.log" 2>&1 &
pid=$!
cleanup() {
  rc=$?
  import -window root "$evidence/options-final.png" 2>/dev/null || true
  find "$profile/user" -type f -iname '*openxcom*.log' -exec cp '{}' "$evidence/options-engine.log" \; || true
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  printf 'driver_exit=%s\ncontrolled_cleanup=true\n' "$rc" >> "$evidence/options-result.txt"
  exit "$rc"
}
trap cleanup EXIT
alive() { kill -0 "$pid"; }
snap() { alive; xdotool mousemove 3 3; sleep 0.4; import -window root "$evidence/$1.png"; }
click() { alive; xdotool mousemove "$1" "$2" click 1; sleep 2; }
for n in $(seq 1 60); do
  alive
  if grep -rsq 'OpenXcom started successfully!' "$profile/user"; then break; fi
  sleep 0.5
done
grep -rsq 'OpenXcom started successfully!' "$profile/user"
sleep 2
test "$(xdotool getdisplaygeometry)" = "640 400"
win="$(xdotool search --onlyvisible --name 'OpenXcom' | tail -n 1)"
test -n "$win"
xdotool getwindowgeometry --shell "$win" > "$evidence/options-window.txt"
grep -qx 'WIDTH=640' "$evidence/options-window.txt"
grep -qx 'HEIGHT=400' "$evidence/options-window.txt"
snap options-00-main
click 420 256; snap options-01-video
click 96 72; snap options-02-audio
click 96 112; snap options-03-controls
click 96 152; snap options-04-geoscape
click 96 192; snap options-05-battlescape
click 96 232; snap options-06-advanced
click 96 272; snap options-07-folders
click 524 368; snap options-08-restore-confirm
click 460 262; snap options-09-restore-declined
click 320 368; snap options-10-main-return
python3 - "$evidence" <<'PY'
import json,pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1])
def rgb(name,crop=None):
    cmd=['convert',str(p/(name+'.png'))]
    if crop: cmd+=['-crop',crop,'+repage']
    return subprocess.check_output(cmd+['-depth','8','rgb:-'])
def diff(a,b):
    assert len(a)==len(b) and len(a)%3==0
    return sum(max(abs(a[i+j]-b[i+j]) for j in range(3))>24 for i in range(0,len(a),3))/(len(a)/3)
names=['options-01-video','options-02-audio','options-03-controls','options-04-geoscape','options-05-battlescape','options-06-advanced','options-07-folders']
frames=[rgb(n,'450x280+180+8') for n in names]
pairs={names[i]+'->'+names[i+1]:diff(frames[i],frames[i+1]) for i in range(len(names)-1)}
assert all(v>0.01 for v in pairs.values()),('settings tab did not render distinct content',pairs)
assert diff(rgb('options-07-folders'),rgb('options-08-restore-confirm'))>0.01,'restore confirmation did not open'
assert diff(rgb('options-07-folders'),rgb('options-09-restore-declined'))<0.03,'declining defaults did not return to same settings tab'
return_diff=diff(rgb('options-00-main'),rgb('options-10-main-return'))
assert return_diff<0.03,('cancel did not return to main menu',return_diff)
(p/'options-observations.json').write_text(json.dumps({'scope':'REAL_NATIVE_STOCK_SETTINGS_NAVIGATION','tabPixelDifferences':pairs,'mainReturnDifference':return_diff,'settingsApplied':False,'visualCritique':'PENDING_RAW_IMAGE_REVIEW','tacticalGameplay':'NOT_RUN'},indent=2)+'\n')
PY
echo 'settings_navigation=PASS' >> "$evidence/options-result.txt"
