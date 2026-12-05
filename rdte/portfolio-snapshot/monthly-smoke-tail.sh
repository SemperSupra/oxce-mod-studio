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
step monthly-save-after
menus_save monthly-after
python3 - "$evidence" <<'PYMONTH'
import json,pathlib,sys,yaml
p=pathlib.Path(sys.argv[1])
def game(n):
    return next(d for d in yaml.safe_load_all((p/n).read_text()) if isinstance(d,dict) and 'bases' in d)
a,b=game('monthly-before.asav'),game('monthly-after.asav')
assert a['monthsPassed']==0 and b['monthsPassed']==1, 'expected exactly one natural month'
assert a['time']['month']==1 and b['time']['month']==2 and b['time']['day']==1
assert len(b['funds'])==len(a['funds'])+1
assert b.get('ending',0)==0 and not b.get('battleGame'), 'neutral strategic month must remain playable'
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
