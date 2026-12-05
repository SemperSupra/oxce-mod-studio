import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const out = process.env.EVIDENCE_DIR;
if (!out) throw new Error('EVIDENCE_DIR is required');
const browser = await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});
const page = await browser.newPage({viewport:{width:1280,height:800}});
const errors=[];const sockets=[];
page.on('pageerror', e=>errors.push(String(e)));
page.on('websocket', ws=>{const s={url:new URL(ws.url()).pathname,received:0,binary:0};sockets.push(s);ws.on('framereceived',f=>{s.received++;if(typeof f.payload!=='string')s.binary++;});});
await page.addInitScript(()=>{
  // Selkies 2.3.0 decodes Opus in a Worker and plays it through an AudioWorklet.
  // Tap the real output graph instead of a main-thread AudioDecoder constructor.
  // The original audible connection is unchanged; the analyser branch is muted.
  globalThis.__audioEvidence={polls:0,samples:0,nonzero:0,peak:0,maxRms:0,tonePolls:0,contexts:[]};
  globalThis.__audioRecordings=[];
  if(!globalThis.AudioNode)return;
  const original=AudioNode.prototype.connect;
  const observed=new WeakSet();
  AudioNode.prototype.connect=function(destination,...args){
    const result=original.call(this,destination,...args);
    if(destination!==this.context.destination||observed.has(this))return result;
    observed.add(this);
    const context=this.context;
    const analyser=context.createAnalyser();analyser.fftSize=4096;
    const silent=context.createGain();silent.gain.value=0;
    original.call(this,analyser);original.call(analyser,silent);original.call(silent,context.destination);
    const data=new Float32Array(analyser.fftSize);
    const spectrum=new Float32Array(analyser.frequencyBinCount);
    const state={sampleRate:context.sampleRate,state:context.state};
    globalThis.__audioEvidence.contexts.push(state);
    setInterval(()=>{
      state.state=context.state;if(context.state!=='running')return;
      analyser.getFloatTimeDomainData(data);analyser.getFloatFrequencyData(spectrum);
      const e=globalThis.__audioEvidence;e.polls++;e.samples+=data.length;
      let sum=0;for(const x of data){sum+=x*x;e.peak=Math.max(e.peak,Math.abs(x));if(Math.abs(x)>0.00001)e.nonzero++;}
      e.maxRms=Math.max(e.maxRms,Math.sqrt(sum/data.length));
      const low=Math.floor(420*analyser.fftSize/context.sampleRate),high=Math.ceil(460*analyser.fftSize/context.sampleRate);
      if(Math.max(...spectrum.slice(low,high+1))>-45)e.tonePolls++;
    },30);
    if(globalThis.MediaRecorder&&MediaRecorder.isTypeSupported('audio/webm;codecs=opus')){
      const stream=context.createMediaStreamDestination();original.call(this,stream);
      const recorder=new MediaRecorder(stream.stream,{mimeType:'audio/webm;codecs=opus'});
      const record={recorder,chunks:[],mime:'audio/webm;codecs=opus'};
      recorder.ondataavailable=event=>{if(event.data.size)record.chunks.push(event.data);};
      globalThis.__audioRecordings.push(record);recorder.start(500);
    }
    return result;
  };
});
const desktop=(...args)=>execFileSync('docker',['exec','--user','abc','oxce-workshop',...args],{encoding:'utf8'}).trim();
const pointer=()=>desktop('xdotool','getmouselocation','--shell');
try{
  await page.goto('http://127.0.0.1:3000/',{waitUntil:'domcontentloaded',timeout:45000});
  await page.waitForTimeout(6000);
  const buttons=page.getByRole('button',{name:/^(connect|start|start session|enable audio|unmute)$/i});
  for(let i=0;i<await buttons.count();i++){const b=buttons.nth(i);if(await b.isVisible())await b.click();}
  // Prepare the native observer; the actual key and mouse events come from Chromium.
  desktop('sh','-c','window=$(xdotool search --name OpenXcom | head -1); xdotool windowactivate --sync "$window"; timeout 25s xev -id "$window" -event keyboard > /tmp/browser-input.txt 2>&1 &');
  const pointerBefore=pointer();
  await page.mouse.move(400,300);await page.waitForTimeout(500);
  const pointerFirst=pointer();
  await page.mouse.move(700,500);await page.waitForTimeout(500);
  const pointerSecond=pointer();
  await page.keyboard.down('ShiftLeft');await page.waitForTimeout(400);await page.keyboard.up('ShiftLeft');
  await writeFile(`${out}/browser-ready`, 'ready\n');
  await page.waitForTimeout(15000);
  await page.screenshot({path:`${out}/browser.png`,fullPage:true});
  const frames=[];
  for(const [index,frame] of page.frames().entries()){
    const detail=await frame.evaluate(()=>({title:document.title,text:document.body.innerText.slice(0,12000),canvas:[...document.querySelectorAll('canvas')].map(c=>({width:c.width,height:c.height})),videoChunks:globalThis.videoChunksReceived||0,audio:globalThis.__audioEvidence}));
    const recordings=await frame.evaluate(async()=>{
      const output=[];for(const r of globalThis.__audioRecordings||[]){
        if(r.recorder.state!=='inactive')await new Promise(resolve=>{r.recorder.addEventListener('stop',resolve,{once:true});r.recorder.stop();});
        const bytes=new Uint8Array(await new Blob(r.chunks,{type:r.mime}).arrayBuffer());
        output.push(Array.from(bytes));
      }return output;
    });
    for(const [n,bytes] of recordings.entries())await writeFile(`${out}/browser-audio-${index}-${n}.webm`,Buffer.from(bytes));
    frames.push({...detail,path:new URL(frame.url()).pathname});
  }
  const keyboard=desktop('cat','/tmp/browser-input.txt');
  await writeFile(`${out}/browser-input.txt`,keyboard);
  const input={pointerBefore,pointerFirst,pointerSecond,pointerMoved:pointerFirst!==pointerSecond,shiftKeyObserved:/KeyPress[\s\S]*Shift_L[\s\S]*KeyRelease/.test(keyboard)};
  const result={frames,sockets,errors,input,authenticated_codespaces:'NOT_RUN',human_listening:'NOT_RUN'};
  await writeFile(`${out}/browser.json`,JSON.stringify(result,null,2));
  if(!frames.some(f=>f.videoChunks>=24&&f.canvas.some(c=>c.width>100&&c.height>100)))throw new Error('Browser video transport not demonstrated');
  if(!frames.some(f=>f.audio?.nonzero>0&&f.audio.tonePolls>=5))throw new Error('Rendered browser calibration audio not demonstrated');
  if(!input.pointerMoved||!input.shiftKeyObserved)throw new Error('Browser pointer and keyboard input not demonstrated at native X server');
}finally{await browser.close();}
