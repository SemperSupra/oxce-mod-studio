# Append to strategic-smoke.sh in a fresh profile after its archive sequence.
# Browse only. No craft inventory, equipment arrows, staffing, sales, transfers,
# hiring, research allocation, construction, or campaign edits are performed.
# Source: MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d.
# src/Engine/Options.cpp: b=base; e=crafts; s=crew; i=base information;
# t=transfer picker; f=funding and g=graphs from Geoscape; Escape closes.
# src/Basescape/CraftsState.cpp: list native (8,58), first row center y62.
# src/Basescape/CraftInfoState.cpp: Equip native (16,142,64,16).
# src/Basescape/SoldiersState.cpp: list native (8,40), first row center y44.
# src/Basescape/BaseInfoState.cpp: bottom buttons y180,h14; transfers x46,w80,
# stores x132,w80; costs x218,w92. src/Geoscape/GraphsState.cpp: finance
# native (256,0,32,24); first region/Income toggle native (0,0,88,11).
# All clicks below are exactly 2x at 640x400. Graph visibility preferences
# may change; full persisted base/crew/craft/supplies and funds must not.

menus_key() {
  local key="$1" label="$2"
  step "$label"
  xdotool key --clearmodifiers "$key"
  sleep 0.6
  snap "$label"
}
menus_save() {
  local label="$1" attempt
  test ! -e "$evidence/$label.asav"
  rm -f "${saves[0]}"
  xdotool key F5
  for attempt in $(seq 1 30); do
    alive
    if test -s "${saves[0]}"; then break; fi
    sleep 0.25
  done
  test -s "${saves[0]}"
  sleep 0.5
  cp "${saves[0]}" "$evidence/$label.asav"
}

step menus-source-preconditions
python3 - "$profile" "$evidence" <<'PYMENUSPRE'
import json,pathlib,sys,yaml
p,e=map(pathlib.Path,sys.argv[1:])
r=p/'user/mods/signal-frontier/Ruleset'
ifs={x['type']:x for x in yaml.safe_load((r/'11-display.rul').read_text())['interfaces']}
required=['craftInfo','craftEquipment','soldierInfo','storesInfo','costsInfo','transferBaseSelect','transferInfo','fundingWindow','graphs']
assert not set(required)-ifs.keys(), ('missing primary interface',set(required)-ifs.keys())
core=yaml.safe_load((r/'10-core.rul').read_text())
assert len(core['startingBase']['crafts'])==1
assert core['startingBase']['randomSoldiers']=={'STR_SF_SURVEYOR':4}
font=yaml.safe_load((p/'data/common/Language/Font.dat').read_text())
small=next(x for x in font['fonts'] if x['id']=='FONT_SMALL')
assert small['height']==9 and small['spacing']==-1
(e/'menus-input-contract.json').write_text(json.dumps({
 'stock':'668880bb756852f0734cfe92e438e400080a2f4d','native_size':[320,200],'display_size':[640,400],
 'native_click_centers':{'craft_first_row':[60,62],'craft_equipment':[48,150],'soldier_first_row':[60,44],
 'stores':[172,187],'costs':[264,187],'incoming_transfers':[86,187],'finance_graph':[272,12],
 'first_graph_series':[44,5]},
 'visual_review':'REQUIRED_FROM_RAW_SCREENSHOTS','inventory_entry':'NOT_RUN','campaign_mutation':'NOT_REQUESTED'},indent=2))
print('Primary menu source geometry preconditions PASS')
PYMENUSPRE

for layer in article entries sections; do
  menus_key Escape "menus-exit-$layer"
done
snap menus-00-geoscape
python3 - "$evidence" <<'PYMENUSGEO'
import pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1])
def sidebar(n):
    return subprocess.check_output(['convert',str(p/n),'-crop','108x130+532+0','+repage','-depth','8','rgb:-'])
a,b=sidebar('strategic-05-established-base.png'),sidebar('menus-00-geoscape.png')
assert len(a)==len(b)==108*130*3
assert sum(abs(x-y)<=4 for x,y in zip(a,b))/len(a)>.97,'menu tour did not start at Geoscape'
PYMENUSGEO
menus_save menus-before

menus_key b menus-01-base
menus_key e menus-02-craft-list
step menus-open-first-craft
click 120 124
snap menus-03-craft-info
step menus-open-craft-equipment
click 96 300
snap menus-04-craft-equipment
menus_key Escape menus-return-craft-info
menus_key Escape menus-return-craft-list
menus_key Escape menus-return-base-a

menus_key s menus-05-soldier-list
step menus-open-first-soldier
click 120 88
snap menus-06-soldier-info
step menus-native-rank-pixel-oracle
python3 - "$profile" "$evidence" <<'PYRANK'
import json,pathlib,struct,subprocess,sys,yaml
profile,p=map(pathlib.Path,sys.argv[1:])
# Confirm the displayed soldier is one of the unpromoted starting surveyors.
g=next(d for d in yaml.safe_load_all((p/'menus-before.asav').read_text()) if isinstance(d,dict) and 'bases' in d)
assert all(s.get('rank',0)==0 for s in g['bases'][0]['soldiers'])
root=profile/'data/SF_ORIGINAL'
tab=(root/'GEOGRAPH/BASEBITS.TAB').read_bytes()
raw=(root/'GEOGRAPH/BASEBITS.PCK').read_bytes()
start,end=struct.unpack_from('<II',tab,42*4)
assert 0<=start<end<=len(raw)
frame=raw[start:end]
assert frame[0]==0 and frame[-1]==255
pixels=bytearray()
i=1
while i<len(frame)-1:
    c=frame[i];i+=1
    if c==254:
        assert i<len(frame)-1
        pixels.extend(bytes(frame[i]));i+=1
    else:
        assert c!=255
        pixels.append(c)
    assert len(pixels)<=1280
pixels=pixels.ljust(1280,b'\0')
pal=(root/'GEODATA/PALETTES.DAT').read_bytes()
rgb=subprocess.check_output(['convert',str(p/'menus-06-soldier-info.png'),'-depth','8','rgb:-'])
assert len(rgb)==640*400*3
# Stock SoldierInfoState rank surface is 26x23 at (4,4).
# Only check the original badge's opaque, non-overridden palette indices.
matched=total=pip_matches=0
for y in range(23):
    for x in range(26):
        v=pixels[32*y+x]
        if v==0: continue
        expected=tuple(v*4 for v in pal[774+3*v:774+3*v+3])
        for yy in (0,1):
            for xx in (0,1):
                pos=((2*(4+y)+yy)*640+2*(4+x)+xx)*3
                ok=max(abs(a-b) for a,b in zip(expected,rgb[pos:pos+3]))<=5
                total+=1; matched+=int(ok)
                if v==0x12: pip_matches+=int(ok)
receipt={'frame':42,'expected_pip_pixels_at_2x':48,'matching_pip_pixels':pip_matches,
         'matching_opaque_pixels':matched,'expected_opaque_pixels':total,
         'scope':'NATIVE_ROOKIE_BADGE_ONLY','other_rank_native_contexts':'NOT_RUN'}
(p/'native-rank-result.json').write_text(json.dumps(receipt,indent=2)+'\n')
assert total>=100 and matched/total>.93 and pip_matches>=44,receipt
print(json.dumps(receipt))
PYRANK
menus_key Escape menus-return-soldier-list
menus_key Escape menus-return-base-b

menus_key i menus-07-base-info
step menus-open-stores
click 344 374
snap menus-08-stores
menus_key Escape menus-return-base-info-a
step menus-open-monthly-costs
click 528 374
snap menus-09-monthly-costs
menus_key Escape menus-return-base-info-b
step menus-open-incoming-transfers
click 172 374
snap menus-10-incoming-transfers
menus_key Escape menus-return-base-info-c
menus_key Escape menus-return-base-c

menus_key t menus-11-transfer-base-picker
# One starting base means an empty destination list is expected. No transfer
# item selector or confirmation is entered and no second base is fabricated.
menus_key Escape menus-return-base-d
menus_key Escape menus-return-geoscape-a

menus_key f menus-12-funding
menus_key Escape menus-return-geoscape-b

step menus-graph-background-precondition
python3 - "$profile" <<'PYGRAPH'
import pathlib,sys
p=pathlib.Path(sys.argv[1])/'data/SF_ORIGINAL/GEOGRAPH'
assert (p/'GRAPH.BDY').is_file() or (p/'GRAPHS.SPK').is_file(), 'stock GraphsState background absent'
PYGRAPH
menus_key g menus-13-graphs-activity
step menus-show-first-region-series
click 88 10
snap menus-13b-graphs-activity-series
step menus-open-finance-graph
click 544 24
snap menus-14-graphs-finance
step menus-show-income-series
click 88 10
snap menus-14b-graphs-income-series
menus_key Escape menus-15-geoscape-final
menus_save menus-after

python3 - "$evidence" <<'PYMENUSFINAL'
import json,pathlib,subprocess,sys,yaml
p=pathlib.Path(sys.argv[1])
def read(n):
    return next(d for d in yaml.safe_load_all((p/n).read_text()) if isinstance(d,dict) and 'bases' in d)
a,b=read('menus-before.asav'),read('menus-after.asav')
assert a['funds']==b['funds'],'browsing changed funds'
assert a['bases']==b['bases'],'browsing changed persisted base/crew/craft/supplies'
assert not b.get('battleGame'),'browse entered a battle'
assert a.get('graphRegionToggles','')==a.get('graphFinanceToggles','')=='', 'graph preferences were not fresh'
# Stock writes bit strings without quotes; YAML may decode them as integers.
assert str(b['graphRegionToggles'])=='10', 'first region series did not toggle on'
assert str(b['graphFinanceToggles'])=='10000', 'Income series did not toggle on'
def sidebar(n):
    return subprocess.check_output(['convert',str(p/n),'-crop','108x130+532+0','+repage','-depth','8','rgb:-'])
x,y=sidebar('menus-00-geoscape.png'),sidebar('menus-15-geoscape-final.png')
assert len(x)==len(y)==108*130*3
assert sum(abs(v-w)<=4 for v,w in zip(x,y))/len(x)>.97,'tour did not return to Geoscape'
screens=['menus-03-craft-info.png','menus-04-craft-equipment.png','menus-06-soldier-info.png','menus-08-stores.png',
 'menus-09-monthly-costs.png','menus-10-incoming-transfers.png','menus-11-transfer-base-picker.png',
 'menus-12-funding.png','menus-13-graphs-activity.png','menus-13b-graphs-activity-series.png',
 'menus-14-graphs-finance.png','menus-14b-graphs-income-series.png']
assert all((p/n).is_file() for n in screens)
(p/'menus-result.json').write_text(json.dumps({'native_navigation_return':'PASS','base_and_funds_unchanged':'PASS',
 'native_graph_visibility_toggles':'first_region_and_Income_selected',
 'visual_acceptance':'PENDING_REVIEW_OF_RAW_SCREENSHOTS','screens':screens,
 'craft_inventory':'NOT_RUN','equipment_changes':'NOT_RUN','between_base_transfer':'NOT_RUN','tactical_gameplay':'NOT_RUN'},indent=2))
print('Native primary menu tour returned to Geoscape with unchanged full base and funds; visual acceptance remains pending')
PYMENUSFINAL
echo 'primary_menus_navigation_and_read_only_state=PASS' >> "$evidence/strategic-result.txt"
