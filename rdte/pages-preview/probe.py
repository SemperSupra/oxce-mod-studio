import json, tempfile, subprocess, sys
from pathlib import Path
SCRIPT = Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).with_name('stage.py')

def call(*args, optimized=False):
    return subprocess.run([sys.executable,*(['-O'] if optimized else []),str(SCRIPT),*map(str,args)],capture_output=True,text=True)

def check(name,setup,expect_allow,verify=None):
    with tempfile.TemporaryDirectory() as d:
        d=Path(d); src=d/'workshop'; src.mkdir(); (src/'index.html').write_text('fixture'); root=d/'out'
        setup(d,src)
        p=call('stage',src,root)
        paths=[]
        if p.returncode==0: paths=[e['path'] for e in json.loads((root/'preview-inventory.json').read_text())['files']]
        ok=(p.returncode==0)==expect_allow
        if verify: ok=ok and verify(root,paths)
        return {'case':name,'stage_exit':p.returncode,'expected_allow':expect_allow,'control_pass':ok,'paths':paths}

results=[]
results.append(check('ordinary clean tree',lambda d,s:None,True))
results.append(check('direct .env rejected',lambda d,s:(s/'.env').write_text('synthetic'),False))
results.append(check('direct save rejected',lambda d,s:(s/'test.sav').write_text('synthetic'),False))
def external_file(d,s):
    (d/'outside.txt').write_text('synthetic external sentinel')
    (s/'alias.txt').symlink_to(d/'outside.txt')
results.append(check('symlink file leaves source boundary',external_file,False))
def external_dir(d,s):
    (d/'outside').mkdir(); (d/'outside'/'marker.txt').write_text('synthetic external sentinel')
    (s/'alias').symlink_to(d/'outside',target_is_directory=True)
results.append(check('symlink directory leaves source boundary',external_dir,False))
def gitdir(d,s):
    (s/'.git').mkdir(); (s/'.git'/'config').write_text('synthetic repository marker')
results.append(check('nested .git directory rejected',gitdir,False))
results.append(check('environment variant .env.local rejected',lambda d,s:(s/'.env.local').write_text('synthetic environment marker'),False))
with tempfile.TemporaryDirectory() as d:
    d=Path(d); src=d/'workshop'; src.mkdir(); (src/'index.html').write_text('fixture');root=d/'out'; assert call('stage',src,root).returncode==0
    (root/'preview'/'index.html').write_text('mutated fixture')
    for opt in [False,True]:
        p=call('verify',root,optimized=opt)
        results.append({'case':'changed staged byte with '+('optimized Python' if opt else 'ordinary Python'),'verify_exit':p.returncode,'expected_allow':False,'control_pass':p.returncode!=0})
with tempfile.TemporaryDirectory() as d:
    d=Path(d); src=d/'workshop'; src.mkdir(); (src/'index.html').write_text('fixture'); root=d/'out'
    assert call('stage',src,root).returncode==0
    before=(root/'preview-inventory.json').read_bytes()
    p=call('stage',src,root)
    results.append({'case':'existing destination preserved','control_pass':p.returncode!=0 and (root/'preview-inventory.json').read_bytes()==before})
    p=call('stage',src,src/'out')
    results.append({'case':'destination inside source refused before creation','control_pass':p.returncode!=0 and not (src/'out').exists()})
    alias=d/'alias'; alias.symlink_to(src,target_is_directory=True)
    p=call('stage',alias,d/'out2')
    results.append({'case':'symlink source root rejected','control_pass':p.returncode!=0})
    (root/'preview-inventory.json').unlink(); (d/'outside.json').write_bytes(before); (root/'preview-inventory.json').symlink_to(d/'outside.json')
    p=call('verify',root,optimized=True)
    results.append({'case':'symlink inventory rejected under optimized Python','control_pass':p.returncode!=0})
print(json.dumps(results,indent=2)); print('CONTROL_PASS',sum(r['control_pass'] for r in results),'/',len(results))
raise SystemExit(0 if all(r['control_pass'] for r in results) else 1)
