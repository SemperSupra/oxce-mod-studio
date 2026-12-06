# R4 independent stock equipment journeys. Append to strategic-smoke.sh.
# Exact stock 8.6.5 source: CraftEquipmentState.cpp TextList(288,128,8,40),
# arrow column 203; TextList.cpp uses 11x8 arrows, right offset12.
# Previous real 640x400 evidence confirms rows at y88/104, arrows x432/456.
# RuleItem.cpp excludes BT_CORPSE from craft equip; the two visible items
# are cell and survey instrument. No inventory/battlescape fixture or save edit.
# TouchState.cpp quantity groups at native x61,87,113 and Touch x273.
case "${EQUIPMENT_MODE:?missing mode}" in desktop|touch-controls) ;; *) exit 2;; esac
for layer in article entries sections; do
  xdotool key Escape
  sleep .5
done
snap equipment-00-geoscape
equipment_save() {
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
equipment_open() {
  local name="$1"
  step "$name"
  xdotool key --clearmodifiers b
  sleep .6
  xdotool key --clearmodifiers e
  sleep .6
  click 120 124
  click 96 300
  snap "$name"
}
equipment_close() {
  local n
  for n in 1 2 3 4; do
    xdotool key --clearmodifiers Escape
    sleep .5
  done
}
equipment_check() {
  python3 - "$evidence" "$1" "$2" "$3" <<'PY'
import copy,json,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1]); name=sys.argv[2]; moved=[int(v) for v in sys.argv[3:]]
def load(n):
    docs=list(yaml.safe_load_all((p/(n+'.asav')).read_text()))
    return next(d for d in docs if isinstance(d,dict) and 'bases' in d)
def state(g):
    assert g['end']==0 and len(g['bases'])==1 and not g.get('battleGame')
    b=g['bases'][0]; assert len(b['crafts'])==1
    return b,b['crafts'][0]
a=load('equipment-before'); b=load(name)
x,c=state(a); y,d=state(b)
keys=['STR_SF_CELL','STR_SF_SURVEY_TOOL']
assert c['type']==d['type']=='STR_SF_RESPONDER'
assert [c.get('items',{}).get(k,0) for k in keys]==[16,4]
assert [x.get('items',{}).get(k,0) for k in keys]==[0,0]
assert x.get('items',{}).get('STR_SF_SURVEY_SHELL',0)==4
for k,n in zip(keys,moved):
    assert y.get('items',{}).get(k,0)==n,(name,k,'stores',y.get('items'),n)
    assert d.get('items',{}).get(k,0)==c['items'][k]-n,(name,k,'craft',d.get('items'),n)
for dest,orig in [(y,x),(d,c)]:
    assert {k:v for k,v in dest.get('items',{}).items() if k not in keys}=={k:v for k,v in orig.get('items',{}).items() if k not in keys}
assert a['funds']==b['funds'], 'equipment movement changed funds'
def without_items(base):
    obj=copy.deepcopy(base); obj.pop('items',None);obj['crafts'][0].pop('items',None);return obj
assert without_items(x)==without_items(y),'unrelated base/craft/crew changed'
receipt={'checkpoint':name,'stores':y.get('items',{}),'craft':d.get('items',{}),'funds':b['funds'],'expected_stores_delta':moved,'conservation':'PASS','unchanged_other_base_state':'PASS'}
(p/(name+'.json')).write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt))
PY
}
equipment_save equipment-before
equipment_check equipment-before 0 0
equipment_open equipment-01-open
# With empty stores, a load action must be a no-op.
click 456 88
snap equipment-02-empty-load
equipment_close
equipment_save equipment-empty-load
equipment_check equipment-empty-load 0 0
equipment_open equipment-03-unload
if [ "$EQUIPMENT_MODE" = desktop ]; then
  click 432 88
  click 432 88
  click 432 104
  snap equipment-04-partial-unload
  equipment_close
  equipment_save equipment-partial
  equipment_check equipment-partial 2 1
  equipment_open equipment-05-keyboard-unload
  # Exact stock keyRemoveEquipmentFromCraft default x.
  xdotool key --clearmodifiers x
  sleep .6
  snap equipment-06-all-unloaded
  xdotool mousemove 160 88
  sleep .5
  snap equipment-06a-ammo-hover
  xdotool mousemove 160 104
  sleep .5
  snap equipment-06b-item-hover
  equipment_close
  equipment_save equipment-all
  equipment_check equipment-all 16 4
  equipment_open equipment-07-bulk-reload
  # Stock right-click on the right arrow moves all available items.
  xdotool mousemove 456 88 click 3
  sleep .6
  xdotool mousemove 456 104 click 3
  sleep .6
else
  # This is native optional touch-button behavior via normal mouse input;
  # physical touchscreen and screen-reader acceptance are NOT implied.
  click 586 30
  snap equipment-04-touch-controls
  click 198 30
  click 432 88
  click 146 30
  click 432 104
  snap equipment-05-touch-unload
  equipment_close
  equipment_save equipment-partial
  equipment_check equipment-partial 10 1
  equipment_open equipment-07-bulk-reload
  click 586 30
  # 100 > available count; the stock path must clamp to the store quantity.
  click 250 30
  click 456 88
  click 456 104
fi
snap equipment-08-restored-loadout
equipment_close
equipment_save equipment-restored
equipment_check equipment-restored 0 0
snap equipment-09-geoscape
python3 - "$evidence" "$EQUIPMENT_MODE" <<'PY'
import json,pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1]);mode=sys.argv[2]
def crop(name,geometry):
    return subprocess.check_output(['convert',str(p/name),'-crop',geometry,'+repage','-depth','8','rgb:-'])
a,b=[crop(n,'108x130+532+0') for n in ['equipment-00-geoscape.png','equipment-09-geoscape.png']]
assert len(a)==len(b)==108*130*3 and sum(abs(x-y)<=4 for x,y in zip(a,b))/len(a)>.97
# Positive save-state outcomes, not visual similarity, establish mutations.
assert (p/'equipment-restored.json').exists()
result={'mode':mode,'native_equipment_empty_load_noop':'PASS','native_partial_unload':'PASS','native_bulk_restore':'PASS','funds_inventory_conservation':'PASS','keyboard_bulk_unload':'PASS' if mode=='desktop' else 'NOT_RUN','quantity_selector_10_and_100':'PASS' if mode=='touch-controls' else 'NOT_RUN','physical_touch':'NOT_RUN','visual_review':'REQUIRED','tactical_gameplay':'NOT_RUN'}
(p/'equipment-result.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result))
PY
echo "equipment_${EQUIPMENT_MODE}_conservation=PASS" >> "$evidence/strategic-result.txt"

# R5: verify actual stock font core and both hover states in the native capture.
# This is a pixel contrast regression, not WCAG or human accessibility approval.
python3 - "$evidence" "$EQUIPMENT_MODE" <<'PY'
import collections,json,pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1]); mode=sys.argv[2]
background=(8,12,16); hover=(56,72,88)
cyan=(48,220,248); ivory=(248,240,212); amber=(248,176,68)
def lum(rgb):
    c=[v/255 for v in rgb]
    c=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in c]
    return sum(a*b for a,b in zip(c,(.2126,.7152,.0722)))
def inspect(name,row,bg,fg):
    raw=subprocess.check_output(['convert',str(p/(name+'.png')),'-crop',f'300x16+30+{80+16*row}','+repage','-depth','8','rgb:-'])
    assert len(raw)==300*16*3,(name,'unexpected screenshot dimensions')
    counts=collections.Counter(zip(raw[::3],raw[1::3],raw[2::3]))
    assert counts.most_common(1)[0][0]==bg,(name,'wrong background',counts.most_common(5))
    assert counts[fg]>=100,(name,'missing actual glyph core',counts.most_common(5))
    ratio=(lum(fg)+.05)/(lum(bg)+.05)
    assert ratio>=4.5,(name,'insufficient core contrast',ratio)
    return dict(capture=name,row=row,background=bg,foreground=fg,glyph_core_pixels=counts[fg],contrast_ratio=ratio)
rows=[inspect('equipment-01-open',0,background,cyan),
      inspect('equipment-02-empty-load',0,hover,cyan),
      inspect('equipment-08-restored-loadout',1,hover,cyan)]
if mode=='desktop':
    rows.extend([inspect('equipment-06a-ammo-hover',0,hover,amber),
                 inspect('equipment-06b-item-hover',1,hover,ivory)])
receipt={'scope':'NATIVE_STOCK_640x400_EQUIPMENT_GLYPH_CORE_ONLY','mode':mode,'rows':rows,
         'pixel_gate':'PASS','perceptual_acceptance':'NOT_RUN','physical_touch':'NOT_RUN'}
(p/'equipment-contrast-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt))
PY
