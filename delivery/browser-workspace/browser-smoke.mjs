import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
const out = process.env.EVIDENCE_DIR;
if (!out) throw new Error('EVIDENCE_DIR is required');
const browser = await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});
const page = await browser.newPage({viewport:{width:1280,height:800}});
const errors=[];const sockets=[];
page.on('pageerror', e=>errors.push(String(e)));
page.on('websocket', ws=>{const s={url:new URL(ws.url()).pathname,received:0,binary:0};sockets.push(s);ws.on('framereceived',f=>{s.received++;if(typeof f.payload!=='string')s.binary++;});});
await page.addInitScript(()=>{
  globalThis.__audioEvidence={frames:0,samples:0,nonzero:0,peak:0,decodeErrors:0};
  if(globalThis.AudioDecoder){const Original=globalThis.AudioDecoder;globalThis.AudioDecoder=class extends Original {
    constructor(init){super({...init,output(frame){
      try {const x=new Float32Array(frame.numberOfFrames);frame.copyTo(x,{planeIndex:0,format:'f32-planar'});const r=globalThis.__audioEvidence;r.frames++;r.samples+=x.length;for(const s of x){if(Math.abs(s)>0.00001)r.nonzero++;r.peak=Math.max(r.peak,Math.abs(s));}}
      catch{globalThis.__audioEvidence.decodeErrors++;}
      init.output(frame);
    }});}
  };}
});
try{
  await page.goto('http://127.0.0.1:3000/',{waitUntil:'domcontentloaded',timeout:45000});
  await page.waitForTimeout(6000);
  const buttons=page.getByRole('button',{name:/^(connect|start|start session|enable audio|unmute)$/i});
  for(let i=0;i<await buttons.count();i++){const b=buttons.nth(i);if(await b.isVisible())await b.click();}
  await writeFile(`${out}/browser-ready`, 'ready\n');
  await page.waitForTimeout(15000);
  await page.screenshot({path:`${out}/browser.png`,fullPage:true});
  const details=await page.evaluate(()=>({title:document.title,text:document.body.innerText.slice(0,12000),canvas:[...document.querySelectorAll('canvas')].map(c=>({width:c.width,height:c.height})),audio:globalThis.__audioEvidence}));
  const result={...details,sockets,errors,authenticated_codespaces:'NOT_RUN',human_listening:'NOT_RUN'};
  await writeFile(`${out}/browser.json`,JSON.stringify(result,null,2));
  if(!sockets.some(s=>s.binary>0)||!details.canvas.some(c=>c.width>100&&c.height>100))throw new Error('Browser video transport not demonstrated');
  if(details.audio.nonzero===0)throw new Error('Decoded nonzero browser audio not demonstrated');
}finally{await browser.close();}
