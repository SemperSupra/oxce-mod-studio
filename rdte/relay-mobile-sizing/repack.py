"""Reverse the package's transport-only .bin URLs, preserving content hashes.
Reconstitute exact engine inputs and prove candidate package changes only host.
"""
import hashlib,json,os,shutil,sys
from pathlib import Path
seed=Path('seed/preview')
raw=Path('package-input')
raw.mkdir(exist_ok=False)
content=raw/'content';content.mkdir();(content/'objects').mkdir()
def read(path):return json.loads(path.read_text())
def emit(path,value):path.write_text(json.dumps(value,indent=2)+'\n')
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def same(path,digest):assert sha(path)==digest,(path,sha(path),digest)
same(seed/'release.json','5cc90c9f51879c869416d950070b49af1ce80982821b994b419d5b77aaa63abf')
same(seed/'content/game-build.json','515cf0113f5bea5a8d856cdebc548d8ada3a1438c3c4d90a40a1930b61a917e5')
def input_ref(entry):
    url=entry['url'];target='objects/'+entry['sha256']
    assert url==target+'.bin',url
    src=seed/'content'/url;dst=content/target
    if not dst.exists():os.link(src,dst)
    same(dst,entry['sha256']);entry['url']=target
for name in ['source-snapshot.json','game-build.json']:
    data=read(seed/'content'/name)
    for entry in data['files']:input_ref(entry)
    if 'pipelineReceipt' in data:input_ref(data['pipelineReceipt'])
    emit(content/name,data)
for name in ['stock','modlab']:
    src=seed/'engines'/name;dst=raw/name
    shutil.copytree(src,dst,copy_function=os.link)
    shutil.copyfile(dst/'source-manifest.json',dst/'runtime-engine.json')
    parts=list(dst.glob('*.tar.gz.parts/*.bin'));assert parts
    with (dst/'corresponding-source.tar.gz').open('wb') as out:
        for p in sorted(parts):
            with p.open('rb') as f:shutil.copyfileobj(f,out)
    manifest=read(dst/'runtime-engine.json')
    for item in manifest['files']:same(dst/item['path'],item['sha256'])
emit(Path('package.json.tmp'),dict(contentDirectory=str(content.resolve()),workspaceAdapterDirectory=str((seed/'workspace').resolve()),engineDirectories=[str((raw/n).resolve()) for n in ('stock','modlab')],outputDirectory=str(Path('candidate/preview').resolve())))
