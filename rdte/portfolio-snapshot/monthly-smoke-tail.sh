# Append after the primary menu tour. Advance the actual campaign through
# one ordinary month without modifying saves, funding, missions or game time.
step monthly-save-before
menus_save monthly-before
step monthly-one-day-speed
xdotool key --clearmodifiers 6
for second in $(seq 1 18); do
  alive
  sleep 1
done
snap monthly-01-report
step monthly-dismiss-report
xdotool key --clearmodifiers Return
sleep 2
snap monthly-02-dismissed
if [ "${MONTHLY_EXPECT_LOSS:-0}" = 1 ]; then
  step monthly-loss-to-original-slide
  xdotool key --clearmodifiers Return
  sleep 2
  snap monthly-03-loss-slide
  step monthly-loss-to-native-statistics
  xdotool key --clearmodifiers Return
  sleep 2
  snap monthly-04-statistics
  step monthly-statistics-return-main
  xdotool key --clearmodifiers Return
  sleep 2
  snap monthly-05-main-menu
  python3 - "$profile" "$evidence" <<'PYLOSS'
import json,pathlib,subprocess,sys
profile,p=map(pathlib.Path,sys.argv[1:])
def pixels(name,geometry=None):
    args=['convert',str(p/name)]
    if geometry: args+=['-crop',geometry,'+repage']
    return subprocess.check_output(args+['-depth','8','rgb:-'])
def diff(a,b):
    assert len(a)==len(b) and a
    return sum(abs(x-y)>5 for x,y in zip(a,b))/len(a)
expected=subprocess.check_output(['convert',str(profile/'data/SF_ORIGINAL/multiplayer/sf-expedition-ended.png'),'-filter','point','-resize','640x400!','-crop','640x100+0+0','+repage','-depth','8','rgb:-'])
assert diff(expected,pixels('monthly-03-loss-slide.png','640x100+0+0'))<.01,'original loss image was not rendered'
screens=['monthly-02-dismissed.png','monthly-03-loss-slide.png','monthly-04-statistics.png','monthly-05-main-menu.png']
for before,after in zip(screens,screens[1:]):
    assert diff(pixels(before),pixels(after))>.01,('loss state did not change',before,after)
assert diff(pixels('strategic-01-menu.png'),pixels('monthly-05-main-menu.png'))<.03,'loss did not return to native main menu'
(p/'monthly-loss-result.json').write_text(json.dumps({'natural_first_month_loss':'OBSERVED_WITH_PRE_POLICY_DEFAULT','original_slide_pixels':'PASS','loss_statistics_main_sequence':'PASS','exact_ending_label':'REQUIRES_RAW_SCREENSHOT_REVIEW','complete_campaign':'NOT_QUALIFIED'},indent=2))
PYLOSS
  echo 'native_loss_presentation_and_main_return=PASS' >> "$evidence/strategic-result.txt"
  exit 0
fi
step monthly-save-after
menus_save monthly-after
python3 - "$evidence" <<'PYMONTH'
import json,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def game(n):
    docs=list(yaml.safe_load_all((p/n).read_text()))
    state=next(d for d in docs if isinstance(d,dict) and 'bases' in d)
    header=next(d for d in docs if isinstance(d,dict) and 'time' in d)
    return dict(state, time=header['time'])
a,b=game('monthly-before.asav'),game('monthly-after.asav')
assert a['monthsPassed']==0 and b['monthsPassed']==1, 'expected exactly one natural month'
assert a['time']['month']==1 and b['time']['month']==2 and b['time']['day']==1
assert len(b['funds'])==len(a['funds'])+1
assert a['difficulty']==b['difficulty']==0, 'expected normal Beginner campaign'
assert b['end']==0 and not b.get('battleGame'), 'neutral strategic month must remain playable'
assert len(b['bases'])==1 and len(b['bases'][0]['soldiers'])==4
assert b['funds'][-1]>0
result={'natural_month_rollover':'PASS','report_dismiss_and_save':'PASS','months_passed':b['monthsPassed'],
 'time_before':a['time'],'time_after':b['time'],'funds_before':a['funds'],'funds_after':b['funds'],
 'incomes':b.get('incomes'),'maintenance':b.get('maintenance'),'expenditures':b.get('expenditures'),
 'ufos_observed':len(b.get('ufos',[])),'mission_sites_observed':len(b.get('missionSites',[])),
 'tactical_or_complete_campaign_acceptance':'NOT_QUALIFIED'}
(p/'monthly-result.json').write_text(json.dumps(result,indent=2))
print(json.dumps(result))
PYMONTH
echo 'natural_month_rollover=PASS' >> "$evidence/strategic-result.txt"
