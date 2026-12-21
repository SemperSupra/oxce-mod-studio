import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { digest, openLocalZip } from '../portable-project.mjs';
import { portablePath, validateFiles, packZip, unpackZip, readText, crc32 } from '../portable-files.mjs';
const bytes = s => new TextEncoder().encode(s);
const unpack = async blob => unpackZip(new Uint8Array(await blob.arrayBuffer()));
test('ZIP round trip preserves text, Unicode names and opaque bytes', async () => {
  const files = [{path:'Folder/é.txt',bytes:bytes('hello\r\n')},
    {path:'assets/data.bin',bytes:Uint8Array.of(0,255,1,128)}];
  const result = await unpack(packZip(files));
  assert.deepEqual(result, [...files].sort((a,b) => a.path < b.path ? -1 : 1));
  assert.equal(readText(result[0].bytes), 'hello\r\n');
  assert.equal(readText(result[1].bytes), null);
  assert.equal(crc32(bytes('123456789')), 0xcbf43926);
});
test('unsafe and colliding paths are refused', () => {
  for (const path of ['../x','/x','a\\b','.git/config','.env.local','a/CON.txt','a/.ssh/x','x.pem','e\u0301.txt'])
    assert.throws(() => portablePath(path), undefined, path);
  for (const paths of [['a','a/b'],['A/x','a/y'],['x','X']])
    assert.throws(() => validateFiles(paths.map(path => ({path,bytes:bytes('x')}))));
});
test('damaged ZIP and changed bytes are refused', async () => {
  const packed = new Uint8Array(await packZip([{path:'a.txt',bytes:bytes('hello')}]).arrayBuffer());
  const corrupt = packed.slice(); corrupt[35] ^= 1;
  await assert.rejects(() => unpackZip(corrupt), /checksum/);
  await assert.rejects(() => unpackZip(packed.slice(0,-1)));
  const encrypted = packed.slice();
  const view = new DataView(encrypted.buffer);
  const central = 30 + 5 + 5; view.setUint16(central+8,0x801,true);
  await assert.rejects(() => unpackZip(encrypted), /Unsupported/);
});
test('deflated ZIP and local packer manifests are verified', async () => {
  const temp = await mkdtemp(join(tmpdir(),'portable-test-'));
  try {
    const compressed = join(temp,'compressed.zip');
    const make = "import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED); z.writestr('files/note.txt',b'hello'); z.writestr('manifest.json',sys.argv[2]); z.close()";
    const manifest = { format:'oxce-local-files/v1', files:[{path:'note.txt',size:5,sha256:await digest(bytes('hello'))}] };
    execFileSync('python3',['-c',make,compressed,JSON.stringify(manifest)]);
    const result = await openLocalZip(new Uint8Array(await readFile(compressed)));
    assert.equal(result[0].path,'note.txt'); assert.equal(readText(result[0].bytes),'hello');
    manifest.files[0].sha256 = '0'.repeat(64);
    execFileSync('python3',['-c',make,compressed,JSON.stringify(manifest)]);
    await assert.rejects(async () => openLocalZip(new Uint8Array(await readFile(compressed))), /integrity/);
    const bad = join(temp,'bad.zip');
    execFileSync('python3',['-c',"import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],'w'); z.writestr('../escape',b'x'); z.close()",bad]);
    await assert.rejects(async () => unpackZip(new Uint8Array(await readFile(bad))));
  } finally { await rm(temp,{recursive:true,force:true}); }
});
