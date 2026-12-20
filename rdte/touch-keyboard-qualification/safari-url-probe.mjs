// Real iOS Safari runtime probe without WebDriverAgent. All UI events are
// synthetic, so a pass does not qualify the native keyboard or physical taps.
import { createServer } from 'node:http';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseAllDocuments } from 'yaml';
const root = resolve(process.env.STAGE_DIR, 'preview');
const report = { target:'ios-safari-url-launch', result:'FAIL', observations:{}, logs:[] };
const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Safari runtime probe</title><style>html,body,iframe{margin:0;width:100%;height:100%;border:0}</style><iframe id="game" src="/preview/" allow="autoplay"></iframe><script type="module" src="/qa.mjs"></script>';
const script = String.raw`
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const post = (path, data) => fetch(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});
const phase = async name => post('/progress', { name });
async function until(fn, label, timeout=90000) {
  const end = Date.now()+timeout;
  while (Date.now()<end) { try { const value=fn(); if(value) return value; } catch {} await wait(500); }
  throw Error('Timed out: '+label);
}
let win, doc;
try {
  const frame=document.getElementById('game');
  await until(() => frame.contentDocument?.getElementById('prepare-stock'), 'host document');
  win=frame.contentWindow; doc=frame.contentDocument;
  const get=id=>doc.getElementById(id);
  const logs=[];
  win.addEventListener('error', e=>logs.push(String(e.message).slice(0,500)));
  win.addEventListener('unhandledrejection', e=>logs.push(String(e.reason).slice(0,500)));
  await until(()=>get('status')?.textContent.includes('Choose'), 'project ready');
  await phase('project ready');
  get('prepare-stock').click();
  await until(()=>!get('start-runtime').hidden, 'engine ready');
  await phase('engine ready');
  get('start-runtime').click();
  await until(()=>get('log').textContent.includes('OpenXcom started successfully!'), 'engine startup');
  await wait(1500);
  await phase('engine started');
  const native=async(x,y)=>{
    const canvas=get('canvas'); canvas.scrollIntoView({block:'center'});
    const r=canvas.getBoundingClientRect(), clientX=r.x+x*r.width/640, clientY=r.y+y*r.height/400;
    for(const type of ['mousemove','mousedown','mouseup','click']) canvas.dispatchEvent(new win.MouseEvent(type,
      {bubbles:true,cancelable:true,clientX,clientY,button:0,buttons:type==='mousedown'?1:0}));
    await wait(1100);
  };
  for(const [x,y] of [[220,200],[320,82],[238,344],[320,205]]) await native(x,y);
  get('text-keyboard-toggle').click();
  const input=get('game-text'); input.value='Web Base'; input.dispatchEvent(new win.Event('input',{bubbles:true}));
  get('game-text-submit').click();
  await until(()=>get('text-keyboard').hidden, 'text submitted', 15000);
  await wait(1800);
  const canvas=get('canvas');
  for(const type of ['keydown','keyup']) canvas.dispatchEvent(new win.KeyboardEvent(type,
    {key:'F5',code:'F5',keyCode:116,which:116,bubbles:true,cancelable:true}));
  await until(()=>get('save-status').textContent.includes('Saved in this browser'), 'native save', 20000);
  let exported;
  const create=win.URL.createObjectURL.bind(win.URL), blobs=new Map();
  win.URL.createObjectURL=blob=>{const url=create(blob);blobs.set(url,blob);return url;};
  const click=win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click=function() {
    if(this.download && blobs.has(this.href)) { exported=blobs.get(this.href).text(); return; }
    return click.call(this);
  };
  get('export-saves').click();
  await until(()=>exported, 'native export', 15000);
  const text=await exported;
  const result=await post('/verify',{text, log:get('log').textContent.split('\n').slice(-100), errors:logs,
    host:get('host-summary').textContent});
  if(!result.ok) throw Error('Native save verification failed');
} catch(error) {
  await post('/failure',{error:String(error.message).slice(0,800),log:doc?.getElementById('log')?.textContent.split('\n').slice(-100),
    uiError:doc?.getElementById('error')?.textContent});
}
`;
const mime = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.wasm':'application/wasm', '.png':'image/png', '.svg':'image/svg+xml', '.webmanifest':'application/manifest+json' };
let finish;
const complete = new Promise(resolve => { finish=resolve; });
const server=createServer(async(req,res)=>{
  try {
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(req.method==='POST') {
      let body=''; for await(const chunk of req) { body+=chunk; if(body.length>32*1024*1024) throw Error('request too large'); }
      const data=JSON.parse(body);
      if(path==='/progress') { report.observations.phase=data.name; console.log('Safari:',data.name); }
      else if(path==='/verify') {
        const docs=parseAllDocuments(data.text);
        const game=docs.map(d=>d.toJSON()).find(x=>Array.isArray(x?.bases));
        if(docs.some(d=>d.errors.length)||game?.bases?.length!==1||game.bases[0].name!=='Web Base') throw Error('native save differs');
        report.result='PASS'; report.observations.baseNameVerified=true;
        report.observations.host=data.host; report.logs=data.log; report.errors=data.errors; finish();
      } else if(path==='/failure') {
        report.error=data.error; report.logs=data.log; report.uiError=data.uiError; finish();
      } else throw Error('unknown endpoint');
      res.writeHead(200); res.end('ok'); return;
    }
    if(path==='/qa.html') { res.writeHead(200,{'Content-Type':'text/html'});res.end(html);return; }
    if(path==='/qa.mjs') { res.writeHead(200,{'Content-Type':'text/javascript'});res.end(script);return; }
    if(!path.startsWith('/preview/')) throw Error('outside preview');
    const file=resolve(root,decodeURIComponent(path.slice(9))||'index.html');
    if(!file.startsWith(root+sep)||!(await stat(file)).isFile()) throw Error('not a file');
    res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Cache-Control':'no-cache'});
    res.end(await readFile(file));
  } catch(error) { console.error('Probe request:',error.message);res.writeHead(400);res.end('bad request'); }
});
const simctl=(...args)=>execFileSync('xcrun',['simctl',...args],{encoding:'utf8',timeout:45000,maxBuffer:16*1024*1024}).trim();
let sim, timer;
try {
  const devices=JSON.parse(simctl('list','devices','available','-j')).devices;
  const choices=Object.entries(devices).filter(([r])=>r.includes('.iOS-')).flatMap(([runtime,list])=>
    list.filter(d=>d.isAvailable&&d.name.startsWith('iPhone')&&d.deviceTypeIdentifier).map(d=>({runtime,...d})));
  choices.sort((a,b)=>b.runtime.localeCompare(a.runtime,undefined,{numeric:true})||Number(b.name==='iPhone 17e')-Number(a.name==='iPhone 17e'));
  if(!choices.length) throw Error('No compatible iPhone runtime');
  const choice=choices[0]; report.observations.simulator={device:choice.name,runtime:choice.runtime};
  sim=simctl('create','Safari-QA-'+process.pid,choice.deviceTypeIdentifier,choice.runtime);
  simctl('boot',sim);
  for(let i=0;i<60;i++) {
    const all=JSON.parse(simctl('list','devices','-j')).devices;
    if(Object.values(all).flat().some(d=>d.udid===sim&&d.state==='Booted')) break;
    if(i===59) throw Error('Simulator did not reach Booted');
    await new Promise(r=>setTimeout(r,2000));
  }
  simctl('getenv',sim,'HOME'); simctl('spawn',sim,'/usr/bin/true');
  await new Promise(resolve=>server.listen(8765,'127.0.0.1',resolve));
  simctl('openurl',sim,'http://127.0.0.1:8765/qa.html');
  await Promise.race([complete,new Promise(resolve=>{timer=setTimeout(()=>{report.error='Safari probe timeout';resolve();},240000);})]);
} catch(error) { report.error=String(error.message).slice(0,800); }
finally {
  clearTimeout(timer);
  if(sim) {
    try { simctl('io',sim,'screenshot',process.env.RECEIPT.replace('touch-receipt.json','touch-safari.png')); } catch {}
    try { simctl('shutdown',sim); } catch {}
    try { simctl('delete',sim); } catch {}
  }
  server.close();
  await writeFile(process.env.RECEIPT,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({result:report.result,observations:report.observations,error:report.error,uiError:report.uiError}));
  if(report.result!=='PASS') process.exitCode=1;
}
