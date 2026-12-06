// Cedar hardware qualification adapter, not a new renderer or admission path.
// Compose the exact existing EvoForge smoke oracle on an operator-admitted,
// disposable Linux/NVIDIA workcell. No host configuration or GPU allocation.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFile,mkdir,mkdtemp,writeFile,rm,realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {inventoryEvoForge,evoForgeInventoryRelease} from '../cedar/inventory-evoforge.mjs';

const commit='d7921292749802f470f2c4452b3c24690e3ed08b';
const donorBlob='761b6cabb9ac61d5df2bab380b3006e76545097c';
const inventoryId='evoforge:sha256:014b008a046f578539ce29496fe0d7f316ab0cad636ceee7c95a5f9e84d9ce3a';
const hash=(algorithm,b)=>createHash(algorithm).update(b).digest('hex');
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');

function adapt(raw){
  assert.equal(gitBlob(raw),donorBlob,'Unreviewed donor smoke source');
  let s=raw.toString('utf8');
  function edit(a,b){assert.equal(s.split(a).length,2,'Unexpected donor anchor: '+a.slice(0,100));s=s.replace(a,b);}
  edit("const backend=process.env.EVOFORGE_SMOKE_BACKEND||'linux-swiftshader';\nassert.ok(['linux-swiftshader','mac-metal'].includes(backend),'Unknown smoke backend');\nif(backend==='mac-metal')assert.equal(process.platform,'darwin');",
    "const backend='linux-native-nvidia';\nassert.equal(process.platform,'linux');\n"+
    "const executablePath=process.env.EVOFORGE_GPU_EXECUTABLE;\nassert.ok(executablePath,'An existing operator-qualified Chromium executable is required');\n"+
    "const gpuProfile=process.env.EVOFORGE_GPU_PROFILE||'default';\nassert.ok(['default','vulkan'].includes(gpuProfile),'Unknown hardware launch profile');\n"+
    "const gpuArgs=gpuProfile==='vulkan'?['--enable-unsafe-webgpu','--use-angle=vulkan','--enable-features=Vulkan']:[];\n"+
    "function requireNative(info,stage){assert.ok(info,stage+': GPU adapter identity unavailable');assert.equal(info.fallback,false,stage+': fallback not qualified');assert.ok(/^(nvidia|0x10de)$/i.test(info.vendor),stage+': NVIDIA adapter identity unavailable');console.log(JSON.stringify({gate:'native-adapter-observation',stage,info}));}");
  const launch="  browser=await chromium.launch(backend==='mac-metal'?{channel:'chromium',headless:true,args:['--enable-unsafe-webgpu']}:{headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});";
  edit(launch,"  browser=await chromium.launch({executablePath,headless:true,args:gpuArgs});");
  edit("  assert.equal(await page.getByRole('link',{name:'Observe',exact:true}).count(),1);",
    "  async function admittedArena(label){const state=await page.evaluate(async()=>{const api=window.__EVOFORGE_RUNTIME__;if(!api)throw Error('Missing product admission interface');await api.checkGraphics();return {caps:api.getCapabilities(),arena:api.getDemos().find(d=>d.id==='arena')};});console.log(JSON.stringify({gate:'actual-launcher-admission',label,state}));assert.equal(state.caps.webgpu.state,'eligible','GPU_NOT_READY');assert.equal(state.arena.selectedBackend,'webgpu');requireNative(await page.evaluate(()=>window.__smokeAdapter??null),'launcher-'+label);const link=page.getByRole('link',{name:label,exact:true});assert.equal(await link.count(),1);const href=await link.getAttribute('href');const url=new URL(href,base);assert.equal(url.origin,new URL(base).origin);assert.equal(url.pathname,new URL('experiences/alife/index.html',base).pathname);assert.equal(url.searchParams.get('mode'),label.toLowerCase());return url;}\n"+
    "  await admittedArena('Observe');\n  assert.equal(await page.getByRole('link',{name:'Observe',exact:true}).count(),1);");
  edit("  await page.goto(base+'experiences/alife/index.html?mode=observe&profile=smoke&seed=42');",
    "  const observeURL=await admittedArena('Observe');observeURL.searchParams.set('profile','smoke');observeURL.searchParams.set('seed','42');await page.goto(observeURL.href);");
  edit("  if(backend==='mac-metal'){assert.ok(adapterInfo&&adapterInfo.vendor.toLowerCase().includes('apple'),'Expected Apple adapter');assert.equal(adapterInfo.fallback,false,'Software fallback is not Metal qualification');}",
    "  requireNative(adapterInfo,'arena-observe');");
  edit("  await page.goto(base+'experiences/alife/index.html?mode=play&profile=smoke&seed=42');\n  await progress(15);",
    "  const playURL=await admittedArena('Play');playURL.searchParams.set('profile','smoke');playURL.searchParams.set('seed','42');await page.goto(playURL.href);\n  await progress(15);requireNative(await page.evaluate(()=>window.__smokeAdapter??null),'arena-play');");
  // Preserve all actual CPU routes, native Arena progress, pause/view controls,
  // audio-cue scheduling, seven families, responsive targets, default profile,
  // uncaught-error check and the original simulated no-API negative control.
  assert.ok(!s.includes('--use-angle=swiftshader'));
  assert.ok(!s.includes('--enable-unsafe-swiftshader'));
  return s;
}
const [mode,sourceArg,originalArg,restoredArg,evidenceArg]=process.argv.slice(2);
assert.ok(mode==='check'||mode==='run','Usage: native-gpu-smoke.mjs check SOURCE | run SOURCE ORIGINAL RESTORED EVIDENCE');
assert.ok(sourceArg);
const source=await realpath(resolve(sourceArg));
assert.equal(execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),commit,'Unexpected EvoForge source');
const raw=await readFile(join(source,'scripts','arena-smoke.mjs'));
const adapted=adapt(raw);
const scratch=await mkdtemp(join(source,'scripts','.cedar-native-gpu-'));
const script=join(scratch,'smoke.mjs');
try{
  await writeFile(script,adapted,{flag:'wx'});
  execFileSync(process.execPath,['--check',script],{stdio:'inherit'});
  const receipt={scope:'CEDAR_EVOFORGE_NATIVE_NVIDIA_SMOKE',source:commit,donorBlob,
    generatedSha256:hash('sha256',Buffer.from(adapted)),syntax:'PASS',gpuQualification:false};
  if(mode==='check'){
    console.log(JSON.stringify({...receipt,execution:'NOT_RUN'}));
  }else{
    assert.ok(originalArg&&restoredArg&&evidenceArg&&process.env.EVOFORGE_GPU_EXECUTABLE);
    const original=await realpath(resolve(originalArg)),restored=await realpath(resolve(restoredArg));
    assert.notEqual(original,restored,'Need separate original/restored roots');
    const a=await inventoryEvoForge(original),b=await inventoryEvoForge(restored);
    assert.deepEqual(a,b);assert.equal(evoForgeInventoryRelease(a),inventoryId);
    const evidence=resolve(evidenceArg);
    await mkdir(evidence,{recursive:true});
    const env={};
    // No ambient provider or Git credentials copied to the child process.
    for(const k of ['PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TMPDIR','LD_LIBRARY_PATH',
      'XDG_RUNTIME_DIR','DISPLAY','WAYLAND_DISPLAY','DBUS_SESSION_BUS_ADDRESS','VK_ICD_FILENAMES',
      'VK_DRIVER_FILES','NVIDIA_VISIBLE_DEVICES','NVIDIA_DRIVER_CAPABILITIES','LIBGL_DRIVERS_PATH',
      'EVOFORGE_GPU_EXECUTABLE','EVOFORGE_GPU_PROFILE'])if(process.env[k]!==undefined)env[k]=process.env[k];
    receipt.inventory=inventoryId;receipt.legs=[];
    receipt.hostGPUCorrelation='REQUIRED_INDEPENDENT_HOST_RECEIPT';
    receipt.execution='FAIL';
    try{
      for(const [label,root] of [['original',original],['restored',restored]]){
        const result=spawnSync(process.execPath,[script],{cwd:source,
          env:{...env,EVOFORGE_DIST_DIR:root,EVOFORGE_SCREENSHOT_DIR:join(evidence,label+'-screenshots')},
          encoding:'utf8',timeout:15*60*1000,maxBuffer:8*1024*1024});
        await writeFile(join(evidence,label+'.stdout.log'),result.stdout??'');
        await writeFile(join(evidence,label+'.stderr.log'),result.stderr??'');
        const leg={label,status:result.status,signal:result.signal,error:result.error?.code??null};
        receipt.legs.push(leg);
        assert.equal(result.error,undefined,label+' executor failure');
        assert.equal(result.status,0,label+' smoke failed; retain first failure');
        assert.ok(result.stdout.includes('PASS: built-site launcher, Mosaic routing, native WebGPU pipeline'));
        assert.ok(result.stdout.includes('"stage":"arena-observe"')&&result.stdout.includes('"stage":"arena-play"'));
      }
      receipt.execution='PASS_BROWSER_SMOKE_PAIR';
    }finally{
      await writeFile(join(evidence,'native-gpu-smoke-receipt.json'),JSON.stringify(receipt,null,2)+'\n');
      console.log(JSON.stringify(receipt));
    }
  }
}finally{await rm(scratch,{recursive:true,force:true});}
