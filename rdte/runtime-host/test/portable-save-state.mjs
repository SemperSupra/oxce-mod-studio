import assert from 'node:assert/strict';
class Element {
 constructor(){this.listeners={};this.hidden=false;this.value='';this.files=[];this.children=[];this.attributes={};}
 addEventListener(k,f){this.listeners[k]=f}
 async fire(k,event={}){return await this.listeners[k]?.({target:this,...event})}
 replaceChildren(){this.children=[]} append(...nodes){this.children.push(...nodes)} setAttribute(k,v){this.attributes[k]=v} focus(){} click(){}
}
const els=new Map();
globalThis.document={getElementById(id){if(!els.has(id))els.set(id,new Element());return els.get(id)},createElement(){return new Element()}};
const handlers={};globalThis.window={addEventListener(k,f){handlers[k]=f}};
globalThis.location={href:'http://localhost/portable-project.html'};
globalThis.confirm=()=>true;
const realTimeout=globalThis.setTimeout;globalThis.setTimeout=()=>0;
await import('../portable-project-ui.mjs');
const el=id=>document.getElementById(id);
el('files').files=[{name:'notes.txt',size:3,arrayBuffer:async()=>new TextEncoder().encode('abc').buffer}];
await el('files').fire('change');
const tick=()=>new Promise(r=>realTimeout(r,50));await tick();
function protectedState(){let prevented=false;handlers.beforeunload({preventDefault(){prevented=true}});return prevented}
assert.equal(protectedState(),true);
await el('save').fire('click');await tick();
assert.equal(protectedState(),true);assert.equal(el('confirm-save').hidden,false);
await el('confirm-save').fire('click');assert.equal(protectedState(),false);
await el('save-zip').fire('click');await tick();
assert.equal(el('confirm-save').hidden,false);
el('files').files=[{name:'other.txt',size:1,arrayBuffer:async()=>Uint8Array.of(42).buffer}];
await el('files').fire('change');await tick();
assert.equal(el('confirm-save').hidden,true);assert.equal(protectedState(),true);
await el('confirm-save').fire('click');assert.equal(protectedState(),true);
// An unapplied draft cannot be represented by an older export acknowledgment.
await el('save').fire('click');await tick();
const edit=el('inventory').children.flatMap(row=>row.children).find(button=>button?.attributes?.['aria-label']==='Edit text notes.txt');
assert.ok(edit);await edit.fire('click');
el('editing-text').value='changed';await el('editing-text').fire('input');
assert.equal(el('confirm-save').hidden,true);assert.equal(protectedState(),true);
await el('confirm-save').fire('click');assert.equal(protectedState(),true);
await el('cancel-edit').fire('click');
assert.equal(protectedState(),true);
// Replacing the list with a verified package invalidates an outstanding confirmation.
await el('save').fire('click');await tick();
assert.equal(el('confirm-save').hidden,false);
const { packProject }=await import('../portable-project.mjs');
const packageText=await packProject([{path:'package.txt',bytes:new TextEncoder().encode('loaded')}]);
el('bundle').files=[{size:packageText.length,text:async()=>packageText}];
await el('bundle').fire('change');await tick();
assert.equal(el('message').textContent,'Package verified and opened.');
assert.equal(el('confirm-save').hidden,true);assert.equal(protectedState(),false);
globalThis.setTimeout=realTimeout;console.log('PASS requested, confirmed, changed, stale confirmation, draft invalidation and package replacement');
