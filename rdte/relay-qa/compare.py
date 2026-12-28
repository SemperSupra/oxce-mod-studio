from pathlib import Path
import yaml,hashlib
def battle(path):
 h,g=yaml.load_all(path.read_bytes(),Loader=yaml.CSafeLoader)
 assert h['version']=='Extended 8.6.5' and h['mods']==['signal-frontier ver: 0.1.0']
 b=g['battleGame'];b.pop('animFrame',None);return b
root=Path('rdte/relay-qa/Landing');ref=Path('fresh6/campaign-opening')
checks={f'check{i}.sav':j for i,j in enumerate([6,8,10,12],4)}
checks.update({f't{i}.sav':j for i,j in enumerate([19,29,42,51,61,70,77,82,87],1)})
for i,j in enumerate([21,31,45,54,64,72,79,84],1):
 hits=list(root.glob(f'advance{i}-*.sav'));assert len(hits)==1,(i,hits)
 checks[hits[0].name]=j
for name,n in checks.items():
 a=battle(root/name);b=battle(next(ref.glob('%03d-*.sav'%n)))
 assert a==b,(name,n,[k for k in set(a)|set(b) if a.get(k)!=b.get(k)])
 print(name,n,'MATCH')
assert len(checks)==21
print('21/21 stock battle states matched')
assert hashlib.sha256((root/'new.sav').read_bytes()).hexdigest()=='828882590ba70851c65e004bba3e395b0a3c0c89c93c9cb80d5fe6dd523675f1'
