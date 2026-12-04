import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {inventory,inspect,palette,pckFrame,safePath,kind}=await import(process.env.ASSET_INSPECTOR_CORE?pathToFileURL(process.env.ASSET_INSPECTOR_CORE).href:'./core.mjs');
const bytes=(...b)=>Uint8Array.from(b);
const tab=bytes(0,0,0,0,6,0,0,0);
const pck=bytes(0,1,254,2,2,255,1,3,255);
test('native subset: two exact frames, transparent runs, omitted suffix',()=>{assert.deepEqual(pckFrame(pck,tab,2,2,0).pixels,[1,0,0,2]);assert.deepEqual(pckFrame(pck,tab,2,2,1).pixels,[0,0,3,0]);});
test('PCK malformed spans and dimensions refuse',()=>{for(const t of [bytes(1,0,0,0),bytes(0,0,0,0,0,0,0,0),bytes(0,0,0,0,99,0,0,0)])assert.throws(()=>pckFrame(pck,t,2,2,0));assert.throws(()=>pckFrame(bytes(0,254,5,255),bytes(0,0,0,0),2,2,0));assert.throws(()=>pckFrame(bytes(0,1),bytes(0,0,0,0),2,2,0));assert.throws(()=>pckFrame(pck,tab,0,2,0));assert.throws(()=>pckFrame(pck,tab,2,2,2));});
test('inventory rejects traversal, collision, nonportable paths',()=>{for(const p of ['../asset','/absolute','a\\b','a//b','a/CON.png','a/..','bad.','x:stream','a\0b'])assert.throws(()=>safePath(p));assert.throws(()=>inventory([{path:'A.PCK',size:1},{path:'a.pck',size:1}]));});
test('palette exact bank and RGB6 contract',()=>{const p=new Uint8Array(3870);p[774]=63;assert.equal(palette(p,1)[0],255);assert.equal(palette(p,0)[0],0);assert.throws(()=>palette(p,5));p[0]=64;assert.throws(()=>palette(p,0));assert.throws(()=>palette(p.slice(1),0));});
test('inventory sorted, size metadata not authority',()=>{const inv=inventory([{path:'b.PCK',size:1},{path:'a.png',size:17000000}]);assert.equal(inv.files[0].inspectable,false);assert.equal(inv.engineAuthority,'NOT_RUN');assert.equal(inv.writes,false);});
test('inspection exact identities, pair lookup and changed size rejection',async()=>{const cat=inventory([{path:'UNIT.PCK',size:pck.length},{path:'unit.tab',size:tab.length}]);const read=async n=>n.toLowerCase().endsWith('.pck')?pck:tab;const r=await inspect(cat,read,{path:'UNIT.PCK',width:2,height:2,frame:1});assert.equal(r.detail.tabPath,'unit.tab');assert.match(r.sourceSha256,/^[a-f0-9]{64}$/);assert.equal(r.detail.opaque,1);await assert.rejects(inspect(cat,async()=>bytes(0),{path:'UNIT.PCK'}));await assert.rejects(inspect(cat,read,{path:'../other'}));});
test('no TAB is explicitly unsupported; raw geometry is not effective geometry',async()=>{const a=bytes(0,255);const c=inventory([{path:'x.pck',size:2}]);assert.match((await inspect(c,async()=>a,{path:'x.pck'})).detail.note,/No matching TAB/);const loft=new Uint8Array(32);loft[0]=1;const l=await inspect(inventory([{path:'LOFTEMPS.DAT',size:32}]),async()=>loft,{path:'LOFTEMPS.DAT'});assert.equal(l.detail.pixels[0],1);assert.match(l.detail.note,/not effective/);});
test('format bounds: corrupted map, CAT, WAV, PNG refused',async()=>{for(const [path,b] of [['a.map',bytes(1,2,1)],['a.cat',bytes(0,0,0,0,0,0,0,0)],['a.wav',bytes(0)],['a.png',bytes(0)]])await assert.rejects(inspect(inventory([{path,size:b.length}]),async()=>b,{path}));});

function pcm({pad=true,trailing=0,byteRate=8000}={}){
  const b=new Uint8Array(47+(pad?1:0)+trailing),v=new DataView(b.buffer),str=(i,s)=>b.set(new TextEncoder().encode(s),i);
  str(0,'RIFF');v.setUint32(4,b.length-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,byteRate,true);v.setUint16(32,1,true);v.setUint16(34,8,true);str(36,'data');v.setUint32(40,3,true);b.set([0,127,255],44);return b;
}
const inspectWav=b=>inspect(inventory([{path:'fixture.wav',size:b.length}]),async()=>b,{path:'fixture.wav'});
test('R1 NFC-equivalent asset names refuse without rewriting names',()=>{assert.throws(()=>inventory([{path:'caf\u00e9.PNG',size:1},{path:'cafe\u0301.png',size:1}]),/colliding/);assert.equal(inventory([{path:'cafe\u0301.png',size:1}]).files[0].path,'cafe\u0301.png');});
test('R1 inherited object keys are not asset kinds',()=>{for(const n of ['a.constructor','a.__proto__']){assert.equal(kind(n),'OTHER');assert.deepEqual(inventory([{path:n,size:0}]).counts,{OTHER:1});}});
test('R1 valid padded odd PCM is accepted',async()=>{const r=await inspectWav(pcm());assert.equal(r.detail.frames,3);assert.equal(r.detail.rate,8000);});
test('R1 missing odd-chunk pad refuses',async()=>{await assert.rejects(inspectWav(pcm({pad:false})),/padding/);});
test('R1 incomplete trailing chunk header refuses',async()=>{await assert.rejects(inspectWav(pcm({trailing:1})),/chunk header/);});
test('R1 inconsistent PCM byte rate refuses',async()=>{await assert.rejects(inspectWav(pcm({byteRate:7999})),/invalid PCM/);});


const singleAsset=(path,b,frame=0)=>inspect(inventory([{path,size:b.length}]),async()=>b,{path,frame});
test('R2 MAP file order and lower/upper z orientation',async()=>{
  const b=bytes(1,2,2, 1,2,3,4, 5,6,7,8, 9,0,0,0, 0,10,0,11);
  const low=(await singleAsset('a.map',b,0)).detail,high=(await singleAsset('a.map',b,1)).detail;
  assert.deepEqual(low.tileParts,[9,0,0,0,0,10,0,11]);
  assert.deepEqual(low.nonzeroParts,[1,1,0,1]);assert.equal(low.fileLevel,1);
  assert.deepEqual(high.tileParts,[1,2,3,4,5,6,7,8]);assert.equal(high.fileLevel,0);
});
test('R2 MAP refuses out-of-range logical layer',async()=>{
  const b=bytes(1,1,1,1,2,3,4);
  await assert.rejects(singleAsset('a.map',b,1),/MAP level/);
});
test('R2 MCD exact selected bytes, unsigned indices and signed terrain level',async()=>{
  const b=new Uint8Array(124),a=b.subarray(62);for(let i=0;i<62;i++)a[i]=i;
  a[20]=0x34;a[21]=0x12;a[48]=249;
  const d=(await singleAsset('a.mcd',b,1)).detail;
  assert.deepEqual(d.frames,[0,1,2,3,4,5,6,7]);assert.deepEqual(d.loftIds,Array.from({length:12},(_,i)=>i+8));
  assert.equal(d.scanG,0x1234);assert.equal(d.terrainLevel,-7);assert.equal(d.armor,42);
  assert.deepEqual(d.tu,{walk:39,slide:40,fly:41});assert.deepEqual(d.rawBytes,Array.from(a));
  await assert.rejects(singleAsset('a.mcd',b,2),/MCD record/);
});
test('R2 RMP raw node, links and conventional sibling MAP pairing',async()=>{
  const map=bytes(2,2,2,...Array(32).fill(0));
  const rmp=new Uint8Array(48);rmp.set([1,0,0,7,1,9,8,250,6,5,254,0,0,251,0,0,255,0,0,3,4,5,6,7]);
  const names={'x/MAPS/ROOM.MAP':map,'x/ROUTES/room.rmp':rmp};
  const d=(await inspect(inventory(Object.entries(names).map(([path,b])=>({path,size:b.length}))),async p=>names[p],{path:'x/ROUTES/room.rmp',frame:0})).detail;
  assert.deepEqual([d.x,d.y,d.fileZ,d.localZ,d.inMapBounds],[0,1,0,1,true]);
  assert.equal(d.map.path,'x/MAPS/ROOM.MAP');assert.match(d.map.sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(d.links.map(l=>[l.kind,l.withinFile]),[['local',true],['local',false],['north',null],['west',null],['unused',null]]);
  assert.equal(d.links[0].distanceByte,9);assert.equal(d.links[0].thirdByte,8);assert.equal(d.priority,7);
});
test('R2 RMP without MAP does not invent bounds or z coordinate',async()=>{
  const b=new Uint8Array(24);b[0]=255;
  const d=(await singleAsset('unpaired.rmp',b)).detail;
  assert.equal(d.map,null);assert.equal(d.inMapBounds,null);assert.equal(d.localZ,null);
  await assert.rejects(singleAsset('unpaired.rmp',b,1),/RMP record/);
});

function pcm16(samples,channels=1){
  const b=new Uint8Array(44+samples.length*2),v=new DataView(b.buffer),str=(i,s)=>b.set(new TextEncoder().encode(s),i);
  str(0,'RIFF');v.setUint32(4,b.length-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,8000,true);v.setUint32(28,8000*channels*2,true);v.setUint16(32,channels*2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,samples.length*2,true);samples.forEach((s,i)=>v.setInt16(44+2*i,s,true));return b;
}
function catFixture(wavs){
  const first=wavs.length*8,b=new Uint8Array(first+wavs.reduce((n,w)=>n+2+w.length,0)),v=new DataView(b.buffer);
  let off=first;wavs.forEach((w,i)=>{v.setUint32(i*8,off,true);v.setUint32(i*8+4,w.length,true);b.set([1,65+i],off);b.set(w,off+2);off+=2+w.length;});return b;
}
test('R3 exact unsigned PCM8 signal, rails and end discontinuity',async()=>{
  const d=(await inspectWav(pcm())).detail.signal;assert.equal(d.sampleCount,3);assert.equal(d.railSamples,2);assert.equal(d.peak,1);assert.equal(d.zeroSamples,0);assert.equal(d.rms,Math.round(Math.sqrt((1+1/16384+16129/16384)/3)*1e6)/1e6);assert.ok(d.reviewCues.includes('BOUNDARY_DISCONTINUITY_REVIEW'));assert.equal(d.perceptualCritique,'NOT_RUN');
});
test('R3 exact signed stereo PCM and per-channel DC cancellation',async()=>{
  const d=(await inspectWav(pcm16([0,0,16384,-16384,16384,-16384,0,0],2))).detail.signal;
  assert.equal(d.dc,0);assert.equal(d.channels[0].dc,0.25);assert.equal(d.channels[1].dc,-0.25);assert.equal(d.peak,0.5);assert.equal(d.rms,0.353553);assert.equal(d.leadingZeroFrames,1);assert.equal(d.trailingZeroFrames,1);assert.equal(d.longestZeroFrames,1);assert.deepEqual(d.reviewCues,['DC_OFFSET_REVIEW']);
});
test('R3 exact silent PCM has no invented finite dBFS',async()=>{
  const d=(await inspectWav(pcm16([0,0,0,0]))).detail.signal;assert.equal(d.peakDbFS,null);assert.equal(d.rmsDbFS,null);assert.equal(d.zeroSamples,4);assert.equal(d.longestZeroFrames,4);assert.deepEqual(d.reviewCues,['DIGITAL_SILENCE']);
});
test('R3 CAT selected source sample and all-record metrics, bounds and bytes',async()=>{
  const wavs=[pcm16([0,0,0]),pcm16([-32768,32767,0])],cat=catFixture(wavs);
  const d=(await singleAsset('test.cat',cat,1)).detail;assert.equal(d.selected,1);assert.equal(d.records[0].signal.zeroSamples,3);assert.equal(d.records[1].signal.railSamples,2);
  const {catWavBytes}=await import('./audio.mjs');assert.deepEqual(catWavBytes(cat,1),wavs[1]);await assert.rejects(singleAsset('test.cat',cat,2),/CAT record outside/);assert.throws(()=>catWavBytes(cat,-1),/CAT record outside/);
  const broken=cat.slice();broken[12]++;await assert.rejects(singleAsset('test.cat',broken,0),/CAT layout/);
});
