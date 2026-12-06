// Browser lifecycle sensors; invalidation is synchronous, recovery is separately admitted.
export function attachSensors({canvas,audio,serviceWorker,supervisor,onEvent=()=>{}}){
 const bindings=[];
 function bind(target,event,id,shouldInvalidate=()=>true){
  if(!target)return;
  const fn=e=>{if(shouldInvalidate(e)){supervisor.invalidate(id);onEvent({event,id,state:supervisor.current()})}};
  target.addEventListener(event,fn);bindings.push(()=>target.removeEventListener(event,fn));
 }
 bind(canvas,'webglcontextlost','gl');
 bind(audio,'statechange','audio',()=>audio.state!=='running');
 bind(serviceWorker,'controllerchange','sw');
 return ()=>{for(const dispose of bindings.splice(0))dispose()};
}
