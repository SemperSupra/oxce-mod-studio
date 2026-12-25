import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,validate,History,composite} from '../src/model.js';
import {encodeIndexedPng,decodeIndexedPng,encodeWav,decodeWav} from '../src/codecs.js';
import {readInterfaces,writeInterface} from '../src/interface-yaml.js';
import {load} from 'js-yaml';
test('indexed PNG preserves exact indices, duplicate colors and transparency',async()=>{
  const palette=[[0,0,0,0],[12,34,56,255],[12,34,56,255],[90,80,70,100]],pixels=[0,1,2,3,2,1];
  const bytes=encodeIndexedPng(3,2,pixels,palette);
  assert.deepEqual(await decodeIndexedPng(bytes),{width:3,height:2,palette,pixels});
  const bad=bytes.slice();bad[30]^=1;await assert.rejects(decodeIndexedPng(bad),/CRC/);
});
test('PCM16 WAV mono and stereo roundtrip',()=>{
  for(const channels of [1,2]){
    const a={rate:44100,channels,samples:[-32768,32767,0,1234]};
    assert.deepEqual(decodeWav(encodeWav(a)),a);
  }
  assert.throws(()=>decodeWav(new Uint8Array(44)));
});
test('history, validation and transparent layers',()=>{
  const h=new History(createProject()),before=structuredClone(h.current);
  h.edit(d=>{d.frames[0].layers.push({name:'overlay',pixels:Array(256).fill(-1)});});
  assert.deepEqual(composite(h.current),composite(before));
  assert.equal(h.undo(),true);assert.deepEqual(h.current,before);
  assert.equal(h.redo(),true);assert.equal(h.current.frames[0].layers.length,2);
  assert.throws(()=>h.edit(d=>{d.width=-1;}));validate(h.current);
});
test('interface inheritance, local overrides and unknown fields',()=>{
  const p=createProject(),yaml='interfaces:\n  - type: BASE\n    elements:\n      - id: title\n        pos: [1, 2]\n        size: [30, 12]\n        color: 2\n        custom: 7\n  - type: CHILD\n    parent: BASE\n    elements: []\n';
  const choices=readInterfaces(yaml,p.palette),child=choices[1];
  assert.equal(child.layout.elements[0].x,1);
  child.layout.elements[0].x=4;
  const out=load(writeInterface(child.layout,child.source,p.palette)).interfaces[0];
  assert.equal(out.parent,'BASE');assert.deepEqual(out.elements[0].pos,[4,2]);
  assert.throws(()=>readInterfaces('interfaces: [{type: A, parent: A}]',p.palette),/cycle/);
  assert.throws(()=>readInterfaces('interfaces: &a []',p.palette),/plain YAML/);
});
