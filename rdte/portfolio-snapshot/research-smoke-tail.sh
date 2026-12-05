# Append only after the corrected neutral-month continuation is in Geoscape.
# Requires strategic-smoke.sh and primary-menus-smoke-tail.sh helpers/state:
# step, alive, click, snap, menus_key, menus_save, profile, evidence, saves.
# Ordinary stock UI only; never inject or edit campaign/save state.
# Geometry: MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d,
# BasescapeState, ResearchState, NewResearchListState, ResearchInfoState,
# ResearchCompleteState, NewPossibleResearchState and ArticleState.
# All click coordinates below are at the existing 640x400 display (2x native).

step research-save-before
xdotool key --clearmodifiers 1
menus_save research-before
snap research-00-before
python3 - "$profile" "$evidence" <<'PYRESEARCHPRE'
import json,pathlib,sys,yaml
p,e=map(pathlib.Path,sys.argv[1:])
r=p/'user/mods/signal-frontier/Ruleset'
rules=[yaml.safe_load(f.read_text()) or {} for f in sorted(r.glob('*.rul'))]
topics=[x for d in rules for x in d.get('research',[])]
assert len(topics)==1 and topics[0]['name']=='STR_SF_RELAY_RESEARCH'
assert topics[0]['cost']==1 and topics[0].get('points')==1
assert not any(topics[0].get(k) for k in ['dependencies','requires','needItem','lookup','getOneFree','cutscene'])
articles=[x for d in rules for x in d.get('ufopaedia',[])]
relay=next(x for x in articles if x['id']=='STR_SF_ARCHIVE_RELAY')
assert relay['requires']==['STR_SF_RELAY_RESEARCH'] and relay['image_id']=='SFARC04.SCR'
g=next(d for d in yaml.safe_load_all((e/'research-before.asav').read_text()) if isinstance(d,dict) and 'bases' in d)
assert len(g['bases'])==1 and g['bases'][0]['scientists']==4
assert not g['bases'][0].get('research') and not g.get('battleGame')
assert 'STR_SF_RELAY_RESEARCH' not in g.get('discovered',[])
assert g.get('ufopediaRuleStatus',{}).get('STR_SF_ARCHIVE_RELAY',0)==0
assert g['end']==0
(e/'research-input-contract.json').write_text(json.dumps({
 'stock':'668880bb756852f0734cfe92e438e400080a2f4d','display_size':[640,400],
 'topic':'STR_SF_RELAY_RESEARCH','cost':1,'scientists_to_assign':1,
 'locked_article':'STR_SF_ARCHIVE_RELAY','expected_art':'SFARC04.SCR',
 'native_click_centers':{'new_project':[82,184],'first_topic':[100,58],
 'increase_scientists':[201,107],'start_project':[214,153],'view_report':[216,154]},
 'save_mutation':False,'acceptance_scope':'one existing topic, gated report, scientist return and native reload'},indent=2))
print('Existing one-topic research and locked Archive preconditions PASS')
PYRESEARCHPRE

menus_key b research-01-base
menus_key r research-02-current
step research-open-new-project
click 164 368
snap research-03-available
step research-select-existing-topic
click 200 116
snap research-04-allocate-zero
step research-assign-one-scientist
click 402 214
snap research-05-allocate-one
step research-start-project
click 428 306
snap research-06-project-started
menus_key Escape research-return-current
menus_key Escape research-return-base
menus_key Escape research-return-geoscape
menus_save research-assigned

python3 - "$evidence" <<'PYRESEARCHASSIGNED'
import json,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def game(n):
    docs=list(yaml.safe_load_all((p/n).read_text()))
    state=next(d for d in docs if isinstance(d,dict) and 'bases' in d)
    header=next(d for d in docs if isinstance(d,dict) and 'time' in d)
    return dict(state, time=header['time'])
a,b=game('research-before.asav'),game('research-assigned.asav')
x,y=a['bases'][0],b['bases'][0]
assert y['scientists']==3
assert len(y.get('research',[]))==1
project=y['research'][0]
assert project['project']=='STR_SF_RELAY_RESEARCH' and project['assigned']==1
assert project['cost']==1 and project['spent']==0
assert y['scientists']+sum(t['assigned'] for t in y['research'])==x['scientists']==4
assert a['funds']==b['funds']
assert x['soldiers']==y['soldiers'] and x['crafts']==y['crafts'] and x['items']==y['items']
assert 'STR_SF_RELAY_RESEARCH' not in b.get('discovered',[])
(p/'research-assignment.json').write_text(json.dumps({'project':project,'scientists_free':y['scientists'],
 'scientists_total':4,'unchanged_funds':b['funds'],'ordinary_ui_allocation':'PASS'},indent=2))
print('Native save proves one scientist assigned, three free, zero work spent')
PYRESEARCHASSIGNED

step research-advance-to-next-day
xdotool key --clearmodifiers 6
# ResearchProject::step adds assigned scientists once per natural day.
# The one-cost topic finishes on the next day and pauses for its popup.
for second in $(seq 1 6); do
  alive
  sleep 1
done
snap research-07-completed-popup
step research-view-gated-report
click 432 308
snap research-08-relay-report

research_verify_report() {
  python3 - "$profile" "$evidence" "$1" <<'PYRESEARCHART'
import json,pathlib,subprocess,sys
p,e=map(pathlib.Path,sys.argv[1:3]); name=sys.argv[3]
geo=p/'data/SF_ORIGINAL/GEOGRAPH'
palette=(p/'data/SF_ORIGINAL/GEODATA/PALETTES.DAT').read_bytes()
colors=[tuple(min(255,v*4) for v in palette[3*774+i*3:3*774+i*3+3]) for i in range(256)]
raw=subprocess.check_output(['convert',str(e/name),'-depth','8','rgb:-'])
assert len(raw)==640*400*3
def score(art):
    data=(geo/art).read_bytes(); matches=total=0
    assert len(data)==320*200
    for y in range(30,190,2):
        for x in range(167,313,2):
            rgb=colors[data[y*320+x]]; i=(2*y*640+2*x)*3
            matches+=int(max(abs(a-b) for a,b in zip(rgb,raw[i:i+3]))<=5)
            total+=1
    return matches/total
scores={f'SFARC0{i}.SCR':score(f'SFARC0{i}.SCR') for i in range(1,5)}
assert scores['SFARC04.SCR']>0.85, ('gated report was not rendered',scores)
assert scores['SFARC04.SCR']>max(scores[k] for k in scores if k!='SFARC04.SCR')+0.04, scores
(e/(pathlib.Path(name).stem+'-art.json')).write_text(json.dumps({'screenshot':name,'pixel_matches':scores,
 'expected_article':'STR_SF_ARCHIVE_RELAY','actual_art_identity':'PASS'},indent=2))
print(name,'native Relay report art PASS',scores)
PYRESEARCHART
}
research_verify_report research-08-relay-report.png
menus_key Escape research-09-follow-up-popup
# Pinned GeoscapeState always queues NewPossibleResearchState, including
# when the one-topic source has no further research. Preserve its empty UI.
menus_key Escape research-10-return-geoscape
xdotool key --clearmodifiers 1
menus_save research-completed

python3 - "$evidence" <<'PYRESEARCHDONE'
import datetime,json,pathlib,subprocess,sys,yaml
p=pathlib.Path(sys.argv[1])
def game(n):
    docs=list(yaml.safe_load_all((p/n).read_text()))
    state=next(d for d in docs if isinstance(d,dict) and 'bases' in d)
    header=next(d for d in docs if isinstance(d,dict) and 'time' in d)
    return dict(state, time=header['time'])
def day(g):
    t=g['time']; return datetime.date(t['year'],t['month'],t['day'])
a,b=game('research-assigned.asav'),game('research-completed.asav')
assert day(b)-day(a)==datetime.timedelta(days=1), 'research did not complete on the next natural day'
assert set(b.get('discovered',[]))-set(a.get('discovered',[]))=={'STR_SF_RELAY_RESEARCH'}
assert b['bases'][0]['scientists']==4 and not b['bases'][0].get('research')
assert b['funds']==a['funds'] and b['end']==0 and not b.get('battleGame')
assert b['researchScores'][-1]-a['researchScores'][-1]==1
assert b.get('ufopediaRuleStatus',{}).get('STR_SF_ARCHIVE_RELAY')==1, 'report was not marked viewed by native ArticleState'
def sidebar(n):
    return subprocess.check_output(['convert',str(p/n),'-crop','108x130+532+0','+repage','-depth','8','rgb:-'])
x,y=sidebar('research-00-before.png'),sidebar('research-10-return-geoscape.png')
assert len(x)==len(y)==108*130*3
assert sum(abs(v-w)<=4 for v,w in zip(x,y))/len(x)>.97, 'research did not return to Geoscape'
(p/'research-completion.json').write_text(json.dumps({'topic_completed':'PASS','gated_report_viewed':'PASS',
 'scientists_returned':4,'day_before':day(a).isoformat(),'day_after':day(b).isoformat(),
 'research_score_delta':1,'follow_up_popup':'raw screenshot retained; no further topics exist'},indent=2))
print('Natural completion, report view, science score and returned scientist PASS')
PYRESEARCHDONE

# Prove a real restore: clear the in-memory campaign through ordinary
# Abandon Game, verify the main menu, then use its normal Load Game list.
# Pinned Options.cpp defaults to SORT_DATE_DESC. The quicksave must be the
# unique newest reserved slot; no save bytes or timestamps are modified.
python3 - "$evidence" "${saves[0]}" <<'PYRESEARCHSLOT'
import hashlib,json,pathlib,sys,yaml
p,q=map(pathlib.Path,sys.argv[1:])
assert q.name=='_quick_.asav'
assert q.read_bytes()==(p/'research-completed.asav').read_bytes()
checkpoint=next(d for d in yaml.safe_load_all(q.read_text()) if isinstance(d,dict) and 'bases' in d)
assert checkpoint['options']['saveOrder']==3, 'native saved preference must be SORT_DATE_DESC'
slots=[x for x in q.parent.iterdir() if x.suffix in ('.sav','.asav')]
assert all(int(q.stat().st_mtime)>int(x.stat().st_mtime) for x in slots if x!=q), 'quicksave is not uniquely newest'
(p/'research-load-input.json').write_text(json.dumps({'selection':'newest reserved save, default SORT_DATE_DESC',
 'checkpoint_sha256':hashlib.sha256(q.read_bytes()).hexdigest(),
 'native_save_order':checkpoint['options']['saveOrder'],
 'slots':[{'name':x.name,'mtime_seconds':int(x.stat().st_mtime)} for x in slots],
 'method':'native Abandon Game -> verified main menu -> Load Game -> newest checkpoint'},indent=2))
PYRESEARCHSLOT
menus_key Escape research-load-pause
step research-abandon-confirmation
click 256 210
snap research-load-confirm
menus_key Return research-load-main-menu
python3 - "$evidence" <<'PYRESEARCHMAIN'
import pathlib,subprocess,sys
p=pathlib.Path(sys.argv[1])
def pixels(n): return subprocess.check_output(['convert',str(p/n),'-depth','8','rgb:-'])
a,b=pixels('strategic-01-menu.png'),pixels('research-load-main-menu.png')
assert len(a)==len(b)==640*400*3
assert sum(abs(x-y)>5 for x,y in zip(a,b))/len(a)<.03, 'campaign was not abandoned to actual main menu'
PYRESEARCHMAIN
step research-open-load-list
click 220 256
snap research-load-list
step research-load-newest-checkpoint
click 200 92
alive
snap research-11-reloaded
menus_save research-reloaded
python3 - "$evidence" <<'PYRESEARCHRELOAD'
import json,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def game(n):
    docs=list(yaml.safe_load_all((p/n).read_text()))
    state=next(d for d in docs if isinstance(d,dict) and 'bases' in d)
    header=next(d for d in docs if isinstance(d,dict) and 'time' in d)
    return dict(state, time=header['time'])
a,b=game('research-completed.asav'),game('research-reloaded.asav')
for key in ['bases','funds','discovered','researchScores','ufopediaRuleStatus']:
    assert a.get(key)==b.get(key), ('native reload changed checkpoint',key)
(p/'research-result.json').write_text(json.dumps({'ordinary_ui_allocation':'PASS','natural_day_completion':'PASS',
 'gated_report_view':'PASS','scientist_return':'PASS','native_main_menu_restore':'PASS',
 'in_memory_campaign_discarded_before_restore':True,
 'save_mutation':False,'complete_research_tree':'NOT_QUALIFIED','complete_campaign':'NOT_QUALIFIED'},indent=2))
print('Native main-menu restore preserves full bases, funds, discovery, score and article-view state PASS')
PYRESEARCHRELOAD

step research-reopen-archive-after-reload
click 578 73
snap research-12-archive-sections
click 320 112
snap research-13-archive-entries
click 320 108
for article in 1 2 3; do
  click 180 24
done
snap research-14-relay-after-reload
research_verify_report research-14-relay-after-reload.png
for layer in article entries sections; do
  menus_key Escape "research-exit-$layer"
done
echo 'existing_research_report_and_native_main_menu_restore=PASS' >> "$evidence/strategic-result.txt"
