const MAX_PIXELS = 1048576;
const MAX_BYTES = 16 * 1024 * 1024;
const assert = (condition, message) => { if (!condition) throw Error(message); };
const u32 = n => new Uint8Array([n >>> 24,n >>> 16,n >>> 8,n]);
const concat = parts => { const out = new Uint8Array(parts.reduce((n,p)=>n+p.length,0)); let i=0; for(const p of parts){out.set(p,i);i+=p.length;} return out; };
const crcTable = Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc(b){let c=0xffffffff;for(const x of b)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function chunk(type,data){const body=concat([new TextEncoder().encode(type),data]);return concat([u32(data.length),body,u32(crc(body))]);}
function zlibStored(data){
  const blocks=[new Uint8Array([0x78,0x01])];let a=1,b=0;
  for(let i=0;i<data.length;i++){a=(a+data[i])%65521;b=(b+a)%65521;}
  for(let i=0;i<data.length||i===0;i+=65535){const p=data.subarray(i,i+65535),n=p.length;blocks.push(new Uint8Array([i+n>=data.length?1:0,n,n>>>8,~n,~n>>>8]),p);}
  blocks.push(u32(((b<<16)|a)>>>0));return concat(blocks);
}
export function encodeIndexedPng(width,height,pixels,palette){
  assert(Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0&&width*height<=MAX_PIXELS,'Invalid image dimensions');
  assert(palette.length>=1&&palette.length<=256&&pixels.length===width*height,'Invalid indexed image');
  const raw=new Uint8Array((width+1)*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const v=pixels[y*width+x];assert(Number.isInteger(v)&&v>=0&&v<palette.length,'Invalid palette index');raw[y*(width+1)+x+1]=v;}
  const rgb=new Uint8Array(palette.length*3),alpha=new Uint8Array(palette.length);
  palette.forEach((c,i)=>{assert(Array.isArray(c)&&c.length===4&&c.every(v=>Number.isInteger(v)&&v>=0&&v<=255),'Invalid palette');rgb.set(c.slice(0,3),i*3);alpha[i]=c[3];});
  const ihdr=concat([u32(width),u32(height),new Uint8Array([8,3,0,0,0])]);
  return concat([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('PLTE',rgb),chunk('tRNS',alpha),chunk('IDAT',zlibStored(raw)),chunk('IEND',new Uint8Array())]);
}
function paeth(a,b,c){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
export async function decodeIndexedPng(input){
  const bytes=new Uint8Array(input);assert(bytes.length<=MAX_BYTES&&bytes.length>=33,'Invalid PNG size');
  assert([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v),'Invalid PNG signature');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let pos=8,w,h,depth,pal,alpha,idat=[],ended=false;
  while(pos+12<=bytes.length){
    const len=view.getUint32(pos),end=pos+12+len;assert(end<=bytes.length,'Truncated PNG');
    const type=new TextDecoder().decode(bytes.subarray(pos+4,pos+8)),data=bytes.subarray(pos+8,pos+8+len);
    assert(crc(bytes.subarray(pos+4,pos+8+len))===view.getUint32(pos+8+len),'PNG CRC mismatch');
    if(type==='IHDR'){assert(pos===8&&len===13,'Invalid PNG header');w=view.getUint32(pos+8);h=view.getUint32(pos+12);depth=data[8];assert(data[9]===3&&[1,2,4,8].includes(depth)&&data[10]===0&&data[11]===0&&data[12]===0,'Only non-interlaced indexed PNG is supported');assert(w&&h&&w*h<=MAX_PIXELS,'PNG dimensions exceed limit');}
    else if(type==='PLTE')pal=data;
    else if(type==='tRNS')alpha=data;
    else if(type==='IDAT')idat.push(data);
    else if(type==='IEND'){ended=true;break;}
    else if((bytes[pos+4]&32)===0)throw Error('Unsupported critical PNG chunk: '+type);
    pos=end;
  }
  assert(ended&&w&&pal&&pal.length%3===0&&pal.length>0&&pal.length<=768&&idat.length,'Incomplete indexed PNG');
  const palette=[];for(let i=0;i<pal.length;i+=3)palette.push([pal[i],pal[i+1],pal[i+2],alpha?.[i/3]??255]);
  const stride=Math.ceil(w*depth/8),expected=(stride+1)*h;
  const stream=new Blob([concat(idat)]).stream().pipeThrough(new DecompressionStream('deflate'));
  const reader=stream.getReader();const parts=[];let total=0;
  while(true){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>expected){await reader.cancel();throw Error('PNG expansion exceeds limit');}parts.push(value);}
  assert(total===expected,'Invalid PNG scanline length');const raw=concat(parts),rows=new Uint8Array(stride*h),pixels=new Uint8Array(w*h),mask=(1<<depth)-1;
  for(let y=0;y<h;y++){const f=raw[y*(stride+1)];assert(f<=4,'Invalid PNG filter');for(let x=0;x<stride;x++){
    const a=x?rows[y*stride+x-1]:0,b=y?rows[(y-1)*stride+x]:0,c=x&&y?rows[(y-1)*stride+x-1]:0;
    const pred=[0,a,b,Math.floor((a+b)/2),paeth(a,b,c)][f];rows[y*stride+x]=(raw[y*(stride+1)+1+x]+pred)&255;
  }
  for(let x=0;x<w;x++){const bit=x*depth;const v=(rows[y*stride+(bit>>>3)]>>>(8-depth-(bit&7)))&mask;assert(v<palette.length,'PNG palette index out of range');pixels[y*w+x]=v;}}
  return {width:w,height:h,palette,pixels:Array.from(pixels)};
}
export function decodeWav(input){
  const b=new Uint8Array(input);assert(b.length>=44&&b.length<=MAX_BYTES,'Invalid WAV size');
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength),str=(i,n)=>String.fromCharCode(...b.subarray(i,i+n));
  assert(str(0,4)==='RIFF'&&str(8,4)==='WAVE','Invalid WAV');let fmt,data;
  for(let p=12;p+8<=b.length;){const n=v.getUint32(p+4,true);assert(p+8+n<=b.length,'Truncated WAV');if(str(p,4)==='fmt '){assert(n>=16,'Invalid WAV format');fmt={format:v.getUint16(p+8,true),channels:v.getUint16(p+10,true),rate:v.getUint32(p+12,true),bits:v.getUint16(p+22,true)};}if(str(p,4)==='data')data=b.subarray(p+8,p+8+n);p+=8+n+(n&1);}
  assert(fmt&&data&&fmt.format===1&&fmt.bits===16&&[1,2].includes(fmt.channels)&&fmt.rate>=8000&&fmt.rate<=192000&&data.length%(2*fmt.channels)===0,'Only mono/stereo PCM16 WAV is supported');
  const d=new DataView(data.buffer,data.byteOffset,data.byteLength),samples=[];for(let i=0;i<data.length;i+=2)samples.push(d.getInt16(i,true));
  return {rate:fmt.rate,channels:fmt.channels,samples};
}
export function encodeWav(audio){
  const {rate,channels,samples}=audio;assert([1,2].includes(channels)&&samples.length%channels===0&&samples.length*2<=MAX_BYTES-44,'Invalid audio');
  const b=new Uint8Array(44+samples.length*2),v=new DataView(b.buffer),str=(i,s)=>{for(let j=0;j<s.length;j++)b[i+j]=s.charCodeAt(j);};
  str(0,'RIFF');v.setUint32(4,b.length-8,true);str(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,rate,true);v.setUint32(28,rate*channels*2,true);v.setUint16(32,channels*2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,samples.length*2,true);
  samples.forEach((s,i)=>v.setInt16(44+i*2,Math.max(-32768,Math.min(32767,Math.round(s))),true));return b;
}
