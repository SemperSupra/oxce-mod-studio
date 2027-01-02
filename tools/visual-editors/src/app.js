import {createProject,validate,History,composite} from './model.js';
import {readInterfaces,writeInterface} from './interface-yaml.js';
import {encodeIndexedPng,decodeIndexedPng,encodeWav,decodeWav} from './codecs.js';

const vscode=typeof acquireVsCodeApi==='function'?acquireVsCodeApi():null;
const root=document.querySelector('#app'),history=new History(createProject());
const tabs=['Palette','Pixels','Animation','Interface','Tiles','Scene','Audio'];
let tab='Palette',index=1,frame=0,layer=0,mapLayer=0,tile=0,element=0,tool='brush',zoom=1,playing=false,timer,drag=null,version=0,inflight=false,pending=false,ready=!vscode,view={};
let keyboardX=0,keyboardY=0;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hex=c=>'#'+c.slice(0,3).map(n=>n.toString(16).padStart(2,'0')).join('');
const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
const p=()=>history.current;
const status=s=>{const el=document.querySelector('#status');if(el)el.textContent=s;};
const btn=(id,label,extra='')=>'<button type="button" data-action="'+id+'" '+extra+'>'+label+'</button>';
const opt=(n,label,selected)=>'<option value="'+n+'" '+(n===selected?'selected':'')+'>'+esc(label)+'</option>';
const number=(id,label,n,min,max)=>'<label>'+label+' <input id="'+id+'" type="number" value="'+n+'" min="'+min+'" max="'+max+'"></label>';
function clampUI(){frame=Math.min(frame,p().frames.length-1);layer=Math.min(layer,p().frames[frame].layers.length-1);mapLayer=Math.min(mapLayer,p().map.layers.length-1);index=Math.min(index,p().palette.length-1);element=Math.min(element,Math.max(0,p().layout.elements.length-1));tile=Math.min(tile,(p().width/p().map.tileWidth)*(p().height/p().map.tileHeight)-1);}
function notifyChange(){if(vscode){pending=true;sendNext();}else window.dispatchEvent(new Event('visual-dirty'));}
function sendNext(){if(!vscode||!ready||inflight||!pending)return;pending=false;inflight=true;vscode.postMessage({type:'edit',version,text:JSON.stringify(p(),null,2)+'\n'});}
function edit(fn){try{if(history.edit(fn)){notifyChange();render();}}catch(e){status(e.message);}}
function undo(redo){if(redo?history.redo():history.undo()){notifyChange();render();}}
function stop(){playing=false;clearTimeout(timer);}
function render(){
  const focused = root.contains(document.activeElement) ? document.activeElement : null;
  const focusAction = focused?.dataset.action;
  const exportsOpen = root.querySelector('#file-exports')?.open || false;
  const previousFrames = root.querySelector('#frame-tools');
  const framesOpen = previousFrames?.dataset.editor === tab ? previousFrames.open : tab === 'Animation';
  const exportTools = '<details id="file-exports"'+(exportsOpen?' open':'')+'><summary id="export-summary">Export</summary><div class="export-formats">'+
    btn('project','Export project')+btn('png','Export PNG')+btn('sheet','Export sheet')+
    btn('wav','Export WAV')+btn('layoutyaml','Export interface YAML')+'</div></details>';
  clampUI();const d=p(),l=d.layout,m=d.map;
  if(tab==='Tiles'){keyboardX=Math.min(keyboardX,m.width-1);keyboardY=Math.min(keyboardY,m.height-1);}
  else{keyboardX=Math.min(keyboardX,d.width-1);keyboardY=Math.min(keyboardY,d.height-1);}
  const keyboardHelp=tab==='Interface'?'Use the arrow keys to move the selected element. Hold Shift to move 10 pixels.':tab==='Tiles'?'Use the arrow keys to choose a tile cell. Press Space or Enter to place the selected tile.':tab==='Audio'?'Use the Play and Stop buttons to preview audio.':tab==='Scene'?'Scene is a read-only preview. Edit tiles in the Tiles editor.':'Use the arrow keys to choose a pixel. Press Space or Enter to apply the selected tool.';
  root.innerHTML='<h1>Visual Editors</h1><div class="toolbar">'+btn('new','New')+btn('open','Open project')+btn('import','Import asset')+btn('undo','Undo',history.past.length?'':'disabled')+btn('redo','Redo',history.future.length?'':'disabled')+exportTools+'</div><nav aria-label="Editors">'+tabs.map(t=>btn('tab:'+t,t,'aria-pressed="'+(tab===t)+'"')).join('')+'</nav><div class="workspace"><section class="stage"><div class="canvas-frame"><canvas id="canvas" '+(['Audio','Scene'].includes(tab)?'role="img"':'tabindex="0"')+'  aria-label="'+esc(tab)+' preview" aria-describedby="canvas-help"></canvas><span id="cell-cursor" aria-hidden="true" hidden></span></div><p id="canvas-help">'+keyboardHelp+'</p></section><aside class="side" id="side"></aside></div><div id="status" role="status" aria-live="polite"></div>';
  const side=document.querySelector('#side');let html='';
  if(tab==='Palette'||tab==='Pixels'||tab==='Animation'){
    html='<fieldset><legend>Palette</legend><div class="swatches">'+d.palette.map((c,i)=>btn('swatch:'+i,'','class="swatch" aria-label="Color '+i+', '+hex(c)+'" aria-pressed="'+(i===index)+'" style="background:'+hex(c)+'"')).join('')+'</div><label>Color '+index+' <input id="color" type="color" value="'+hex(d.palette[index])+'"></label>'+number('alpha','Alpha',d.palette[index][3],0,255)+btn('addcolor','Add color',d.palette.length>=256?'disabled':'')+'</fieldset>';
    html+='<label>Tool <select id="tool">'+['brush','erase','fill','pick'].map(t=>opt(t,t,tool)).join('')+'</select></label>'+number('zoom','Zoom',zoom,1,16);
    html+='<details id="frame-tools" data-editor="'+tab+'"'+(framesOpen?' open':'')+'><summary id="frame-summary">Frames and layers</summary>';
    html+='<label>Frame <select id="frame">'+d.frames.map((f,i)=>opt(i,i+1,frame)).join('')+'</select></label>'+btn('addframe','Duplicate frame')+btn('removeframe','Remove frame',d.frames.length===1?'disabled':'')+btn('frameleft','Move earlier',frame===0?'disabled':'')+btn('frameright','Move later',frame===d.frames.length-1?'disabled':'')+number('duration','Duration (ms)',d.frames[frame].duration,10,60000)+btn('playframes',playing?'Pause':'Play frames');
    html+='<label>Layer <select id="layer">'+d.frames[frame].layers.map((l,i)=>opt(i,l.name,layer)).join('')+'</select></label>'+btn('addlayer','Add layer')+btn('removelayer','Remove layer',d.frames[frame].layers.length===1?'disabled':'');
    html+='</details>';
  } else if(tab==='Interface'){
    html='<label>Element <select id="element">'+l.elements.map((e,i)=>opt(i,e.id,element)).join('')+'</select></label>'+btn('addelement','Add element')+btn('removeelement','Remove',l.elements.length?'':'disabled');
    if(l.elements.length){const e=l.elements[element];html+='<label>ID <input id="eid" type="text" value="'+esc(e.id)+'"></label>'+number('ex','X',e.x,0,l.width-1)+number('ey','Y',e.y,0,l.height-1)+number('ew','Width',e.width,1,l.width)+number('eh','Height',e.height,1,l.height)+'<label>Color <select id="ec">'+d.palette.map(c=>opt(hex(c),hex(c),e.color)).join('')+'</select></label>';}
    html+='<label>Background <input id="bg" type="color" value="'+l.background+'"></label>';
  } else if(tab==='Tiles'||tab==='Scene'){
    const count=d.width/m.tileWidth*d.height/m.tileHeight;
    html='<label>Layer <select id="maplayer">'+m.layers.map((l,i)=>opt(i,l.name,mapLayer)).join('')+'</select></label>'+btn('addmaplayer','Add layer')+btn('removemaplayer','Remove layer',m.layers.length===1?'disabled':'')+'<label>Tile <select id="tile">'+opt(-1,'Empty',tile)+Array.from({length:Math.min(count,4096)},(_,i)=>opt(i,i,tile)).join('')+'</select></label>'+number('tw','Tile width',m.tileWidth,1,d.width)+number('th','Tile height',m.tileHeight,1,d.height)+btn('tilesizem','Apply tile size')+number('mw','Map columns',m.width,1,128)+number('mh','Map rows',m.height,1,128)+btn('mapresize','Resize map');
    if(tab==='Scene')html+='<small>Layered perspective preview. Edit in Tiles.</small>';
  } else {
    const a=d.audio,dur=a.samples.length/a.channels/a.rate;
    html='<small>'+a.rate+' Hz · '+a.channels+' channel(s) · '+dur.toFixed(3)+' s</small>'+number('start','Trim start (ms)',0,0,Math.ceil(dur*1000))+number('end','Trim end (ms)',Math.ceil(dur*1000),0,Math.ceil(dur*1000))+btn('trim','Trim')+number('gain','Gain (dB)',0,-24,24)+btn('applygain','Apply gain')+btn('playaudio','Play')+btn('stopaudio','Stop');
  }
  side.innerHTML=html;
  draw();
  const nextFocus = focusAction
    ? root.querySelector('[data-action="' + CSS.escape(focusAction) + '"]:enabled')
    : focused?.id && document.getElementById(focused.id);
  if (nextFocus) nextFocus.focus({preventScroll: true});
  else if (focused) root.querySelector('[data-action="tab:' + tab + '"]').focus({preventScroll: true});
}
function canvas(){return document.querySelector('#canvas');}
function setup(w,h,scale){const c=canvas();c.width=w;c.height=h;c.style.width=Math.round(w*scale)+'px';c.style.height='auto';return c.getContext('2d');}
function draw(){
  const d=p(),c=canvas();if(!c)return;
  if(['Palette','Pixels','Animation'].includes(tab)){
    const ctx=setup(d.width,d.height,Math.min(24,Math.max(1,Math.floor(480/Math.max(d.width,d.height))))*zoom);
    const im=ctx.createImageData(d.width,d.height),pix=composite(d,frame);
    pix.forEach((v,i)=>{if(v>=0)im.data.set(d.palette[v],i*4);});ctx.putImageData(im,0,0);view={w:d.width,h:d.height};
  }else if(tab==='Interface'){
    const l=d.layout,ctx=setup(l.width,l.height,Math.min(2,480/l.width));ctx.fillStyle=l.background;ctx.fillRect(0,0,l.width,l.height);
    l.elements.forEach((e,i)=>{ctx.fillStyle=e.color;ctx.fillRect(e.x,e.y,e.width,e.height);ctx.strokeStyle=i===element?'#ffffff':'#70849c';ctx.strokeRect(e.x+.5,e.y+.5,e.width-1,e.height-1);ctx.fillStyle='#fff';ctx.font='12px sans-serif';ctx.fillText(e.id,e.x+3,e.y+14,e.width-6);});view={w:l.width,h:l.height};
  }else if(tab==='Tiles'||tab==='Scene'){
    const m=d.map,tw=m.tileWidth,th=m.tileHeight,cols=d.width/tw,w=m.width*tw,h=m.height*th;
    const scene=tab==='Scene',scale=scene?8:Math.min(20,Math.max(1,Math.floor(480/Math.max(w,h))));
    const cw=scene?(w+h)*2:w,ch=scene?(w+h):h;
    const ctx=setup(cw,ch,scale),pix=composite(d,0);
    const layers=scene?m.layers:[m.layers[mapLayer]];
    layers.forEach((l,z)=>l.tiles.forEach((t,k)=>{if(t<0)return;const gx=k%m.width,gy=Math.floor(k/m.width),sx=(t%cols)*tw,sy=Math.floor(t/cols)*th;
      for(let y=0;y<th;y++)for(let x=0;x<tw;x++){const col=d.palette[pix[(sy+y)*d.width+sx+x]];if(!col||!col[3])continue;ctx.fillStyle='rgba('+col.slice(0,3).join(',')+','+col[3]/255+')';const px=gx*tw+x,py=gy*th+y;if(scene)ctx.fillRect((px-py+h)*2,px+py+2-z*2,2,1);else ctx.fillRect(px,py,1,1);}}));
    view={w,h,tw,th};
  }else{
    const ctx=setup(600,180,1),a=d.audio;ctx.fillStyle='#202838';ctx.fillRect(0,0,600,180);ctx.strokeStyle='#78bbef';ctx.beginPath();const count=a.samples.length/a.channels;
    for(let x=0;x<600;x++){let peak=0;const start=Math.floor(x*count/600),end=Math.max(start+1,Math.floor((x+1)*count/600));for(let i=start;i<end&&i<count;i++)for(let ch=0;ch<a.channels;ch++)peak=Math.max(peak,Math.abs(a.samples[i*a.channels+ch]));const v=peak/32768*85;ctx.moveTo(x,90-v);ctx.lineTo(x,90+v);}ctx.stroke();view={};
  }
  updateCellCursor();
}
function updateCellCursor(){
  const cursor=document.getElementById('cell-cursor');
  const onGrid=['Palette','Pixels','Animation','Tiles'].includes(tab);
  cursor.hidden=!onGrid || !canvas().matches(':focus-visible');
  if(cursor.hidden)return;
  const grid=tab==='Tiles'?p().map:p();
  cursor.style.left=(100*keyboardX/grid.width)+'%';
  cursor.style.top=(100*keyboardY/grid.height)+'%';
  cursor.style.width=(100/grid.width)+'%';
  cursor.style.height=(100/grid.height)+'%';
}
function keyboardEdit(e){
  if(e.target!==canvas()||tab==='Audio'||tab==='Scene')return;
  const dx=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0,dy=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0;
  if(dx||dy){
    e.preventDefault();
    if(tab==='Interface'){
      if(!p().layout.elements.length){status('Add an element to move it.');return;}
      const step=e.shiftKey?10:1;
      edit(d=>{const el=d.layout.elements[element];el.x=Math.max(0,Math.min(d.layout.width-el.width,el.x+dx*step));el.y=Math.max(0,Math.min(d.layout.height-el.height,el.y+step*dy));});
      const moved=p().layout.elements[element];
      status('Moved '+moved.id+' to '+moved.x+', '+moved.y+'.');
    }else{
      const maxX=tab==='Tiles'?Math.max(0,p().map.width-1):view.w-1;
      const maxY=tab==='Tiles'?Math.max(0,p().map.height-1):view.h-1;
      keyboardX=Math.max(0,Math.min(maxX,keyboardX+dx));keyboardY=Math.max(0,Math.min(maxY,keyboardY+dy));
      updateCellCursor();
      status(tab==='Tiles'?'Tile cell '+(keyboardX+1)+', '+(keyboardY+1)+'.':'Pixel '+(keyboardX+1)+', '+(keyboardY+1)+'.');
    }
    return;
  }
  if(e.key!==' '&&e.key!=='Enter')return;
  if(tab==='Interface'||!['Palette','Pixels','Animation','Tiles'].includes(tab))return;
  e.preventDefault();
  if(tab!=='Tiles'&&tool==='pick'){
    index=Math.max(0,composite(p(),frame)[keyboardY*p().width+keyboardX]);render();status('Picked color '+index+'.');return;
  }
  if(tab==='Tiles')edit(d=>{d.map.layers[mapLayer].tiles[keyboardY*d.map.width+keyboardX]=tile;});
  else edit(d=>paint(d,keyboardX,keyboardY));
  status(tab==='Tiles'?'Placed tile at '+(keyboardX+1)+', '+(keyboardY+1)+'.':'Applied '+tool+' at '+(keyboardX+1)+', '+(keyboardY+1)+'.');
}
root.addEventListener('keydown',keyboardEdit);
root.addEventListener('focusin',e=>{if(e.target===canvas())updateCellCursor();});
root.addEventListener('focusout',e=>{if(e.target===canvas())document.getElementById('cell-cursor').hidden=true;});
function coords(e){const r=canvas().getBoundingClientRect();return [Math.max(0,Math.min(view.w-1,Math.floor((e.clientX-r.left)*view.w/r.width))),Math.max(0,Math.min(view.h-1,Math.floor((e.clientY-r.top)*view.h/r.height)))];}
function paint(d,x,y){const a=d.frames[frame].layers[layer].pixels,k=y*d.width+x;if(tool==='pick'){index=Math.max(0,composite(d,frame)[k]);return;}if(tool==='fill'){const old=a[k],v=index;if(old===v)return;const stack=[k];a[k]=v;while(stack.length){const q=stack.pop(),qx=q%d.width;for(const n of [qx?q-1:-1,qx<d.width-1?q+1:-1,q-d.width,q+d.width])if(n>=0&&n<a.length&&a[n]===old){a[n]=v;stack.push(n);}}}else a[k]=tool==='erase'?-1:index;}
root.addEventListener('pointerdown',e=>{
  if(e.target!==canvas()||tab==='Audio'||tab==='Scene')return;
  const [x,y]=coords(e);if(['Palette','Pixels','Animation'].includes(tab)&&tool==='pick'){index=Math.max(0,composite(p(),frame)[y*p().width+x]);render();return;}
  if(tab==='Interface'){const es=p().layout.elements;let i=es.findLastIndex(a=>x>=a.x&&x<a.x+a.width&&y>=a.y&&y<a.y+a.height);if(i<0)return;element=i;}
  drag={doc:structuredClone(p()),x,y,lastX:x,lastY:y,element};canvas().setPointerCapture(e.pointerId);
  if(['Palette','Pixels','Animation'].includes(tab)){paint(drag.doc,x,y);const old=history.current;history.current=drag.doc;draw();history.current=old;}
  if(tab==='Tiles'){const m=drag.doc.map;m.layers[mapLayer].tiles[Math.floor(y/m.tileHeight)*m.width+Math.floor(x/m.tileWidth)]=tile;const old=history.current;history.current=drag.doc;draw();history.current=old;}
});
root.addEventListener('pointermove',e=>{
  if(!drag||e.target!==canvas())return;const [x,y]=coords(e),d=drag.doc;
  if(['Palette','Pixels','Animation'].includes(tab)){const steps=Math.max(Math.abs(x-drag.lastX),Math.abs(y-drag.lastY),1);for(let n=1;n<=steps;n++)paint(d,Math.round(drag.lastX+(x-drag.lastX)*n/steps),Math.round(drag.lastY+(y-drag.lastY)*n/steps));}
  if(tab==='Interface'){const el=d.layout.elements[drag.element];el.x=Math.max(0,Math.min(d.layout.width-el.width,el.x+x-drag.lastX));el.y=Math.max(0,Math.min(d.layout.height-el.height,el.y+y-drag.lastY));}
  if(tab==='Tiles'){const m=d.map;m.layers[mapLayer].tiles[Math.floor(y/m.tileHeight)*m.width+Math.floor(x/m.tileWidth)]=tile;}
  drag.lastX=x;drag.lastY=y;const old=history.current;history.current=d;draw();history.current=old;
});
function finish(){if(!drag)return;const d=drag.doc;drag=null;edit(n=>Object.assign(n,d));}
root.addEventListener('pointerup',finish);root.addEventListener('pointercancel',()=>{drag=null;render();});
const val=id=>document.getElementById(id)?.value;
const num=id=>Number(val(id));
function download(bytes,name,type){const url=URL.createObjectURL(new Blob([bytes],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function exportData(kind){
  const d=p();let bytes,name,type;
  if(kind==='project'){bytes=new TextEncoder().encode(JSON.stringify(d,null,2)+'\n');name='project.visual.json';type='application/json';}
  if(kind==='png'){const palette=structuredClone(d.palette),pixels=composite(d,frame);if(pixels.includes(-1)){let t=palette.findIndex(c=>c[3]===0);if(t<0){if(palette.length>=256)throw Error('No transparent palette slot for empty pixels');t=palette.push([0,0,0,0])-1;}for(let i=0;i<pixels.length;i++)if(pixels[i]===-1)pixels[i]=t;}bytes=encodeIndexedPng(d.width,d.height,pixels,palette);name='frame.png';type='image/png';}
  if(kind==='sheet'){
    const cols=Math.ceil(Math.sqrt(d.frames.length)),rows=Math.ceil(d.frames.length/cols),w=d.width*cols,h=d.height*rows;
    if(w*h>1048576)throw Error('Sprite sheet exceeds size limit');
    const palette=structuredClone(d.palette),pixels=Array(w*h).fill(-1);
    d.frames.forEach((f,i)=>{const src=composite(d,i),ox=(i%cols)*d.width,oy=Math.floor(i/cols)*d.height;
      for(let y=0;y<d.height;y++)for(let x=0;x<d.width;x++)pixels[(oy+y)*w+ox+x]=src[y*d.width+x];});
    let transparent=palette.findIndex(c=>c[3]===0);
    if(pixels.includes(-1)&&transparent<0){if(palette.length>=256)throw Error('No transparent palette slot');transparent=palette.push([0,0,0,0])-1;}
    for(let i=0;i<pixels.length;i++)if(pixels[i]===-1)pixels[i]=transparent;
    bytes=encodeIndexedPng(w,h,pixels,palette);name='sheet.png';type='image/png';
  }
  if(kind==='layoutyaml'){bytes=new TextEncoder().encode(writeInterface(d.layout,d.interfaceSource,d.palette));name='interface.yml';type='application/yaml';}
  if(kind==='wav'){bytes=encodeWav(d.audio);name='audio.wav';type='audio/wav';}
  if(vscode)vscode.postMessage({type:'export',name,bytes:Array.from(bytes)});else download(bytes,name,type);
}
async function importBytes(name,bytes,project){
  try{
    if(bytes.length>16*1024*1024)throw Error('File exceeds 16 MiB');
    if(project){const doc=validate(JSON.parse(new TextDecoder().decode(bytes)));history.reset(doc);frame=layer=mapLayer=element=0;notifyChange();render();return;}
    if(name.toLowerCase().endsWith('.png')){
      const img=await decodeIndexedPng(bytes);
      edit(d=>{d.width=img.width;d.height=img.height;d.palette=img.palette;d.frames=[{duration:120,layers:[{name:'Imported',pixels:img.pixels}]}];
        d.map={width:8,height:6,tileWidth:img.width%4===0?4:1,tileHeight:img.height%4===0?4:1,layers:[{name:'Ground',tiles:Array(48).fill(0)}]};});
      tab='Pixels';frame=layer=0;render();
    }else if(/\.(?:ya?ml|rul)$/i.test(name)){
      const choices=readInterfaces(new TextDecoder().decode(bytes),p().palette);
      const apply=i=>{const c=choices[i];edit(d=>{d.layout=c.layout;d.interfaceSource=c.source;});tab='Interface';element=0;render();status('Imported interface '+c.source.type);};
      if(choices.length===1){apply(0);return;}
      const box=document.querySelector('#status');box.textContent='Choose interface: ';choices.forEach((c,i)=>{const b=document.createElement('button');b.textContent=c.source.type;b.onclick=()=>apply(i);box.append(b);});return;
    }else if(name.toLowerCase().endsWith('.wav')){const audio=decodeWav(bytes);edit(d=>{d.audio=audio;});tab='Audio';render();}
    else throw Error('Choose an indexed PNG or PCM16 WAV');
    status('Imported '+name);
  }catch(e){status(e.message);}
}
function pick(project){
  if(vscode){vscode.postMessage({type:'import',project});return;}
  const input=document.createElement('input');input.type='file';input.accept=project?'.json':'.png,.wav,.yml,.yaml,.rul';
  input.onchange=async()=>{const f=input.files[0];if(!f)return;if(f.size>16*1024*1024){status('File exceeds 16 MiB');return;}await importBytes(f.name,new Uint8Array(await f.arrayBuffer()),project);};input.click();
}
let audioContext,source,playbackGeneration=0;
function stopAudio(){playbackGeneration++;if(source){try{source.stop();}catch{}source=null;}}
async function playAudio(){
  stopAudio();const a=p().audio;if(!a.samples.length){status('Import a WAV first');return;}
  const generation=playbackGeneration;
  audioContext??=new AudioContext();await audioContext.resume();
  if(generation!==playbackGeneration)return;
  const b=audioContext.createBuffer(a.channels,a.samples.length/a.channels,a.rate);
  for(let ch=0;ch<a.channels;ch++){const dst=b.getChannelData(ch);for(let i=0;i<dst.length;i++)dst[i]=a.samples[i*a.channels+ch]/32768;}
  const next=audioContext.createBufferSource();
  next.buffer=b;next.connect(audioContext.destination);
  next.onended=()=>{next.disconnect();if(source===next)source=null;};
  source=next;next.start();
}
function animate(){if(!playing)return;frame=(frame+1)%p().frames.length;render();timer=setTimeout(animate,p().frames[frame].duration);}
root.addEventListener('click',async e=>{
  const action=e.target.closest('button[data-action]')?.dataset.action;if(!action)return;
  try{
    if(action.startsWith('tab:')){stop();stopAudio();tab=action.slice(4);render();return;}
    if(action.startsWith('swatch:')){index=Number(action.slice(7));render();return;}
    if(action==='new'){edit(d=>{for(const k of Object.keys(d))delete d[k];Object.assign(d,createProject());});frame=layer=mapLayer=element=0;render();}
    else if(action==='open'||action==='import')pick(action==='open');
    else if(['project','png','sheet','wav','layoutyaml'].includes(action))exportData(action);
    else if(action==='undo'||action==='redo')undo(action==='redo');
    else if(action==='addcolor')edit(d=>{if(d.palette.length<256)d.palette.push([255,255,255,255]);});
    else if(action==='addframe'){edit(d=>{if(d.frames.length<64)d.frames.splice(frame+1,0,structuredClone(d.frames[frame]));});frame=Math.min(frame+1,p().frames.length-1);render();}
    else if(action==='removeframe'){stop();edit(d=>{if(d.frames.length>1)d.frames.splice(frame,1);});render();}
    else if(action==='frameleft'||action==='frameright'){
      stop();const target=frame+(action==='frameleft'?-1:1);
      if(target>=0&&target<p().frames.length){edit(d=>{const [f]=d.frames.splice(frame,1);d.frames.splice(target,0,f);});frame=target;render();}
    }
    else if(action==='addlayer')edit(d=>{const ls=d.frames[frame].layers;if(ls.length<16)ls.push({name:'Layer '+(ls.length+1),pixels:Array(d.width*d.height).fill(-1)});});
    else if(action==='removelayer')edit(d=>{const ls=d.frames[frame].layers;if(ls.length>1)ls.splice(layer,1);});
    else if(action==='playframes'){if(playing){stop();render();}else{playing=true;render();timer=setTimeout(animate,p().frames[frame].duration);}}
    else if(action==='addelement')edit(d=>{const l=d.layout;let n=1;while(l.elements.some(e=>e.id==='element'+n))n++;l.elements.push({id:'element'+n,x:0,y:0,width:Math.min(32,l.width),height:Math.min(16,l.height),color:'#4e8fb7'});});
    else if(action==='removeelement')edit(d=>{d.layout.elements.splice(element,1);});
    else if(action==='addmaplayer')edit(d=>{const m=d.map;if(m.layers.length<16)m.layers.push({name:'Layer '+(m.layers.length+1),tiles:Array(m.width*m.height).fill(-1)});});
    else if(action==='removemaplayer')edit(d=>{if(d.map.layers.length>1)d.map.layers.splice(mapLayer,1);});
    else if(action==='tilesizem')edit(d=>{d.map.tileWidth=num('tw');d.map.tileHeight=num('th');d.map.layers.forEach(l=>l.tiles.fill(-1));});
    else if(action==='mapresize')edit(d=>{
      const m=d.map,w=num('mw'),h=num('mh');if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>128||h>128)throw Error('Invalid map dimensions');
      for(const l of m.layers){const next=Array(w*h).fill(-1);for(let y=0;y<Math.min(h,m.height);y++)for(let x=0;x<Math.min(w,m.width);x++)next[y*w+x]=l.tiles[y*m.width+x];l.tiles=next;}m.width=w;m.height=h;
    });
    else if(action==='trim')edit(d=>{const audio=d.audio,frames=audio.samples.length/audio.channels;
      const start=num('start'),end=num('end');
      if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start||end>Math.ceil(1000*frames/audio.rate))throw Error('Invalid trim range');
      const first=Math.min(frames,Math.floor(start*audio.rate/1000));
      const last=Math.min(frames,Math.ceil(end*audio.rate/1000));
      audio.samples=audio.samples.slice(first*audio.channels,last*audio.channels);});
    else if(action==='applygain')edit(d=>{const gain=num('gain');if(!Number.isFinite(gain)||gain< -24||gain>24)throw Error('Invalid gain');const k=10**(gain/20);d.audio.samples=d.audio.samples.map(v=>Math.max(-32768,Math.min(32767,Math.round(v*k))));});
    else if(action==='playaudio')await playAudio();
    else if(action==='stopaudio')stopAudio();
  }catch(err){status(err.message);}
});
root.addEventListener('change',e=>{
  const id=e.target.id,v=e.target.value;
  if(id==='tool'){tool=v;return;}if(id==='zoom'){zoom=Math.max(1,Math.min(16,Number(v)||1));render();return;}
  if(id==='frame'||id==='layer'||id==='element'||id==='maplayer'||id==='tile'){
    if(id==='frame'){stop();frame=Number(v);layer=0;}if(id==='layer')layer=Number(v);if(id==='element')element=Number(v);if(id==='maplayer')mapLayer=Number(v);if(id==='tile')tile=Number(v);render();return;
  }
  const value=Number(v);
  edit(d=>{
    if(id==='color')d.palette[index]=[...rgb(v),d.palette[index][3]];
    else if(id==='alpha')d.palette[index][3]=value;
    else if(id==='duration')d.frames[frame].duration=value;
    else if(id==='bg')d.layout.background=v;
    else {const el=d.layout.elements[element];if(!el)return;
      const fields={eid:'id',ex:'x',ey:'y',ew:'width',eh:'height',ec:'color'};if(fields[id])el[fields[id]]=['eid','ec'].includes(id)?v:value;}
  });
});
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!['INPUT','TEXTAREA'].includes(e.target.tagName)){e.preventDefault();undo(e.shiftKey);}});
window.addEventListener('message',e=>{
  const m=e.data;if(!vscode||!m)return;
  if(m.type==='init'||m.type==='conflict'||m.type==='external'){
    try{const doc=validate(JSON.parse(m.text));history.reset(doc);version=m.version;ready=true;inflight=false;pending=false;frame=layer=mapLayer=element=0;render();if(m.type==='conflict')status('Document changed externally. Reloaded current version.');}
    catch(err){ready=false;status('Cannot load document: '+err.message);}
  }else if(m.type==='ack'){version=m.version;inflight=false;sendNext();}
  else if(m.type==='imported')importBytes(m.name,new Uint8Array(m.bytes),m.project);
  else if(m.type==='error'){inflight=false;status(m.message);}
});
render();if(vscode)vscode.postMessage({type:'ready'});
