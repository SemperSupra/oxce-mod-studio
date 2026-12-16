/* Qualification tap only: the original audible connection is preserved. */
import {writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

export async function installAudioCapture(page){
 await page.addInitScript(()=>{
  globalThis.__sound={polls:0,nonzero:0,peak:0};
  globalThis.__pcm={sampleRate:0,frames:0,chunks:[],enabled:false};
  const original=AudioNode.prototype.connect,tapped=new WeakSet();
  AudioNode.prototype.connect=function(destination,...args){
   const result=original.call(this,destination,...args);
   if(destination!==this.context.destination||tapped.has(this))return result;
   tapped.add(this);
   const analyser=this.context.createAnalyser();analyser.fftSize=2048;
   const mute=this.context.createGain();mute.gain.value=0;
   original.call(this,analyser);original.call(analyser,mute);original.call(mute,this.context.destination);
   const values=new Float32Array(2048);
   setInterval(()=>{analyser.getFloatTimeDomainData(values);__sound.polls++;
    for(const x of values){__sound.peak=Math.max(__sound.peak,Math.abs(x));if(Math.abs(x)>0.00001)__sound.nonzero++;}},20);
   const recorder=this.context.createScriptProcessor(4096,2,2);
   original.call(this,recorder);original.call(recorder,mute);
   recorder.onaudioprocess=e=>{
    if(!__pcm.enabled||__pcm.frames>=this.context.sampleRate*12)return;
    __pcm.sampleRate=this.context.sampleRate;
    const left=e.inputBuffer.getChannelData(0),right=e.inputBuffer.getChannelData(Math.min(1,e.inputBuffer.numberOfChannels-1));
    __pcm.chunks.push([Array.from(left),Array.from(right)]);__pcm.frames+=left.length;
   };
   return result;
  };
 });
}

export async function saveCapturedAudio(page,path){
 const pcm=await page.evaluate(()=>globalThis.__pcm);
 if(!pcm?.frames)return {recording:'NO_FRAMES',humanListening:'NOT_RUN'};
 const bytes=Buffer.alloc(44+pcm.frames*4);
 bytes.write('RIFF',0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
 bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(2,22);
 bytes.writeUInt32LE(pcm.sampleRate,24);bytes.writeUInt32LE(pcm.sampleRate*4,28);
 bytes.writeUInt16LE(4,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(pcm.frames*4,40);
 let offset=44,peak=0,squares=0,nonzero=0;
 for(const [left,right] of pcm.chunks)for(let i=0;i<left.length;i++)for(const raw of [left[i],right[i]]){
  if(!Number.isFinite(raw))throw Error('Nonfinite captured audio sample');
  peak=Math.max(peak,Math.abs(raw));squares+=raw*raw;if(Math.abs(raw)>0.00001)nonzero++;
  bytes.writeInt16LE(Math.round(Math.max(-1,Math.min(1,raw))*32767),offset);offset+=2;
 }
 if(offset!==bytes.length)throw Error('Audio frame count mismatch');
 await writeFile(path,bytes);
 return {recording:'NATIVE_ENGINE_OUTPUT',sha256:createHash('sha256').update(bytes).digest('hex'),sampleRate:pcm.sampleRate,channels:2,
  frames:pcm.frames,seconds:pcm.frames/pcm.sampleRate,peak,rms:Math.sqrt(squares/(pcm.frames*2)),nonzero,humanListening:'NOT_RUN'};
}
