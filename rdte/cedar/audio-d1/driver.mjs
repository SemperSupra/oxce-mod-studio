// D1 candidate: capability detection and explicit admission; no UA routing.
import {resolve} from '../core.mjs';
export function selectAudio(manifest,admission,capabilities,profile){
 return resolve(manifest,{job:'cdre.audio',profile,host:capabilities,admittedRelease:admission.release,admittedProfiles:admission.profiles});
}
export function detectAudio(){
 return {context:typeof AudioContext==='function',worklet:typeof AudioWorkletNode==='function',media:typeof Audio==='function',activation:navigator.userActivation?.isActive??null};
}
export async function activate(context,timeout=1500){
 if(context.state==='running')return 'RUNNING';
 if(context.state==='closed')return 'CLOSED';
 let timer;
 try{
  await Promise.race([context.resume(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('activation timeout')),timeout)})]);
 }catch{return context.state==='running'?'RUNNING':'AWAITING_ACTIVATION_OR_DEVICE';}
 finally{clearTimeout(timer)}
 return context.state==='running'?'RUNNING':'AWAITING_ACTIVATION_OR_DEVICE';
}
export function observe(context){
 const events=[{state:context.state,t:performance.now()}];
 const listener=()=>{if(events.length<128)events.push({state:context.state,t:performance.now()})};
 context.addEventListener('statechange',listener);
 return {snapshot:()=>({state:context.state,sampleRate:context.sampleRate,events:events.slice()}),dispose:()=>context.removeEventListener('statechange',listener)};
}
