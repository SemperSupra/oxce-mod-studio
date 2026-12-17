import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
const evidence=process.env.EVIDENCE_DIR;if(!evidence)throw new Error('EVIDENCE_DIR required');await mkdir(evidence,{recursive:true});
const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required','--enable-unsafe-swiftshader']});
const results=[];
try{
 for(const target of ['legacy','sdl12']){
  const page=await browser.newPage({viewport:{width:720,height:500}});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{
   globalThis.__sound={polls:0,nonzero:0,peak:0};const original=AudioNode.prototype.connect;const tapped=new WeakSet();
   AudioNode.prototype.connect=function(destination,...args){const result=original.call(this,destination,...args);if(destination!==this.context.destination||tapped.has(this))return result;tapped.add(this);
    const a=this.context.createAnalyser();a.fftSize=2048;const mute=this.context.createGain();mute.gain.value=0;original.call(this,a);original.call(a,mute);original.call(mute,this.context.destination);
    const values=new Float32Array(2048);setInterval(()=>{a.getFloatTimeDomainData(values);__sound.polls++;for(const x of values){__sound.peak=Math.max(__sound.peak,Math.abs(x));if(Math.abs(x)>0.00001)__sound.nonzero++;}},20);return result;};
  });
  await page.goto(`http://127.0.0.1:8080/?target=${target}`);await page.locator('#start').waitFor({state:'visible'});
  await page.waitForFunction(()=>!document.querySelector('#start').disabled||globalThis.__failure,undefined,{timeout:45000});
  if(await page.locator('#start').isEnabled())await page.locator('#start').click();
  await page.waitForTimeout(2000);await page.screenshot({path:`${evidence}/${target}.png`});
  const middle=await page.evaluate(()=>({ready:globalThis.__abiReady,output:globalThis.__output,failure:globalThis.__failure,sound:globalThis.__sound}));
  await page.waitForTimeout(4500);const final=await page.evaluate(()=>({output:globalThis.__output,failure:globalThis.__failure}));
  results.push({target,middle,final,errors,engineGameplay:'NOT_RUN',humanListening:'NOT_RUN'});await page.close();
 }
 await writeFile(`${evidence}/browser-abi.json`,JSON.stringify({results},null,2));
 const native=results.find(r=>r.target==='sdl12');
 if(!native.middle.ready?.rwops||!native.middle.ready?.indexedSurface||native.middle.sound.nonzero===0||!native.final.output.includes('SDL_ABI_PASS'))throw new Error('Native SDL1 compatibility ABI did not pass real browser execution');
}finally{await browser.close();}
