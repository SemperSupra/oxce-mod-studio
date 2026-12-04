// OXCE ModStudio asset inspection R0. Read-only, host-neutral source observations.
// Native PCK subset: pinned OXCE 8.6.5 SurfaceSet::loadPck, 32-bit TAB only.
export const contract = Object.freeze({schemaVersion:1, evidenceClass:'SOURCE_ASSET_ONLY', engineAuthority:'NOT_RUN', operations:['capabilities','inventory','inspect'], limits:{files:4096, fileBytes:16*1024*1024, framePixels:65536, frames:65536}, writes:false});
const fail=(ok,msg)=>{if(!ok)throw Error(msg);};
export function safePath(path){
  fail(typeof path==='string' && path.length>0 && path.length<=512 && !/[\\:\x00-\x1f\x7f]/.test(path),'Invalid portable relative path');
  fail(path.split('/').every(s=>s && s!=='.' && s!=='..' && !/[. ]$/.test(s) && !/[<>"|?*]/.test(s) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)),'Unsafe path segment');
  return path;
}
export function kind(path){const p=path.toLowerCase(), n=p.split('/').at(-1); if(n==='palettes.dat')return 'PALETTE'; if(n==='loftemps.dat')return 'LOFT'; const formats={png:'PNG',pck:'PCK',tab:'TAB',wav:'WAV',cat:'CAT',map:'MAP',mcd:'MCD',rmp:'RMP',scr:'SCR',spk:'SPK',rul:'RULESET',yml:'YAML',yaml:'YAML',nam:'NAMES'},ext=p.split('.').at(-1); return Object.hasOwn(formats,ext)?formats[ext]:'OTHER';}
export function inventory(entries){
  fail(Array.isArray(entries)&&entries.length<=contract.limits.files,'Inventory file limit');
  const seen=new Set(), files=entries.map(e=>{const path=safePath(e.path), key=path.normalize('NFC').toLowerCase().normalize('NFC');fail(!seen.has(key),'Duplicate, case- or normalization-colliding path: '+path);seen.add(key);fail(Number.isSafeInteger(e.size)&&e.size>=0,'Invalid byte length');return {path,size:e.size,kind:kind(path),inspectable:e.size<=contract.limits.fileBytes};}).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  return {...contract,files,counts:files.reduce((o,e)=>(o[e.kind]=(o[e.kind]||0)+1,o),{})};
}
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const u32=(b,i)=>view(b).getUint32(i,true);
const ascii=(b,i,n)=>String.fromCharCode(...b.subarray(i,i+n));
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
function bounded(b){fail(b instanceof Uint8Array && b.length<=contract.limits.fileBytes,'Input byte limit');return b;}
export function palette(b,bank){bounded(b);fail(b.length===3870,'Expected five 774-byte RGB6 banks');fail(Number.isInteger(bank)&&bank>=0&&bank<5,'Invalid palette bank');const rgb=Array.from(b.subarray(bank*774,bank*774+768));fail(rgb.every(x=>x<=63),'RGB6 channel exceeds 63');return rgb.map(x=>Math.round(x*255/63));}
export function pckFrame(pck,tab,w,h,frame){
  bounded(pck);bounded(tab);fail(Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w*h<=contract.limits.framePixels,'Invalid explicit frame dimensions');
  fail(tab.length>=4&&tab.length%4===0&&tab.length/4<=contract.limits.frames&&u32(tab,0)===0,'Unsupported or invalid 32-bit TAB');
  const offsets=Array.from({length:tab.length/4},(_,i)=>u32(tab,i*4));fail(offsets.every((o,i)=>o<pck.length&&(i===0||o>offsets[i-1])),'Invalid TAB offsets');
  fail(Number.isInteger(frame)&&frame>=0&&frame<offsets.length,'Frame outside TAB');
  let i=offsets[frame],end=offsets[frame+1]??pck.length,pos=pck[i++]*w,done=false;
  const pixels=new Uint8Array(w*h);fail(pos<=pixels.length,'Initial row skip exceeds frame');
  while(i<end){const v=pck[i++];if(v===255){done=true;break;}if(v===254){fail(i<end&&pck[i]>0,'Invalid transparent run');pos+=pck[i++];}else{fail(pos<pixels.length,'Pixel outside frame');pixels[pos++]=v;}fail(pos<=pixels.length,'Decoded frame overflow');}
  fail(done&&i===end,'Missing terminator or TAB/frame span mismatch');return {width:w,height:h,frame,frames:offsets.length,opaque:pixels.reduce((n,x)=>n+(x!==0),0),pixels:Array.from(pixels)};
}
// Shared PCM parser, bounded analysis and exact selected-CAT extraction.
// Metrics are engineering observations, not perceptual loudness or hearing scores.
function wav(b){
  bounded(b);fail(b.length>=12&&ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WAVE'&&u32(b,4)+8===b.length,'Invalid RIFF/WAVE length');
  let fmt,data,byteRate,dataStart;
  for(let i=12;i<b.length;){
    fail(i+8<=b.length,'Truncated RIFF chunk header');
    const n=u32(b,i+4),start=i+8,end=start+n;
    fail(end+(n&1)<=b.length,'Truncated RIFF chunk or padding');
    const k=ascii(b,i,4);
    if(k==='fmt '){
      fail(!fmt&&n>=16,'Invalid fmt chunk');const v=view(b);
      fmt={format:v.getUint16(start,true),channels:v.getUint16(start+2,true),rate:u32(b,start+4),bits:v.getUint16(start+14,true),align:v.getUint16(start+12,true)};byteRate=u32(b,start+8);
    }
    if(k==='data'){fail(data===undefined,'Duplicate data chunk');data=n;dataStart=start;}
    i=end+(n&1);
  }
  fail(fmt&&fmt.format===1&&[8,16].includes(fmt.bits)&&fmt.channels>0&&fmt.rate>0&&fmt.align===fmt.channels*fmt.bits/8&&byteRate===fmt.rate*fmt.align&&data>0&&data%fmt.align===0,'Unsupported or invalid PCM');
  return {...fmt,frames:data/fmt.align,seconds:data/fmt.align/fmt.rate,dataStart};
}
function catalogSpans(b){
  bounded(b);fail(b.length>=8,'Short CAT');const first=u32(b,0);
  fail(first>=8&&first%8===0&&first<b.length&&first/8<=4096,'Invalid CAT table');
  const spans=[];
  for(let i=0;i<first/8;i++){
    const off=u32(b,i*8),len=u32(b,i*8+4),end=i+1<first/8?u32(b,(i+1)*8):b.length;
    fail(off>=first&&off<end&&end<=b.length,'Invalid CAT span');
    const start=off+1+b[off];fail(start<=end&&end-start===len,'Unsupported named WAV CAT layout');
    const bytes=b.subarray(start,end),meta=wav(bytes);
    spans.push({index:i,bytes,meta});
  }
  return spans;
}
const round=v=>Math.round(v*1e8)/1e8;
const db=v=>v>0?round(20*Math.log10(v)):null;
function audioMetrics(b,meta){
  fail(meta.channels<=8,'Audio analysis channel budget');
  const v=view(b),scale=meta.bits===16?32768:128,bins=Math.min(meta.frames,128);
  const channelMetrics=[],waveform=[];
  for(let c=0;c<meta.channels;c++){
    const buckets=Array.from({length:bins},()=>[1,-1]);
    let sum=0,squares=0,peak=0,fullScale=0,previous=0,step=0,first=0,last=0;
    for(let i=0;i<meta.frames;i++){
      const at=meta.dataStart+i*meta.align+c*(meta.bits/8);
      const n=meta.bits===16?v.getInt16(at,true):b[at]-128;
      const x=n/scale;
      if(i===0)first=x;else step=Math.max(step,Math.abs(x-previous));
      last=x;previous=x;sum+=x;squares+=x*x;peak=Math.max(peak,Math.abs(x));
      if(n===-scale||n===scale-1)fullScale++;
      const bucket=buckets[Math.floor(i*bins/meta.frames)];
      bucket[0]=Math.min(bucket[0],x);bucket[1]=Math.max(bucket[1],x);
    }
    const rms=Math.sqrt(squares/meta.frames),mean=sum/meta.frames;
    channelMetrics.push({channel:c,peak:round(peak),rms:round(rms),peakDbfs:db(peak),rmsDbfs:db(rms),
      mean:round(mean),first:round(first),last:round(last),maxAdjacentStep:round(step),fullScaleSamples:fullScale,silent:peak===0});
    waveform.push(buckets.map(([lo,hi])=>[round(lo),round(hi)]));
  }
  return {metrics:channelMetrics,waveform,measurement:'per-channel digital PCM; dBFS, not LUFS or listening acceptance'};
}
function publicWav(meta){const {dataStart,...publicFields}=meta;return publicFields;}
async function audioResult(bytes,meta,index){
  return {...publicWav(meta),index,clipSha256:await hash(bytes),...audioMetrics(bytes,meta)};
}
export async function selectedAudio(source,format,index=0,expectedSourceSha256){
  bounded(source);fail(expectedSourceSha256===await hash(source),'Audio source changed; inspect again');
  let clip,meta;
  if(format==='WAV'){fail(index===0,'WAV has one clip');clip=source;meta=wav(clip);}
  else if(format==='CAT'){
    const spans=catalogSpans(source);selectedIndex(index,spans.length,'CAT record');
    ({bytes:clip,meta}=spans[index]);
  }else throw Error('Unsupported audio preview format');
  return {bytes:clip.slice(),detail:await audioResult(clip,meta,index)};
}
// Read-only stock-format observations; not VFS or patched effective data.
// Coordinates follow the pinned stock MAP/RMP loader: file rows are y/x,
// and file level zero is the highest local z. MCD is a packed 62-byte record.
function mapHeader(b){
  bounded(b);
  fail(b.length>=3&&[b[0],b[1],b[2]].every(n=>n>0&&n<=127)&&b.length===3+4*b[0]*b[1]*b[2],
    'Invalid MAP length or stock dimension profile');
  return {height:b[0],width:b[1],levels:b[2],cells:(b.length-3)/4};
}
function selectedIndex(n,count,label){fail(Number.isInteger(n)&&n>=0&&n<count,label+' outside range');return n;}
function mapLevel(b,z=0){
  const m=mapHeader(b);selectedIndex(z,m.levels,'MAP level');
  const start=3+4*(m.levels-1-z)*m.width*m.height;
  const tileParts=Array.from(b.subarray(start,start+4*m.width*m.height));
  const nonzeroParts=[0,0,0,0];
  for(let i=0;i<tileParts.length;i++)if(tileParts[i])nonzeroParts[i%4]++;
  return {...m,level:z,fileLevel:m.levels-1-z,partOrder:['floor','westWall','northWall','object'],
    tileParts,nonzeroParts,note:'Raw terrain indices before ordered dataset resolution, 0 means no part; effective terrain resolution NOT_RUN.'};
}
function mcdRecord(b,index=0){
  bounded(b);fail(b.length>0&&b.length%62===0,'Invalid MCD record length');
  const records=b.length/62;selectedIndex(index,records,'MCD record');
  const a=b.subarray(index*62,(index+1)*62),v=view(a);
  return {records,recordBytes:62,index,frames:Array.from(a.subarray(0,8)),loftIds:Array.from(a.subarray(8,20)),
    scanG:v.getUint16(20,true),flags:{ufoDoor:a[30],stopLOS:a[31],noFloor:a[32],bigWall:a[33],gravlift:a[34],door:a[35],blockFire:a[36],blockSmoke:a[37],xcomBase:a[60]},
    tu:{walk:a[39],slide:a[40],fly:a[41]},armor:a[42],heBlock:a[43],dieMcd:a[44],flammable:a[45],altMcd:a[46],
    terrainLevel:v.getInt8(48),pixelLevel:a[49],lightBlock:a[51],footstep:a[52],tileType:a[53],
    heType:a[54],heStrength:a[55],smokeBlockage:a[56],fuel:a[57],lightSource:a[58],targetType:a[59],
    rawBytes:Array.from(a),note:'Raw MCD fields before MCDPatch and engine resource resolution; indices are not proof of valid references.'};
}
function rmpRecord(b,index=0,m=null){
  bounded(b);fail(b.length>0&&b.length%24===0,'Invalid RMP record length');
  const records=b.length/24;selectedIndex(index,records,'RMP record');
  const a=b.subarray(index*24,(index+1)*24);
  const x=a[1],y=a[0],fileZ=a[2];
  const inMapBounds=m?x<m.width&&y<m.height&&fileZ<m.levels:null;
  const special={251:'west',252:'south',253:'east',254:'north',255:'unused'};
  const links=Array.from({length:5},(_,i)=>{
    const at=4+3*i,raw=a[at];
    return {slot:i,raw,kind:raw<=250?'local':special[raw],localIndex:raw<=250?raw:null,
      withinFile:raw<=250?raw<records:null,distanceByte:a[at+1],thirdByte:a[at+2]};
  });
  return {records,recordBytes:24,index,x,y,fileZ,localZ:inMapBounds?m.levels-1-fileZ:null,inMapBounds,
    type:a[19],rank:a[20],flags:a[21],reserved:a[22],priority:a[23],links,rawBytes:Array.from(a),
    note:'Raw route node and link slots; cross-block routing and effective node culling NOT_RUN.'};
}
const assetKey=p=>p.normalize('NFC').toLowerCase().normalize('NFC');
export async function inspect(catalog,read,request){
  const path=safePath(request.path),entry=catalog.files.find(e=>e.path===path);fail(entry&&entry.inspectable,'Asset absent or too large');
  const get=async e=>{const b=bounded(await read(e.path));fail(b.length===e.size,'Asset size changed; refresh inventory');return b;};
  const b=await get(entry),sourceSha256=await hash(b), result={schemaVersion:1,evidenceClass:contract.evidenceClass,engineAuthority:contract.engineAuthority,path,kind:entry.kind,size:b.length,sourceSha256};
  const r=request;let detail={note:'Inventory only; format-specific inspection not implemented.'};
  if(entry.kind==='PNG'){fail(b.length>=33&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v)&&ascii(b,12,4)==='IHDR','Invalid PNG header');let width=view(b).getUint32(16),height=view(b).getUint32(20);fail(width>0&&height>0&&width*height<=16777216,'PNG pixel budget');detail={width,height,bitDepth:b[24],colorType:b[25],indexed:b[25]===3};}
  else if(entry.kind==='PALETTE'){detail={bank:r.bank??0,banks:5,rgb:palette(b,r.bank??0)};}
  else if(entry.kind==='PCK'){const tab=catalog.files.find(e=>e.path.toLowerCase()===path.replace(/\.pck$/i,'.tab').toLowerCase());if(!tab)detail={note:'No matching TAB; legacy SPK or other PCK layout requires a separate profile.'};else {fail(tab.inspectable,'TAB byte limit');const t=await get(tab);detail={...pckFrame(b,t,r.width,r.height,r.frame??0),tabPath:tab.path,tabSha256:await hash(t),profile:'explicit dimensions / 32-bit TAB'};}}
  else if(entry.kind==='WAV')detail=await audioResult(b,wav(b),0);
  else if(entry.kind==='CAT'){
    const spans=catalogSpans(b),index=selectedIndex(r.frame??0,spans.length,'CAT record'),selected=spans[index];
    detail={records:spans.map(s=>({index:s.index,...publicWav(s.meta)})),selected:await audioResult(selected.bytes,selected.meta,index)};
  }
  else if(entry.kind==='LOFT'){fail(b.length>0&&b.length%32===0,'Invalid LOFT length');let index=r.frame??0;fail(Number.isInteger(index)&&index>=0&&index<b.length/32,'LOFT template outside range');detail={templates:b.length/32,index,width:16,height:16,pixels:Array.from({length:256},(_,i)=>(view(b).getUint16(index*32+Math.floor(i/16)*2,true)>>(i%16))&1),note:'Raw bit order; not effective engine geometry.'};}
  else if(entry.kind==='MAP')detail=mapLevel(b,r.frame??0);
  else if(entry.kind==='MCD')detail=mcdRecord(b,r.frame??0);
  else if(entry.kind==='RMP'){
    // A conventional sibling MAP is a source pairing candidate, not an engine VFS winner.
    const expected=path.replace(/(^|\/)ROUTES\/([^/]+)\.rmp$/i,'$1MAPS/$2.MAP');
    const map=expected===path?null:catalog.files.find(e=>e.kind==='MAP'&&assetKey(e.path)===assetKey(expected));
    let m=null, mapEvidence=null;
    if(map&&map.inspectable){
      const mb=await get(map);m=mapHeader(mb);
      mapEvidence={path:map.path,sha256:await hash(mb),width:m.width,height:m.height,levels:m.levels,pairing:'conventional-sibling-only'};
    }
    detail={...rmpRecord(b,r.frame??0,m),map:mapEvidence};
  }
  else if(entry.kind==='SCR'&&b.length===64000)detail={width:320,height:200,pixels:Array.from(b),note:'Raw 320x200 SCR profile inferred from byte length; not an engine load.'};
  return {...result,detail};
}
