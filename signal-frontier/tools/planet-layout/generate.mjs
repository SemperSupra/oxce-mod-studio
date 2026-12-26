// Original deterministic planet-layout authoring RDTE, independent of engine source.
// Latitude positive south; the source test mirrors Globe::getPolygonFromLonLat.
import fs from 'node:fs';
import path from 'node:path';
const cfg={
  "rifted-continents": [
    [
      0,
      -8,
      44,
      35,
      18
    ],
    [
      117,
      -22,
      51,
      39,
      -20
    ],
    [
      220,
      20,
      45,
      33,
      23
    ],
    [
      309,
      42,
      26,
      17,
      -20
    ],
    [
      71,
      35,
      24,
      17,
      30
    ],
    [
      54,
      8,
      11,
      8,
      0
    ],
    [
      169,
      24,
      11,
      8,
      20
    ],
    [
      257,
      -34,
      17,
      12,
      10
    ],
    [
      333,
      -43,
      12,
      9,
      0
    ]
  ],
  "island-arcs": [
    [
      0,
      -6,
      39,
      32,
      12
    ],
    [
      117,
      -23,
      48,
      35,
      -24
    ],
    [
      225,
      33,
      27,
      19,
      23
    ],
    [
      292,
      -25,
      26,
      17,
      -15
    ],
    [
      64,
      29,
      25,
      17,
      20
    ],
    [
      170,
      5,
      17,
      11,
      20
    ],
    [
      185,
      20,
      12,
      8,
      30
    ],
    [
      201,
      35,
      11,
      8,
      20
    ],
    [
      319,
      34,
      14,
      9,
      25
    ],
    [
      337,
      25,
      10,
      7,
      20
    ],
    [
      82,
      -46,
      16,
      10,
      0
    ],
    [
      260,
      4,
      17,
      12,
      0
    ],
    [
      150,
      -48,
      10,
      7,
      0
    ]
  ],
  "crescent-supercontinent": [
    [
      0,
      -8,
      45,
      35,
      15
    ],
    [
      46,
      -19,
      43,
      32,
      6
    ],
    [
      91,
      -28,
      43,
      32,
      -12
    ],
    [
      132,
      -10,
      42,
      31,
      35
    ],
    [
      107,
      24,
      34,
      30,
      -12
    ],
    [
      66,
      36,
      32,
      23,
      -22
    ],
    [
      223,
      16,
      31,
      26,
      15
    ],
    [
      285,
      -30,
      27,
      22,
      -12
    ],
    [
      311,
      37,
      20,
      15,
      20
    ],
    [
      187,
      -40,
      14,
      10,
      0
    ]
  ]
};
const names=["temperate lowland","ochre dryland","mineral highland","violet xenoflora","teal wetland","cold upland"], groups=[9,7,4,6,10,1], colors=["#769454","#b69059","#8199b3","#9567ba","#48aa88","#d8d8c6"], rad=Math.PI/180;
function field(lon,lat,plates){
 let h=-10;const z=lat*rad;
 for(const [clon,clat,a,b,rot] of plates){
 const dx=(((lon-clon+540)%360)-180)*Math.cos((lat+clat)*rad/2),dy=lat-clat,t=rot*rad;
 const u=dx*Math.cos(t)+dy*Math.sin(t),v=-dx*Math.sin(t)+dy*Math.cos(t);
 h=Math.max(h,1-(u/a)**2-(v/b)**2);
 }
 const x=Math.cos(z)*Math.cos(lon*rad),y=Math.cos(z)*Math.sin(lon*rad),p=Math.sin(z);
 const rough=0.11*Math.sin(13*x+9*y+7*p)+0.085*Math.sin(23*y-17*p+3*x)+0.04*Math.sin(47*x-27*y+15*p);
 return Math.min(h+rough,(64-Math.abs(lat))/8);
}

function classify(lon,lat,h){
 const x=lon*rad,y=lat*rad;
 const ridge=Math.sin(6*x+4*y)+0.55*Math.cos(11*x-8*y);
 const heat=23-0.63*Math.abs(lat)-9*Math.max(0,h-0.4);
 const moisture=0.66-0.28*Math.max(0,h)+0.2*Math.sin(3*x+2*y)+0.12*Math.cos(8*x-5*y)-0.16*Math.max(0,1-Math.abs(Math.abs(lat)-28)/15);
 if(heat< -4) return 5;
 if(h>0.6&&ridge>0.35) return 2;
 if(moisture>0.55&&Math.sin(4*x-7*y)>0.42) return 3;
 if(moisture<0.35) return 1;
 if(moisture>0.67) return 4;
 return 0;
}

function clip(tri){
 let out=[];
 for(let j=0;j<tri.length;j++){
 const a=tri[j],b=tri[(j+1)%tri.length];
 if(a[2]>0)out.push(a);
 if((a[2]>0)!=(b[2]>0)){
 const t=a[2]/(a[2]-b[2]);out.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),0]);
 }
 }
 return out;
}

function round(x){return Math.round(x*10000)/10000;}

function area(poly){let s=0;for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];s+=a[0]*b[1]-b[0]*a[1];}return Math.abs(s)/2;}

function world(id){
 const plates=cfg[id];if(!plates)throw Error("unknown layout");
 const polys=[];const step=5;
 function add(p){
 if(p.length<3||p.length>4)return;
 p=p.map(v=>[round(v[0]),round(v[1])]);
 if(area(p)<0.0001||new Set(p.map(v=>v.join(","))).size!==p.length)return;
 const lon=p.reduce((s,v)=>s+v[0],0)/p.length,lat=p.reduce((s,v)=>s+v[1],0)/p.length;
 polys.push([classify(lon,lat,field(lon,lat,plates)),...p.flat()]);
 }
 for(let lat=-65;lat<65;lat+=step)for(let lon=0;lon<360;lon+=step){
 const a=[lon,lat,field(lon,lat,plates)],b=[lon+step,lat,field(lon+step,lat,plates)],c=[lon+step,lat+step,field(lon+step,lat+step,plates)],d=[lon,lat+step,field(lon,lat+step,plates)];
 if([a,b,c,d].every(v=>v[2]>0))add([a,b,c,d]);else{add(clip([a,b,c]));add(clip([a,c,d]));}
 }
 return polys;
}

function polygonAt(polys,lon,lat){
 // The pinned OXCE test projects each polygon around the query and uses
 // an odd/even crossing test. Longitude wrap is handled by trig.
 const sl=Math.sin(lat*rad),cl=Math.cos(lat*rad);
 for(const p of polys){
 let xy=[],ok=true;
 for(let j=1;j<p.length;j+=2){
 const l=(p[j]-lon)*rad,t=p[j+1]*rad,z=cl*Math.cos(t)*Math.cos(l)+sl*Math.sin(t);
 if(z<0.75){ok=false;break;}xy.push([Math.cos(t)*Math.sin(l),cl*Math.sin(t)-sl*Math.cos(t)*Math.cos(l)]);
 }
 if(!ok)continue;
 let odd=false;
 for(let j=0;j<xy.length;j++){let [x,y]=xy[j],[x2,y2]=xy[(j+1)%xy.length];if((y>0)!=(y2>0)&&0<(x2-x)*(-y)/(y2-y)+x)odd=!odd;}
 if(odd)return p[0];
 }return -1;
}

function metrics(id,polys){
 let land=0,total=0,biomes=Array(6).fill(0);const grid=[];
 for(let j=0;j<36;j++){let row=[];const lat=-87.5+5*j,w=Math.cos(lat*rad);for(let i=0;i<72;i++){const lon=2.5+5*i;let b=polygonAt(polys,lon,lat);row.push(b);total+=w;if(b>=0){land+=w;biomes[b]+=w;}}grid.push(row);}
 const components=[],seen=new Set();for(let j=0;j<36;j++)for(let i=0;i<72;i++){const k=j*72+i;if(grid[j][i]<0||seen.has(k))continue;let q=[[i,j]],weight=0;seen.add(k);for(let n=0;n<q.length;n++){const [x,y]=q[n];weight+=Math.cos((-87.5+5*y)*rad);for(const [xx,yy] of [[(x+71)%72,y],[(x+1)%72,y],[x,y-1],[x,y+1]])if(yy>=0&&yy<36&&grid[yy][xx]>=0&&!seen.has(yy*72+xx)){seen.add(yy*72+xx);q.push([xx,yy]);}}components.push(weight);}
 const start=polygonAt(polys,0.2,0.2);
 // Choose an ocean test point in the actual 640x400 default orthographic
 // view, not a possibly marginal lat/lon point. Require 24 screen pixels
 // of sampled clearance to absorb engine rounding and coastline edges.
 function project(x,y){
  const u=(x-256)/180,v=(y-200)/180;
  if(u*u+v*v>=0.9)return null;
  return [(Math.atan2(u,Math.sqrt(1-u*u-v*v))/rad+360)%360,Math.asin(v)/rad];
 }
 let ocean=null,oceanProbePixels=null;
 for(let y=80;y<=350&&!ocean;y+=10)for(let x=100;x<=410&&!ocean;x+=10){
  const c=project(x,y);if(!c||polygonAt(polys,...c)>=0)continue;
  let ok=true;for(let a=0;a<360;a+=45){
   const q=project(x+24*Math.cos(a*rad),y+24*Math.sin(a*rad));
   if(!q||polygonAt(polys,...q)>=0){ok=false;break;}
  }
  if(ok){ocean=c;oceanProbePixels=[x,y];}
 }
 const starts=cfg[id].map(p=>[p[0],p[1]]).filter(([x,y])=>polygonAt(polys,x+0.1,y+0.1)>=0);
 return {id,polygons:polys.length,landPercent:round(100*land/total),components:components.length,majorLandmasses:components.filter(w=>w/land>0.05).length,largestLandmassPercent:round(100*Math.max(...components)/land),biomePercent:biomes.map(w=>round(100*w/land)),baseStart:[0.2,0.2,start],oceanProbe:ocean,oceanProbePixels,interiorSites:starts,method:"5-degree sampled spherical area; source-derived OXCE point test; not native play or climate simulation"};
}

function textureBytes(){
 const out=[];
 for(let zoom=0;zoom<3;zoom++)for(let id=0;id<6;id++)for(let y=0;y<32;y++)for(let x=0;x<32;x++){
 const scale=[2,4,8][zoom],u=x/scale,v=y/scale;
 const a=Math.sin(u*1.7+v*0.9+id*2)+0.65*Math.cos(v*1.8-u*0.7);
 const shade=a>0.7?1:a< -0.75?4:2;
 out.push(groups[id]*16+shade);
 }return Uint8Array.from(out);
}

function paletteBytes(base){
 if(base.length!==3870)throw Error("expected five 774-byte palette banks");
 let out=Uint8Array.from(base);
 // The stock ocean shadow path addresses all 32 entries at 192..223.
 for(let i=0;i<32;i++){const f=(31-i)/31;out[3*(192+i)]=Math.round(3+5*f);out[3*(192+i)+1]=Math.round(7+20*f);out[3*(192+i)+2]=Math.round(12+28*f);}
 return out;
}

// Terrain-lane slice 0: the Geoscape texture -> Battlescape terrain wiring.
// Only textures 0 and 4 carry criteria in this slice. The other textures are
// declared out of scope for the slice and keep an empty list until their own
// slices land; the engine then falls back to the first terrain in the mod's
// registry, which is the declared fallback (SF_RELAY). Weights are per-draw
// shares within a texture.
const terrainCriteria={0:[["SF_RELAY",100]],4:[["SF_RELAY_FIELD",100]]};
function textureLines(name,i){
 const criteria=terrainCriteria[i];
 if(!criteria)return ["    - id: "+i,"      terrain: [] # "+name];
 return ["    - id: "+i,"      terrain: # "+name,...criteria.flatMap(([terrain,weight])=>["        - name: "+terrain,"          weight: "+weight])];
}

function rules(polys){
 return ["# Original planetary layout; south-positive engine latitude.","globe:","  countryColor: 18","  cityColor: 49","  baseColor: 33","  lineColor: 49","  oceanPalette: 12","  oceanShading: true","  polygons:",...polys.map(p=>"    - ["+p.join(", ")+"]"),"  textures:",...names.flatMap((n,i)=>textureLines(n,i)),""].join("\n");
}

function svg(id,polys){
 let s='<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="540" viewBox="0 0 360 180"><rect width="360" height="180" fill="#184e78"/>';
 for(const p of polys){let pts=[];for(let i=1;i<p.length;i+=2)pts.push(p[i]+","+(90+p[i+1]));s+='<polygon points="'+pts.join(" ")+'" fill="'+colors[p[0]]+'" stroke="'+colors[p[0]]+'" stroke-width=".08"/>';}
 return s+'</svg>\n';
}
const [id,palette,out]=process.argv.slice(2);
if(!id||!palette||!out)throw Error('usage: node generate.mjs LAYOUT INPUT_PALETTES.DAT NEW_OUTPUT_DIR');
const p=world(id),m=metrics(id,p);
if(m.baseStart[2]<0||!m.oceanProbe||m.landPercent<20||m.landPercent>52||m.biomePercent.some(x=>!x))throw Error('layout admission failed');
fs.mkdirSync(out,{recursive:false});
fs.writeFileSync(path.join(out,'12-planet.rul'),rules(p));
fs.writeFileSync(path.join(out,'TEXTURE.DAT'),textureBytes());
fs.writeFileSync(path.join(out,'PALETTES.DAT'),paletteBytes(fs.readFileSync(palette)));
fs.writeFileSync(path.join(out,'map.svg'),svg(id,p));
fs.writeFileSync(path.join(out,'metrics.json'),JSON.stringify(m,null,2)+'\n');
console.log(JSON.stringify(m));
