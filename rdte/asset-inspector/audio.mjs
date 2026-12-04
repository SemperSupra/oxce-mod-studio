// Original read-only PCM inspection, shared by browser and Node.
// Digital signal observations only: no LUFS, listening, game playback or quality verdict.
const require=(ok,msg)=>{if(!ok)throw Error(msg);};
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const u32=(b,i)=>view(b).getUint32(i,true);
const ascii=(b,i,n)=>String.fromCharCode(...b.subarray(i,i+n));
const round=v=>Math.round(v*1e6)/1e6;
const db=v=>v===0?null:round(20*Math.log10(v));
export function inspectPCM(b){
  require(b instanceof Uint8Array&&b.length<=16*1024*1024,'PCM byte budget');
  require(b.length>=12&&ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WAVE'&&u32(b,4)+8===b.length,'Invalid RIFF/WAVE length');
  let fmt,data,byteRate;
  for(let i=12;i<b.length;){
    require(i+8<=b.length,'Truncated RIFF chunk header');
    const n=u32(b,i+4),start=i+8,end=start+n;
    require(end+(n&1)<=b.length,'Truncated RIFF chunk or padding');
    const k=ascii(b,i,4);
    if(k==='fmt '){
      require(!fmt&&n>=16,'Invalid fmt chunk');const v=view(b);
      fmt={format:v.getUint16(start,true),channels:v.getUint16(start+2,true),rate:u32(b,start+4),bits:v.getUint16(start+14,true),align:v.getUint16(start+12,true)};
      byteRate=u32(b,start+8);
    }
    if(k==='data'){require(data===undefined,'Duplicate data chunk');data={start,length:n};}
    i=end+(n&1);
  }
  require(fmt&&fmt.format===1&&[8,16].includes(fmt.bits)&&fmt.channels>0&&fmt.rate>0&&fmt.align===fmt.channels*fmt.bits/8&&byteRate===fmt.rate*fmt.align&&data&&data.length>0&&data.length%fmt.align===0,'Unsupported or invalid PCM');
  const frames=data.length/fmt.align,sampleCount=frames*fmt.channels,step=fmt.bits/8,scale=fmt.bits===8?128:32768,v=view(b);
  let railSamples=0,zeroSamples=0,peak=0,sum=0,energy=0,leadingZeroFrames=0,trailingZeroFrames=0,zeroRun=0,longestZeroFrames=0,firstPeak=0,lastPeak=0;
  // Limit per-channel output, not admission. Total scanning remains bounded by file bytes.
  const channels=fmt.channels<=32?Array.from({length:fmt.channels},()=>({peak:0,sum:0,energy:0,railSamples:0,zeroSamples:0})):null;
  for(let f=0,at=data.start;f<frames;f++){
    let framePeak=0;
    for(let c=0;c<fmt.channels;c++,at+=step){
      const raw=step===1?b[at]-128:v.getInt16(at,true),x=raw/scale,a=Math.abs(x),rail=raw===-scale||raw===scale-1;
      peak=Math.max(peak,a);framePeak=Math.max(framePeak,a);sum+=x;energy+=x*x;
      railSamples+=Number(rail);zeroSamples+=Number(raw===0);
      if(channels){const q=channels[c];q.peak=Math.max(q.peak,a);q.sum+=x;q.energy+=x*x;q.railSamples+=Number(rail);q.zeroSamples+=Number(raw===0);}
    }
    if(f===0)firstPeak=framePeak;if(f===frames-1)lastPeak=framePeak;
    if(framePeak===0){if(f===leadingZeroFrames)leadingZeroFrames++;zeroRun++;longestZeroFrames=Math.max(longestZeroFrames,zeroRun);}
    else zeroRun=0;
    trailingZeroFrames=zeroRun;
  }
  const rms=Math.sqrt(energy/sampleCount),dc=sum/sampleCount,reviewCues=[];
  if(zeroSamples===sampleCount)reviewCues.push('DIGITAL_SILENCE');
  if(railSamples)reviewCues.push('FULL_SCALE_RAIL_SAMPLES');
  if(Math.abs(dc)>=0.02||(channels&&channels.some(q=>Math.abs(q.sum/frames)>=0.02)))reviewCues.push('DC_OFFSET_REVIEW');
  if(Math.max(firstPeak,lastPeak)>=0.05)reviewCues.push('BOUNDARY_DISCONTINUITY_REVIEW');
  return {...fmt,frames,seconds:frames/fmt.rate,signal:{
    measurement:'PCM_DIGITAL_SOURCE_ONLY',sampleCount,peak:round(peak),peakDbFS:db(peak),rms:round(rms),rmsDbFS:db(rms),dc:round(dc),railSamples,zeroSamples,
    leadingZeroFrames,trailingZeroFrames,longestZeroFrames,firstPeak:round(firstPeak),lastPeak:round(lastPeak),
    channels:channels?channels.map((q,index)=>({index,peak:round(q.peak),rms:round(Math.sqrt(q.energy/frames)),dc:round(q.sum/frames),railSamples:q.railSamples,zeroSamples:q.zeroSamples})):null,
    reviewCues,perceptualCritique:'NOT_RUN',enginePlayback:'NOT_RUN'
  }};
}
function catEntries(b){
  require(b instanceof Uint8Array&&b.length<=16*1024*1024&&b.length>=8,'Short or oversized CAT');
  const first=u32(b,0);require(first>=8&&first%8===0&&first<b.length&&first/8<=4096,'Invalid CAT table');
  const records=[];
  for(let i=0;i<first/8;i++){
    const off=u32(b,i*8),len=u32(b,i*8+4),end=i+1<first/8?u32(b,(i+1)*8):b.length;
    require(off>=first&&off<end&&end<=b.length,'Invalid CAT span');
    const start=off+1+b[off];require(start<=end&&end-start===len,'Unsupported named WAV CAT layout');
    records.push({index:i,start,end});
  }
  return records;
}
export function inspectCAT(b,index=0){
  const entries=catEntries(b);
  require(Number.isInteger(index)&&index>=0&&index<entries.length,'CAT record outside range');
  return {selected:index,records:entries.map(e=>({index:e.index,...inspectPCM(b.subarray(e.start,e.end))}))};
}
export function catWavBytes(b,index){
  const entries=catEntries(b);
  require(Number.isInteger(index)&&index>=0&&index<entries.length,'CAT record outside range');
  const e=entries[index],bytes=b.subarray(e.start,e.end);inspectPCM(bytes);return bytes;
}
