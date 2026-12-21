import test from 'node:test';
import assert from 'node:assert/strict';
import { bindCedarInputBridge } from '../cedar-input-bridge.mjs';
test('only active, valid hints are projected and observations do not claim widget identity', () => {
  const window = new EventTarget(), events = [];
  window.addEventListener('cedar-text-focus', event => events.push(event.detail));
  const bridge = bindCedarInputBridge(window);
  const hint = detail => window.dispatchEvent(new CustomEvent('oxce-sdl-text-focus', {detail}));
  hint({serial:1,focused:true}); assert.equal(events.length,0);
  bridge.setAvailable(true); hint({serial:1,focused:true});
  hint({serial:2,focused:true}); hint({serial:1,focused:false});
  assert.equal(events.length,2);
  assert.deepEqual(bridge.observation(), {focusHint:'observed',widgetIdentity:'unavailable',textValue:'unavailable'});
  bridge.setAvailable(false); assert.equal(events.at(-1).focused,false);
  assert.equal(events.at(-1).id,2);
});
