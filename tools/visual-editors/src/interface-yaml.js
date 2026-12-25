import {load,dump,CORE_SCHEMA} from 'js-yaml';
import {clone} from './model.js';
const rgbHex=c=>'#'+c.slice(0,3).map(n=>n.toString(16).padStart(2,'0')).join('');
const check=(v,m)=>{if(!v)throw Error(m);};
export function readInterfaces(text,palette){
  check(text.length<=1048576&&!/[&*][a-zA-Z0-9_-]+|!!|!<|<<\s*:/.test(text),'Only plain YAML without aliases or tags is supported');
  const doc=load(text,{schema:CORE_SCHEMA});
  check(doc&&Array.isArray(doc.interfaces)&&doc.interfaces.length>0&&doc.interfaces.length<=256,'Expected an interfaces list');
  const entries=doc.interfaces, byId=new Map();
  for(const entry of entries){check(entry&&typeof entry.type==='string'&&!byId.has(entry.type),'Interface types must be unique');byId.set(entry.type,entry);}
  function resolve(entry,seen=new Set()){
    check(!seen.has(entry.type),'Interface parent cycle');seen.add(entry.type);
    let elements=new Map();
    if(entry.parent){check(typeof entry.parent==='string'&&byId.has(entry.parent),'Parent interface is not included');elements=resolve(byId.get(entry.parent),seen);}
    check(entry.elements===undefined||Array.isArray(entry.elements),'Invalid interface elements');
    for(const e of entry.elements??[]){check(e&&typeof e.id==='string','Invalid element ID');elements.set(e.id,{...elements.get(e.id),...e});}
    return elements;
  }
  return entries.map(entry=>{
    const merged=resolve(entry),elements=[];
    for(const e of merged.values()){
      check(Array.isArray(e.pos)&&e.pos.length===2&&Array.isArray(e.size)&&e.size.length===2,'Each element needs pos and size');
      const ci=e.color??1;check(Number.isInteger(ci)&&ci>=0&&ci<palette.length,'Load an indexed image with the required palette first');
      elements.push({id:e.id,x:e.pos[0],y:e.pos[1],width:e.size[0],height:e.size[1],color:rgbHex(palette[ci])});
    }
    const layout={width:320,height:200,background:'#202838',elements};
    const source={type:entry.type,entry:clone(entry),baseline:clone(elements),inherited:[...merged.keys()].filter(id=>!(entry.elements??[]).some(e=>e.id===id))};
    return {layout,source};
  });
}
export function writeInterface(layout,source,palette){
  const entry=source?clone(source.entry):{type:'VISUAL_INTERFACE',elements:[]};
  const originals=new Map((entry.elements??[]).map(e=>[e.id,e]));
  const baseline=new Map((source?.baseline??[]).map(e=>[e.id,e]));
  const inherited=new Set(source?.inherited??[]);
  const current=new Set(layout.elements.map(e=>e.id));
  for(const id of inherited)check(current.has(id),'Removing inherited elements cannot be represented safely');
  const out=[];
  for(const e of layout.elements){
    const old=baseline.get(e.id);
    if(inherited.has(e.id)&&old&&JSON.stringify(old)===JSON.stringify(e))continue;
    const raw=clone(originals.get(e.id)??{id:e.id});
    if(!old||e.x!==old.x||e.y!==old.y)raw.pos=[e.x,e.y];
    if(!old||e.width!==old.width||e.height!==old.height)raw.size=[e.width,e.height];
    if(!old||e.color!==old.color){const ci=palette.findIndex(c=>rgbHex(c)===e.color.toLowerCase());check(ci>=0,'Element color must match a palette entry');raw.color=ci;}
    out.push(raw);
  }
  entry.elements=out;return dump({interfaces:[entry]},{schema:CORE_SCHEMA,noRefs:true,lineWidth:100});
}
