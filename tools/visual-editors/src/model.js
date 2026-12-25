export const SCHEMA='visual-editors/v1';
export const clone=x=>structuredClone(x);
export function createProject(){
  const palette=[[0,0,0,0],[32,40,60,255],[78,143,183,255],[236,185,91,255],[230,235,240,255]];
  const width=16,height=16,pixels=Array.from({length:width*height},(_,i)=>{const x=i%width,y=Math.floor(i/width);return x>2&&x<13&&y>2&&y<13?((x+y)%4===0?3:2):0;});
  return {schema:SCHEMA,palette,width,height,frames:[{duration:120,layers:[{name:'Layer 1',pixels}]}],
    layout:{width:320,height:200,background:'#202838',elements:[{id:'title',x:16,y:12,width:120,height:24,color:'#4e8fb7'},{id:'panel',x:16,y:48,width:180,height:80,color:'#20283c'}]},
    map:{width:8,height:6,tileWidth:4,tileHeight:4,layers:[{name:'Ground',tiles:Array.from({length:48},(_,i)=>i%4)}]},
    audio:{rate:44100,channels:1,samples:[]}};
}
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const color=s=>typeof s==='string'&&/^#[0-9a-f]{6}$/i.test(s);
function fail(s){throw Error('Invalid project: '+s);}
export function validate(p){
  if(!p||p.schema!==SCHEMA)fail('schema');
  if(!Array.isArray(p.palette)||p.palette.length<1||p.palette.length>256||p.palette.some(c=>!Array.isArray(c)||c.length!==4||c.some(n=>!int(n,0,255))))fail('palette');
  if(!int(p.width,1,1024)||!int(p.height,1,1024)||p.width*p.height>262144)fail('image dimensions');
  if(!Array.isArray(p.frames)||!int(p.frames.length,1,64))fail('frames');
  let total=0;
  for(const f of p.frames){if(!int(f.duration,10,60000)||!Array.isArray(f.layers)||!int(f.layers.length,1,16))fail('frame');
    for(const l of f.layers){total+=p.width*p.height;if(total>4194304||typeof l.name!=='string'||!Array.isArray(l.pixels)||l.pixels.length!==p.width*p.height||l.pixels.some(n=>!int(n,-1,p.palette.length-1)))fail('layer pixels');}}
  const l=p.layout;if(!l||!int(l.width,1,2048)||!int(l.height,1,2048)||!color(l.background)||!Array.isArray(l.elements)||l.elements.length>256)fail('layout');
  const ids=new Set();for(const e of l.elements){if(typeof e.id!=='string'||!e.id||e.id.length>80||ids.has(e.id)||!int(e.x,0,l.width-1)||!int(e.y,0,l.height-1)||!int(e.width,1,l.width-e.x)||!int(e.height,1,l.height-e.y)||!color(e.color))fail('layout element');ids.add(e.id);}
  const m=p.map;if(!m||!int(m.width,1,128)||!int(m.height,1,128)||!int(m.tileWidth,1,p.width)||!int(m.tileHeight,1,p.height)||p.width%m.tileWidth||p.height%m.tileHeight||!Array.isArray(m.layers)||!int(m.layers.length,1,16))fail('map');
  if(m.width*m.tileWidth>2048||m.height*m.tileHeight>2048||(m.width*m.tileWidth)*(m.height*m.tileHeight)>1048576)fail('map preview dimensions');
  const count=(p.width/m.tileWidth)*(p.height/m.tileHeight);
  for(const layer of m.layers)if(typeof layer.name!=='string'||!Array.isArray(layer.tiles)||layer.tiles.length!==m.width*m.height||layer.tiles.some(n=>!int(n,-1,count-1)))fail('map layer');
  const a=p.audio;if(!a||!int(a.rate,8000,192000)||![1,2].includes(a.channels)||!Array.isArray(a.samples)||a.samples.length>2097152||a.samples.length%a.channels||a.samples.some(n=>!int(n,-32768,32767)))fail('audio');
  return p;
}
export function composite(p,frame=0){
  const out=Array(p.width*p.height).fill(-1);
  for(const l of p.frames[frame].layers)for(let i=0;i<out.length;i++){const v=l.pixels[i];if(v>=0&&(out[i]===-1||p.palette[v][3]>0))out[i]=v;}
  return out;
}
export class History{
  constructor(p){this.current=clone(validate(p));this.past=[];this.future=[];}
  edit(fn){const next=clone(this.current);fn(next);validate(next);if(JSON.stringify(next)===JSON.stringify(this.current))return false;
    this.past.push(this.current);if(this.past.length>24)this.past.shift();this.current=next;this.future=[];return true;}
  undo(){if(!this.past.length)return false;this.future.push(this.current);this.current=this.past.pop();return true;}
  redo(){if(!this.future.length)return false;this.past.push(this.current);this.current=this.future.pop();return true;}
  reset(p){this.current=clone(validate(p));this.past=[];this.future=[];}
}
