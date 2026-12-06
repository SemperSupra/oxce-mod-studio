# R6: actual second-base, construction, and supply-transfer lifecycle.
# Append to strategic-smoke.sh. Do not edit save files or rule semantics.
# Exact stock 8.6.5 source: ConfirmNewBaseState, BaseNameState, PlaceLiftState,
# BuildFacilitiesState, PlaceFacilityState, ProductionCompleteState,
# TransferBaseState, TransferItemsState, TransferConfirmState.
for layer in article entries sections; do
  xdotool key Escape
  sleep .5
done
snap expansion-00-geoscape
exp_save() {
  local name="$1" n
  test ! -e "$evidence/$name.asav"
  rm -f "${saves[0]}"
  xdotool key F5
  for n in $(seq 1 30); do
    alive
    if test -s "${saves[0]}"; then break; fi
    sleep .25
  done
  test -s "${saves[0]}"
  sleep .5
  cp "${saves[0]}" "$evidence/$name.asav"
}
exp_modal() {
  local name="$1" n
  for n in $(seq 1 100); do
    alive
    sleep .4
    snap "$name-candidate"
    if python3 - "$evidence" "$name-candidate.png" <<'PY'
import pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1])
def side(n):return subprocess.check_output(['convert',str(p/n),'-crop','108x130+532+0','+repage','-depth','8','rgb:-'])
a,b=side('expansion-00-geoscape.png'),side(sys.argv[2])
assert len(a)==len(b)==108*130*3
sys.exit(0 if sum(abs(x-y)<=4 for x,y in zip(a,b))/len(a)<.8 else 1)
PY
    then
      snap "$name"
      return 0
    fi
  done
  return 1
}
# Bind input geometry and accounting to the exact staged rules.
python3 - "$profile" <<'PY'
import pathlib,sys,yaml
p=pathlib.Path(sys.argv[1]);r=p/'user/mods/signal-frontier/Ruleset'
core=yaml.safe_load((r/'10-core.rul').read_text())
assert len(core['regions'])==1 and core['regions'][0]['cost']==50000
f=core['facilities']
assert [x['type'] for x in f]==['STR_SF_ACCESS_LIFT','STR_SF_QUARTERS','STR_SF_LAB','STR_SF_STORES','STR_SF_HANGAR']
assert f[0]['lift'] and f[3]['buildTime']==8 and f[3]['buildCost']==100000 and f[3]['storage']==40
assert all(x.get('sizeX')==x.get('sizeY')==1 for x in f)
assert not core.get('transferCosts')
PY
exp_save expansion-before
step second-base
xdotool key b
sleep .5
click 512 128
snap expansion-01-site
# Second land site visually inspected in baseline native globe: (230,150).
click 230 150
snap expansion-02-confirm
click 190 220
snap expansion-03-name
xdotool type --clearmodifiers --delay 70 'Relay Outpost'
xdotool key Return
sleep .8
snap expansion-04-lift
click 32 48
snap expansion-05-base
xdotool key Escape
sleep .5
exp_save expansion-established
python3 - "$evidence" <<'PY'
import json,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def read(n):return next(d for d in yaml.safe_load_all((p/(n+'.asav')).read_text()) if 'bases' in d)
a,b=read('expansion-before'),read('expansion-established')
assert len(a['bases'])==1 and len(b['bases'])==2
assert b['bases'][0]==a['bases'][0]
s=b['bases'][1];assert s['name']=='Relay Outpost'
assert (s['lon'],s['lat'])!=(a['bases'][0]['lon'],a['bases'][0]['lat'])
assert [(f['type'],f['x'],f['y'],f.get('buildTime',0)) for f in s['facilities']]==[('STR_SF_ACCESS_LIFT',0,0,0)]
assert a['funds'][-1]-b['funds'][-1]==50000
assert not s.get('items') and not s.get('soldiers') and not s.get('crafts')
print('Actual second base and regional debit PASS')
PY
step build-storage
xdotool key b
sleep .5
click 432 98
snap expansion-06-selected-second
click 512 232
snap expansion-07-facilities
click 480 168
snap expansion-08-storage-placement
click 96 48
snap expansion-09-construction
xdotool key Escape
sleep .5
xdotool key Escape
sleep .5
exp_save expansion-building
python3 - "$evidence" <<'PY'
import pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def read(n):return next(d for d in yaml.safe_load_all((p/(n+'.asav')).read_text()) if 'bases' in d)
a,b=read('expansion-established'),read('expansion-building')
assert len(b['bases'])==2 and b['bases'][0]==a['bases'][0]
s=b['bases'][1]; assert len(s['facilities'])==2
f=s['facilities'][1];assert (f['type'],f['x'],f['y'],f['buildTime'])==('STR_SF_STORES',1,0,8),f
assert a['funds'][-1]-b['funds'][-1]==100000
print('Actual facility placement, construction duration and debit PASS')
PY
step await-storage-completion
xdotool key 6
exp_modal expansion-10-construction-complete
# ProductionCompleteState Go to base resets time acceleration.
click 440 326
snap expansion-11-completed-base
xdotool key Escape
sleep .5
exp_save expansion-complete
python3 - "$evidence" <<'PY'
import datetime,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def read(n):
    docs=list(yaml.safe_load_all((p/(n+'.asav')).read_text()))
    return next(d for d in docs if 'bases' in d),next(d['time'] for d in docs if 'time' in d)
def day(t):return datetime.date(t['year'],t['month'],t['day'])
a,ta=read('expansion-building');b,tb=read('expansion-complete')
assert len(b['bases'])==2 and b['bases'][0]==a['bases'][0]
assert (day(tb)-day(ta)).days==8,(ta,tb)
assert b['bases'][1]['facilities'][1].get('buildTime',0)==0
assert a['funds']==b['funds'] and not b['bases'][1].get('items')
print('Natural eight-day construction lifecycle PASS')
PY
step transfer-two-shells
xdotool key b
sleep .5
click 400 98
xdotool key t
sleep .6
snap expansion-12-destination
click 120 168
snap expansion-13-transfer-list
# Fresh first base: all four crew assigned to craft; visible rows are
# craft, scientist, recovered survey shell. Stock vertical increase arrow.
click 412 128
click 412 128
snap expansion-14-selected
xdotool key Return
sleep .6
snap expansion-15-confirm
xdotool key Return
sleep .6
snap expansion-16-dispatched
xdotool key Escape
sleep .5
exp_save expansion-dispatched
python3 - "$evidence" <<'PY'
import json,math,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def read(n):return next(d for d in yaml.safe_load_all((p/(n+'.asav')).read_text()) if 'bases' in d)
a,b=read('expansion-complete'),read('expansion-dispatched')
x,y=a['bases'];s,t=b['bases']
def xyz(q):
    u,v=q['lon'],q['lat'];return (51.2*math.cos(v)*math.cos(u),51.2*math.cos(v)*math.sin(u),-51.2*math.sin(v))
d=math.dist(xyz(x),xyz(y));cost=max(1,2*int(d));hours=math.floor(6+d/10)
assert a['funds'][-1]-b['funds'][-1]==cost
assert x['items']['STR_SF_SURVEY_SHELL']==4 and s['items']['STR_SF_SURVEY_SHELL']==2
assert not t.get('items') and len(t['transfers'])==1
q=t['transfers'][0];assert q=={'hours':hours,'itemId':'STR_SF_SURVEY_SHELL','itemQty':2},q
assert x['soldiers']==s['soldiers'] and x['crafts']==s['crafts']
assert x['facilities']==s['facilities'] and y['facilities']==t['facilities']
(p/'expansion-transfer.json').write_text(json.dumps({'distance':d,'cost':cost,'hours':hours,'pending':q},indent=2))
print('Actual inter-base shipping debit, pending transfer and source stock PASS')
PY
step await-transfer
xdotool key 6
exp_modal expansion-17-arrival
xdotool key Return
sleep .6
snap expansion-18-arrived-base
xdotool key Escape
sleep .5
exp_save expansion-delivered
python3 - "$evidence" <<'PY'
import datetime,json,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def read(n):
    docs=list(yaml.safe_load_all((p/(n+'.asav')).read_text()))
    g=next(d for d in docs if 'bases' in d)
    t=next(d['time'] for d in docs if 'time' in d)
    return g,datetime.datetime(**{k:t[k] for k in ('year','month','day','hour','minute','second')})
a,ta=read('expansion-dispatched');b,tb=read('expansion-delivered')
x,y=a['bases'];s,t=b['bases'];q=y['transfers'][0]
assert not t.get('transfers') and t['items']=={'STR_SF_SURVEY_SHELL':2}
assert s['items']['STR_SF_SURVEY_SHELL']==2 and a['funds']==b['funds']
assert x['soldiers']==s['soldiers'] and x['crafts']==s['crafts']
assert x['facilities']==s['facilities'] and y['facilities']==t['facilities']
epoch=datetime.datetime(1970,1,1)
ticks=int((tb-epoch).total_seconds()//3600)-int((ta-epoch).total_seconds()//3600)
assert ticks==q['hours'],(ticks,q,ta,tb)
receipt={'second_base':'PASS','construction_8_days':'PASS','inter_base_transfer':'PASS','shell_conservation':'PASS','transfer_hour_boundaries':ticks,'funds_conservation':'PASS','native_saves_unedited':True,'visual_review':'REQUIRED','tactical_gameplay':'NOT_RUN'}
(p/'expansion-result.json').write_text(json.dumps(receipt,indent=2));print(json.dumps(receipt))
PY
echo 'strategic_expansion_and_transfer=PASS' >> "$evidence/strategic-result.txt"

# R7 native transfer contrast: require the actual role-dependent glyph core
# and background in the same captured rows used for the retained R6 baseline.
python3 - "$evidence" <<'PY'
import collections,json,pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1])
def lum(rgb):
    c=[v/255 for v in rgb]
    c=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in c]
    return sum(a*b for a,b in zip(c,(.2126,.7152,.0722)))
rows=[]
for name,bg,fg in [
    ('expansion-13-transfer-list',(8,12,16),(248,240,212)),
    ('expansion-14-selected',(56,72,88),(48,220,248)),
]:
    raw=subprocess.check_output(['convert',str(p/(name+'.png')),'-crop','328x16+22+120','+repage','-depth','8','rgb:-'])
    assert len(raw)==328*16*3
    counts=collections.Counter(zip(raw[::3],raw[1::3],raw[2::3]))
    assert counts.most_common(1)[0][0]==bg,(name,'wrong background',counts.most_common(5))
    assert counts[fg]>=100,(name,'missing actual glyph core',counts.most_common(5))
    contrast=(lum(fg)+.05)/(lum(bg)+.05)
    assert contrast>=4.5,(name,contrast)
    rows.append(dict(capture=name,background=bg,foreground=fg,glyph_core_pixels=counts[fg],contrast_ratio=contrast))
receipt={'scope':'NATIVE_STOCK_640x400_TRANSFER_CORE','rows':rows,'pixel_gate':'PASS',
         'all_role_hover_combinations':'NOT_RUN','perceptual_acceptance':'NOT_RUN','physical_touch':'NOT_RUN'}
(p/'transfer-contrast-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt))
PY

# R8: independently qualify the narrow pointer-state rail. The existing
# native glyph oracle and all six unedited gameplay saves remain mandatory.
python3 - "$evidence" <<'PY'
import collections,json,pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1])
def crop(name,geometry):
    data=subprocess.check_output(['convert',str(p/(name+'.png')),'-crop',geometry,'+repage','-depth','8','rgb:-'])
    return collections.Counter(zip(data[::3],data[1::3],data[2::3]))
def lum(rgb):
    c=[v/255 for v in rgb]
    c=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in c]
    return sum(a*b for a,b in zip(c,(.2126,.7152,.0722)))
def ratio(a,b):
    f,g=sorted((lum(a),lum(b)))
    return (g+.05)/(f+.05)
normal=(16,16,16);active=(180,176,156);field=(56,72,88)
a=crop('expansion-13-transfer-list','4x16+16+120')
b=crop('expansion-14-selected','4x16+16+120')
neighbor=crop('expansion-14-selected','4x16+16+104')
assert a=={normal:64},('normal rail',a)
assert b=={active:64},('active rail',b)
assert neighbor=={normal:64},('neighbor rail must remain quiet',neighbor)
assert ratio(normal,active)>=3 and ratio(active,field)>=3
receipt={'scope':'ACTUAL_NATIVE_POINTER_HOVER_RAIL_ONLY','normal':normal,'active':active,
         'adjacent_field':field,'normal_active':ratio(normal,active),'active_adjacent':ratio(active,field),
         'active_pixels':64,'neighbor_unchanged':True,'native_glyph_gate':'SEE_R7_RECEIPT',
         'keyboard_focus':'NOT_RUN','perceptual_acceptance':'NOT_RUN','physical_touch':'NOT_RUN'}
(p/'transfer-rail-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt))
PY
