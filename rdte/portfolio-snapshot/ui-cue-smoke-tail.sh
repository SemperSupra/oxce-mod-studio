# Ordinary stock UI control only. Music and game SFX are disabled in ui-only;
# volume-zero executes the same final three control events as a negative.
# Pinned SelectMusicTrackState: Cancel (58,156,140,16); center at 128,164.
if [ "$MODE" = ui-only ]; then
  for layer in article entries sections; do
    step "ui-cue-exit-$layer"
    xdotool key --clearmodifiers Escape
    sleep 0.6
  done
fi
snap ui-cue-geoscape
: > "$evidence/ui-cue-windows.tsv"
: > "$evidence/ui-popup-windows.tsv"
for trial in 1 2 3; do
  open_start="$(stat -c %s "$evidence/capture.pcm")"
  step "ui-cue-open-$trial"
  xdotool key --clearmodifiers End
  sleep 2
  open_end="$(stat -c %s "$evidence/capture.pcm")"
  printf '%s\t%s\t%s\n' "$trial" "$open_start" "$open_end" >> "$evidence/ui-popup-windows.tsv"
  snap "ui-cue-$trial-open"
  xdotool mousemove 256 328
  sleep 0.2
  start="$(stat -c %s "$evidence/capture.pcm")"
  step "ui-cue-cancel-$trial"
  xdotool click 1
  sleep 2
  end="$(stat -c %s "$evidence/capture.pcm")"
  printf '%s\t%s\t%s\n' "$trial" "$start" "$end" >> "$evidence/ui-cue-windows.tsv"
  snap "ui-cue-$trial-closed"
done
python3 - "$evidence" <<'PYUICUE'
import pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1])
def crop(n):
    return subprocess.check_output(['convert',str(p/n),'-crop','400x290+45+45','+repage','-depth','8','rgb:-'])
def diff(a,b):
    assert len(a)==len(b) and a
    return sum(abs(x-y)>4 for x,y in zip(a,b))/len(a)
geo=crop('ui-cue-geoscape.png')
for i in range(1,4):
    opened=crop(f'ui-cue-{i}-open.png')
    closed=crop(f'ui-cue-{i}-closed.png')
    assert diff(geo,opened)>.05 and diff(geo,closed)<.03,('did not open/close actual selector',i)
print('Three actual stock selector cancel actions verified by pixels')
PYUICUE
