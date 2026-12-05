# Append after strategic-smoke.sh in the actual captured-audio session.
# Normal player input only: open/cancel, select current track, then hold the
# menu open while two complete 32-second source loops can be observed.
for layer in article entries sections; do
  step "music-exit-$layer"
  xdotool key --clearmodifiers Escape
  sleep 0.6
done
snap music-00-geoscape
step music-open-keyboard
xdotool key --clearmodifiers End
sleep 1
snap music-01-selector
step music-cancel-keyboard
xdotool key --clearmodifiers Escape
sleep 1
snap music-02-cancelled
step music-open-select
xdotool key --clearmodifiers End
sleep 1
snap music-03-before-select
date -u +%FT%T.%6NZ > "$evidence/music-restart-utc.txt"
click 240 114
snap music-04-selected
step music-hold-selector-for-two-loops
xdotool key --clearmodifiers End
sleep 1
snap music-05-loop-start
date -u +%FT%T.%6NZ > "$evidence/music-loop-start-utc.txt"
for second in $(seq 1 66); do
  alive
  sleep 1
done
date -u +%FT%T.%6NZ > "$evidence/music-loop-end-utc.txt"
snap music-06-loop-end
xdotool key --clearmodifiers Escape
sleep 1
snap music-07-geoscape
python3 - "$evidence" <<'PYMUSIC'
import datetime,json,pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1])
def crop(name,geometry):
    return subprocess.check_output(['convert',str(p/name),'-crop',geometry,'+repage','-depth','8','rgb:-'])
def diff(a,b):
    assert len(a)==len(b) and a
    return sum(abs(x-y)>4 for x,y in zip(a,b))/len(a)
geo=crop('music-00-geoscape.png','108x130+532+0')
for name in ['music-02-cancelled.png','music-04-selected.png','music-07-geoscape.png']:
    assert diff(geo,crop(name,'108x130+532+0'))<.03,('did not return to geoscape',name)
menu=crop('music-01-selector.png','400x290+45+45')
closed=crop('music-00-geoscape.png','400x290+45+45')
assert diff(menu,closed)>.05,'selector did not render'
for name in ['music-02-cancelled.png','music-04-selected.png','music-07-geoscape.png']:
    actual=crop(name,'400x290+45+45')
    assert diff(actual,closed)<.03 and diff(actual,menu)>.05,('selector did not close',name)
for name in ['music-03-before-select.png','music-05-loop-start.png']:
    assert diff(menu,crop(name,'400x290+45+45'))<.03,('selector did not reopen',name)
assert diff(crop('music-05-loop-start.png','400x290+45+45'),crop('music-06-loop-end.png','400x290+45+45'))<.001,'held menu changed'
t=lambda n:datetime.datetime.fromisoformat((p/n).read_text().strip().replace('Z','+00:00'))
seconds=(t('music-loop-end-utc.txt')-t('music-loop-start-utc.txt')).total_seconds()
assert seconds>=65
(p/'music-menu-result.json').write_text(json.dumps({'keyboard_open_cancel':'PASS','native_track_selection_return':'PASS','held_menu_seconds':seconds,'audio_loop_provenance':'REQUIRES_INDEPENDENT_PCM_ANALYSIS','human_listening':'NOT_RUN'},indent=2))
PYMUSIC
echo 'music_selector_native_navigation=PASS' >> "$evidence/strategic-result.txt"
