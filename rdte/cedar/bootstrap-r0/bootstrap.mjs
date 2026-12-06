// Cedar browser-only RDT&E bootstrap; other native/WASI entrypoints remain separate.
import {resolve as resolveCedar} from './core.mjs';
const digest=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))]
 .map(x=>x.toString(16).padStart(2,'0')).join('');
async function bounded(response,max){
 if(response.status!==200||!response.body)throw Error('HTTP_NOT_200_OR_NO_BODY');
 const reader=response.body.getReader(),pieces=[];let total=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;
   if(total+value.byteLength>max)throw Error('OVERSIZE_OBJECT');
   total+=value.byteLength;pieces.push(value);
  }
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const buf=new Uint8Array(total);let offset=0;
 for(const part of pieces){buf.set(part,offset);offset+=part.byteLength;}
 return buf;
}
function observe(){
 const host=['browser','javascript-esm'];
 try{if(WebAssembly.validate(Uint8Array.of(0,97,115,109,1,0,0,0)))host.push('wasm-core');}catch{}
 const touch=navigator.maxTouchPoints>0||(matchMedia?.('(pointer: coarse)').matches??false);
 if(touch)host.push('touch');
 if('serviceWorker' in navigator)host.push('service-worker');
 return {host,touch,secureContext:isSecureContext,
  script:'browser-esm',screen:{width:innerWidth,height:innerHeight},
  maxTouchPoints:navigator.maxTouchPoints??0};
}
export async function bootstrap({pin,profile,diagnostic=false}={}){
 if(!/^[a-f0-9]{64}$/.test(pin??''))throw Error('TRUSTED_BLUEPRINT_PIN_REQUIRED');
 if(!crypto?.subtle)throw Error('WEBCRYPTO_REQUIRED');
 const observed=observe(),catalogURL=new URL('./blueprint.json',import.meta.url);
 const catalog=await bounded(await fetch(catalogURL,{
  credentials:'omit',redirect:'error',cache:'no-store'}),2*1024*1024);
 if(await digest(catalog)!==pin)throw Error('BLUEPRINT_PIN_MISMATCH');
 const bp=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(catalog));
 const permitted=['browser.desktop','browser.touch'];
 if(diagnostic)permitted.push('browser.diagnostic'); // Test caller, NOT authorization in production.
 const selectedProfile=profile??(diagnostic?'browser.diagnostic':observed.touch?'browser.touch':'browser.desktop');
 const plan=resolveCedar(bp,{job:diagnostic?'cedar.diagnose':'cedar.bootstrap',
  profile:selectedProfile,host:observed.host,admittedProfiles:permitted,admittedRelease:bp.release});
 if(plan.artifacts.length!==1)throw Error('EXPECTED_SINGLE_LEAF_SHIM');
 const artifact=plan.artifacts[0],url=new URL(artifact.url,catalogURL);
 if(url.origin!==catalogURL.origin||!url.href.startsWith(new URL('.',catalogURL).href))
  throw Error('SHIM_URL_SCOPE_MISMATCH');
 const payload=await bounded(await fetch(url,{
  credentials:'omit',redirect:'error',cache:'no-store'}),artifact.size);
 if(payload.byteLength!==artifact.size||await digest(payload)!==artifact.sha256)
  throw Error('SHIM_DIGEST_OR_SIZE_MISMATCH');
 // Import the verified bytes, NOT a second unverified URL (TOCTOU).
 // Leaf modules must be dependency-free; CSP must permit blob script URLs.
 const blobURL=URL.createObjectURL(new Blob([payload],{type:'text/javascript'}));
 let module;
 try{module=await import(blobURL);}finally{URL.revokeObjectURL(blobURL);}
 if(typeof module.activate!=='function'||typeof module.dispose!=='function')
  throw Error('SHIM_LIFECYCLE_INTERFACE_MISSING');
 const active=await module.activate({observed,profile:plan.profile,release:plan.release});
 if(active?.profile!==plan.profile||active?.kind!==plan.profile)
  throw Error('SHIM_RECEIPT_MISMATCH');
 return {state:'active',profile:plan.profile,shimSha256:artifact.sha256,
  release:plan.release,observed,
  async close(){await module.dispose();return {state:'released',profile:plan.profile};}};
}
