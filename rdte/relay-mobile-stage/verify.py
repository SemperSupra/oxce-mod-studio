"""Fail if source/game/runtime/adapter identity differs or an unrelated file changes."""
import hashlib,json
from pathlib import Path
base=Path('seed/preview');cand=Path('candidate/preview')
def read(p):return json.loads(p.read_text())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def by_url(p):return {e['url']:e for e in read(p/'precache.json')['files']}
a,b=by_url(base),by_url(cand)
assert a.keys()==b.keys(),(a.keys()-b.keys(),b.keys()-a.keys())
changed={k for k in a if a[k]!=b[k]}
assert {'app.mjs','styles.css'} <= changed <= {'app.mjs','styles.css','cedar-delivery.json','release.json'},changed
for root,items in [(base,a),(cand,b)]:
    for p,item in items.items():
        path=root/p;assert path.stat().st_size==item['size'] and sha(path)==item['sha256'],p
baseline,candidate=read(base/'release.json'),read(cand/'release.json')
assert {k:v for k,v in baseline.items() if k!='cedar'}=={k:v for k,v in candidate.items() if k!='cedar'}
assert baseline['gameBuild']['sha256']==candidate['gameBuild']['sha256']=='515cf0113f5bea5a8d856cdebc548d8ada3a1438c3c4d90a40a1930b61a917e5'
report={'changed':sorted(changed),'unchangedCount':len(a)-len(changed),'baselineReleaseSha256':sha(base/'release.json'),'candidateReleaseSha256':sha(cand/'release.json'),'gameBuild':candidate['gameBuild'],'stock':candidate['engines'][0],'baselinePrecacheRelease':read(base/'precache.json')['release'],'candidatePrecacheRelease':read(cand/'precache.json')['release']}
Path('package-comparison.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
