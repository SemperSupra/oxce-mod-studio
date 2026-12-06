// Pin and adapt the real product oracle to its actual admission contract.
import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const [input,output]=process.argv.slice(2);
const raw=await readFile(input);
assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),
  '1c19ebb5e0a489c7ade820943b31508e09e13e98','Unexpected pinned smoke source');
let s=raw.toString('utf8');
function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,b);}
once("import {mkdir} from 'node:fs/promises';","import {mkdir,writeFile} from 'node:fs/promises';\nimport {createHash} from 'node:crypto';");
once("chromium.launch()","chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']})");
const start=s.indexOf("  for(const label of ['Observe','Play']){");
const end=s.indexOf('  assert.deepEqual(errors,[]);',start);
assert.ok(start>0&&end>start);
const replacement=String.raw`
  // Static route presence and runtime admission are separate facts.
  // Observe real graphics; never fabricate a successful adapter.
  const receipt=()=>page.evaluate(()=>{
    const api=window.__EVOFORGE_RUNTIME__;
    return {capabilities:api.getCapabilities(),arena:api.getDemos().find(d=>d.id==='arena')};
  });
  const button=page.getByRole('button',{name:'Check graphics support',exact:true});
  await button.waitFor();
  await button.click();
  await page.waitForFunction(()=>{
    const r=window.__EVOFORGE_RUNTIME__?.getCapabilities();
    return r&&['eligible','unavailable'].includes(r.webgpu.state)&&['eligible','unavailable'].includes(r.webgl2.state)
      &&!document.querySelector('.launcher-graphics-check').disabled;
  },null,{timeout:30000});
  const actual=await receipt(),arena=actual.arena;
  assert.ok(arena,'Arena discovery missing');
  assert.deepEqual(arena.backends,['webgpu']);
  const eligible=actual.capabilities.webgpu.state==='eligible';
  assert.equal(arena.admission.state,actual.capabilities.webgpu.state);
  assert.equal(arena.selectedBackend,eligible?'webgpu':null);
  const expected=[
    {label:'Observe',href:'./experiences/alife/index.html?mode=observe'},
    {label:'Play',href:'./experiences/alife/index.html?mode=play'}
  ];
  assert.deepEqual(arena.actions,eligible?expected:[]);
  const group=page.locator('[data-runtime-demo="arena"]');
  assert.equal(await group.locator('a').count(),eligible?2:0);
  if(!eligible){
    assert.ok(arena.admission.reason);
    assert.ok((await group.textContent()).includes(arena.admission.reason));
  }
  const catalogResponse=await context.request.get(new URL('experiences.json',base).href);
  assert.ok(catalogResponse.ok());
  const catalog=await catalogResponse.json(),staticArena=catalog.experiences.find(d=>d.id==='alife');
  assert.deepEqual(staticArena.actions,expected);
  assert.deepEqual(staticArena.backends,['webgpu']);
  const routes=[];
  for(const action of expected){
    const link=group.getByRole('link',{name:action.label,exact:true});
    if(eligible)assert.equal(await link.getAttribute('href'),action.href);
    else assert.equal(await link.count(),0);
    const url=new URL(action.href,base);
    assert.equal(url.origin,new URL(base).origin);
    assert.equal(url.pathname,'/experiences/alife/index.html');
    assert.equal(url.searchParams.get('mode'),action.label.toLowerCase());
    const result=await context.request.get(url.href);
    assert.ok(result.ok(),action.label+' static route missing');
    assert.match(result.headers()['content-type'],/text\/html/);
    const body=await result.body();assert.ok(body.length>0);
    routes.push({label:action.label,href:action.href,bytes:body.length,sha256:createHash('sha256').update(body).digest('hex')});
  }
  await capture(page,'arena-admission');
  const admissionEvidence={scope:'ACTUAL_GRAPHICS_ADMISSION_AND_STATIC_ROUTES',eligible,actual,routes,
    visibleArenaLinks:await group.locator('a').count(),gpuInitialization:'NOT_RUN'};
  if(shots)await writeFile(join(shots,'arena-admission.json'),JSON.stringify(admissionEvidence,null,2)+'\n');
  console.log(JSON.stringify(admissionEvidence));
`;
s=s.slice(0,start)+replacement+s.slice(end);
// String.raw preserves the generated oracle's literal regex and newline.
await writeFile(output,s);
