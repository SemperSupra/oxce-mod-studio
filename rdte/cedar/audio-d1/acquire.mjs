// D3 packaging experiment: exact self-contained module bytes, no external imports.
import {resolve} from '../core.mjs';
export async function acquireAudio(manifest,admission,host,profile,fetchBytes,hash){
 const plan=resolve(manifest,{job:'cdre.audio',profile,host,admittedRelease:admission.release,admittedProfiles:admission.profiles});
 if(plan.artifacts.length!==1)throw Error('expected one self-contained audio module');
 const a=plan.artifacts[0],raw=await fetchBytes(a.url);
 const bytes=new Uint8Array(raw).slice();
 if(bytes.length!==a.size||await hash(bytes)!==a.sha256)throw Error('audio artifact identity mismatch');
 return {plan,bytes};
}
export async function importVerifiedAudio(manifest,admission,host,profile,fetchBytes,hash){
 const {plan,bytes}=await acquireAudio(manifest,admission,host,profile,fetchBytes,hash);
 const url=URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
 try{return {plan,driver:await import(url)}}finally{URL.revokeObjectURL(url)}
}
