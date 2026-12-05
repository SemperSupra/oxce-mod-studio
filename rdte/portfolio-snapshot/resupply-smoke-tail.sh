# Append this to strategic-smoke.sh; do not run it after the sortie tail.
# Preconditions: that driver just completed archive navigation at 640x400;
# only the staged Signal Frontier master is active. No rules or saves are edited.
# Source contracts: MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d
# src/Engine/Options.cpp: b=base, p=purchase, 1=slow, 6=day, F5/F9=save/load.
# src/Basescape/PurchaseState.cpp: insertion order soldier/scientist/engineer/
# craft/items, TextList(287,120,8,54), arrow column227, increase=left arrow.
# src/Interface/TextList.cpp: arrow width11; row height FONT_SMALL height+spacing.
# bin/common/Language/Font.dat: FONT_SMALL height9,spacing-1 => 8px row step.
# src/Savegame/Transfer.cpp: hours24, itemId/itemQty, decrement at each game hour.
# src/Geoscape/ItemsArrivingState.cpp: Return selects Go to base and calls
# GeoscapeState::timerReset before entering Basescape; Escape only pops.

resupply_save() {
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

step resupply-source-and-layout-preconditions
python3 - "$profile" "$evidence" <<'PYPRE'
import json, pathlib, sys, yaml
profile, evidence = map(pathlib.Path, sys.argv[1:])
r = profile / 'user/mods/signal-frontier/Ruleset'
core = yaml.safe_load((r/'10-core.rul').read_text())
personnel = yaml.safe_load((r/'20-personnel.rul').read_text())
strategy = yaml.safe_load((r/'30-strategy.rul').read_text())
display = yaml.safe_load((r/'11-display.rul').read_text())
fonts = yaml.safe_load((profile/'data/common/Language/Font.dat').read_text())
small = next(x for x in fonts['fonts'] if x['id'] == 'FONT_SMALL')
assert small['height'] == 9 and small['spacing'] == -1, 'source-bound row geometry changed'
assert core['costScientist'] > 0 and core['costEngineer'] > 0
soldiers = [x['type'] for x in personnel['soldiers'] if x.get('costBuy',0) != 0]
crafts = [x['type'] for x in strategy['crafts'] if x.get('costBuy',0) != 0]
items = [x for x in core['items'] if x.get('costBuy',0) != 0]
assert soldiers == ['STR_SF_SURVEYOR'] and crafts == ['STR_SF_RESPONDER']
assert [(x['type'],x['costBuy']) for x in items] == [('STR_SF_CELL',100),('STR_SF_SURVEY_TOOL',1000)]
for x in items:
    assert x.get('transferTime',24) == 24
    assert not x.get('requires') and not x.get('requiresBuy')
    assert not x.get('requiresBuyBaseFunc') and not x.get('requiresBuyCountry')
assert any(x['type']=='itemsArriving' for x in display['interfaces']), 'arrival interface absent'
contract = {'stock':'668880bb756852f0734cfe92e438e400080a2f4d',
 'native_size':[320,200], 'display_size':[640,400], 'row_step':8,
 'rows':['STR_SF_SURVEYOR','SCIENTIST','ENGINEER','STR_SF_RESPONDER','STR_SF_CELL','STR_SF_SURVEY_TOOL'],
 'increase_arrow_native_x':240,'cell_native_y':90,'tool_native_y':98,
 'costs':{'STR_SF_CELL':100,'STR_SF_SURVEY_TOOL':1000},
 'purchase':{'STR_SF_CELL':4,'STR_SF_SURVEY_TOOL':1},'expected_debit':1400}
(evidence/'resupply-input-contract.json').write_text(json.dumps(contract,indent=2))
print('Exact source/layout preconditions PASS')
PYPRE

step resupply-return-from-archive
for layer in article entries sections; do
  xdotool key Escape
  sleep 0.5
  snap "resupply-exit-$layer"
done
snap resupply-00-geoscape
python3 - "$evidence" <<'PYGEO'
import pathlib, subprocess, sys
p=pathlib.Path(sys.argv[1])
def sidebar(n):
    return subprocess.check_output(['convert',str(p/n),'-crop','108x130+532+0','+repage','-depth','8','rgb:-'])
a,b=sidebar('strategic-05-established-base.png'),sidebar('resupply-00-geoscape.png')
assert len(a)==len(b)==108*130*3
assert sum(abs(x-y)<=4 for x,y in zip(a,b))/len(a) > .97, 'not back at Geoscape'
PYGEO
resupply_save resupply-before

step resupply-open-purchase
xdotool key b
sleep 0.5
snap resupply-01-base
xdotool key p
sleep 0.5
snap resupply-02-purchase
# Exact list geometry is validated above. Each click is a discrete left-arrow
# click, not a held repeat timer. Raw post-purchase saves reject wrong rows.
for quantity in 1 2 3 4; do
  click 480 180
done
click 480 196
snap resupply-03-selected
xdotool key Return
sleep 0.5
snap resupply-04-committed-base
xdotool key Escape
sleep 0.5
resupply_save resupply-purchased

python3 - "$evidence" <<'PYPURCHASE'
import json, pathlib, sys, yaml
p=pathlib.Path(sys.argv[1])
def read(name):
    docs=list(yaml.safe_load_all((p/name).read_text()))
    return next(d for d in docs if isinstance(d,dict) and 'bases' in d)
a,b=read('resupply-before.asav'),read('resupply-purchased.asav')
assert len(a['bases'])==len(b['bases'])==1
x,y=a['bases'][0],b['bases'][0]
assert not x.get('transfers') and not a.get('hiddenPurchaseItems')
assert a['funds'][-1]-b['funds'][-1]==1400, 'purchase debit differs'
t=y.get('transfers',[])
assert len(t)==2 and {q.get('itemId'):q.get('itemQty') for q in t} == {'STR_SF_CELL':4,'STR_SF_SURVEY_TOOL':1}, 'wrong goods/quantities purchased'
assert all(q['hours']==24 and not q.get('delivered',False) for q in t)
assert x.get('items',{})==y.get('items',{}), 'delivery happened immediately'
assert x['crafts'][0]['items']==y['crafts'][0]['items'], 'craft stock unexpectedly changed'
(p/'resupply-purchase.json').write_text(json.dumps({'funds_before':a['funds'][-1],'funds_after':b['funds'][-1],'transfers':t},indent=2))
print('Actual purchase debit and two native pending transfers PASS')
PYPURCHASE

step resupply-advance-to-arrival
# With this new campaign there is no research allocation, construction,
# additional transfer or mission schedule. The expected next modal is the
# native arrival popup. A wrong popup cannot pass the post-arrival save oracle.
xdotool key 6
arrival_popup=false
for attempt in $(seq 1 30); do
  alive
  sleep 0.5
  snap resupply-arrival-candidate
  if python3 - "$evidence" <<'PYMODAL'
import pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1])
def sidebar(n):
    return subprocess.check_output(['convert',str(p/n),'-crop','108x130+532+0','+repage','-depth','8','rgb:-'])
a,b=sidebar('resupply-00-geoscape.png'),sidebar('resupply-arrival-candidate.png')
assert len(a)==len(b)==108*130*3
match=sum(abs(x-y)<=4 for x,y in zip(a,b))/len(a)
sys.exit(0 if match < .80 else 1)
PYMODAL
  then
    arrival_popup=true
    break
  fi
done
test "$arrival_popup" = true
snap resupply-05-arrival-popup
# Use the stock Go to base action: it resets to 5-second speed before closing
# this modal. Escape alone would resume 1-day speed and race past delivery.
xdotool key Return
sleep 0.5
snap resupply-06-delivered-base
xdotool key Escape
sleep 0.5
resupply_save resupply-delivered
snap resupply-07-delivered-geoscape

python3 - "$evidence" <<'PYDELIVERY'
import datetime,json,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def read(name):
    docs=list(yaml.safe_load_all((p/name).read_text()))
    g=next(d for d in docs if isinstance(d,dict) and 'bases' in d)
    t=next(d['time'] for d in docs if isinstance(d,dict) and 'time' in d)
    dt=datetime.datetime(**{k:t[k] for k in ('year','month','day','hour','minute','second')})
    return g,dt
a,ta=read('resupply-purchased.asav'); b,tb=read('resupply-delivered.asav')
x,y=a['bases'][0],b['bases'][0]
assert not y.get('transfers'), 'pending transfers did not clear'
expected={'STR_SF_CELL':4,'STR_SF_SURVEY_TOOL':1}
for item,qty in expected.items():
    assert y.get('items',{}).get(item,0)-x.get('items',{}).get(item,0)==qty
for item,qty in x.get('items',{}).items():
    if item not in expected: assert y['items'][item]==qty
assert b['funds']==a['funds'] and y['crafts'][0]['items']==x['crafts'][0]['items']
epoch=datetime.datetime(1970,1,1)
ticks=int((tb-epoch).total_seconds()//3600)-int((ta-epoch).total_seconds()//3600)
assert ticks==24, ('expected24 hourly transfer ticks',ticks,ta,tb)
(p/'resupply-delivery.json').write_text(json.dumps({'purchased_at':ta.isoformat(),'delivered_at':tb.isoformat(),'elapsed_hours':(tb-ta).total_seconds()/3600,'hour_boundaries':ticks,'funds':b['funds'],'storage':y['items'],'pending_transfers':y.get('transfers',[]),'craft_stock':y['crafts'][0]['items']},indent=2))
print('Actual24-hour-boundary delivery, storage, funds and unchanged craft stock PASS')
PYDELIVERY

step resupply-native-quickload
# Actual native F9 load followed by F5 readback; no save bytes are supplied or
# changed by the driver. This is preservation at this checkpoint, not a claim
# of a full campaign rollback or cross-version save qualification.
xdotool key F9
sleep 2
alive
snap resupply-08-after-quickload
resupply_save resupply-reloaded
python3 - "$evidence" <<'PYRELOAD'
import json,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def read(n):
    return next(d for d in yaml.safe_load_all((p/n).read_text()) if isinstance(d,dict) and 'bases' in d)
a,b=read('resupply-delivered.asav'),read('resupply-reloaded.asav')
assert a['funds']==b['funds'] and a['bases']==b['bases'], 'resupply state did not survive native quickload'
(p/'resupply-result.json').write_text(json.dumps({'purchase':'PASS','delivery':'PASS','checkpoint_quickload':'PASS','craft_equipping':'NOT_RUN','tactical_gameplay':'NOT_RUN','save_mutation':False},indent=2))
print('Native quickload preserves full base and funds PASS')
PYRELOAD
echo 'resupply_purchase_delivery_quickload=PASS' >> "$evidence/strategic-result.txt"
