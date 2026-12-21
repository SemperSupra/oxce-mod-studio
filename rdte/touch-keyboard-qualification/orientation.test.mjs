import test from 'node:test';
import assert from 'node:assert/strict';
import { viewportFailures, roundTrips, androidOrientationFailures } from './orientation.mjs';
const portrait = { width:390, height:844 }, landscape = { width:844,height:390 };
const base = { width:640,height:400 };
const good = (v=portrait) => ({ viewport:{...v}, visual:{left:0,top:0,...v},
  backing:{...base}, canvas:{left:0,top:0,width:320,height:200}, documentWidth:v.width,
  hit:[true,true,true] });
test('portrait and landscape fit and preserve backing', () => {
  for (const v of [portrait,landscape]) assert.deepEqual(viewportFailures(good(v),v,base),[]);
});
test('two round trips and restoration', () => assert.deepEqual(roundTrips(portrait,true),
  [portrait,landscape,portrait,landscape,portrait,portrait]));
test('desktop restores original after two narrow round trips', () => {
  const original={width:1440,height:1100}; assert.deepEqual(roundTrips(original,false),
    [portrait,landscape,portrait,landscape,portrait,original]);
});
test('square or invalid initial viewport is refused', () => {
  assert.throws(()=>roundTrips({width:400,height:400},true),/Square/);
  assert.throws(()=>roundTrips({width:0,height:400},true),/Invalid/);
});
for (const [label, change, error] of [
  ['native framebuffer enlarged', s=>{s.backing.width=1280}, 'backing-changed'],
  ['wide canvas squeezed', s=>{s.canvas.width=200}, 'aspect-distorted'],
  ['cropped vertically', s=>{s.canvas.top=700}, 'canvas-clipped'],
  ['cropped horizontally', s=>{s.canvas.left=-3}, 'canvas-clipped'],
  ['visual viewport smaller than layout', s=>{s.visual.width=300}, 'canvas-clipped'],
  ['overlay intercepts touch', s=>{s.hit[1]=false}, 'canvas-obscured'],
  ['root horizontal overflow', s=>{s.documentWidth=450}, 'horizontal-overflow'],
  ['stale orientation evidence', s=>{s.viewport={...landscape}}, 'viewport-mismatch'],
  ['nonfinite geometry', s=>{s.canvas.height=NaN}, 'invalid-geometry'],
  ['zero backing', s=>{s.backing.width=0}, 'invalid-geometry'],
]) test(label, () => { const s=good();change(s);assert.ok(viewportFailures(s,portrait,base).includes(error)); });
test('missing canvas is not a pass',()=>assert.deepEqual(viewportFailures(null,portrait,base),['canvas-missing']));

const androidSample = (kind, v) => ({...good(v), screenOrientation:{type:kind + '-primary', angle:kind === 'portrait' ? 0 : 90}});
test('Android direction and fitted geometry, portrait and landscape', () => {
  assert.deepEqual(androidOrientationFailures(androidSample('portrait',portrait),'portrait',base),[]);
  assert.deepEqual(androidOrientationFailures(androidSample('landscape',landscape),'landscape',base),[]);
});
test('Android stale viewport and screen orientation cannot pass', () => {
  const stale = androidSample('portrait',portrait);
  const failures = androidOrientationFailures(stale,'landscape',base);
  assert.ok(failures.includes('wrong-viewport-direction'));
  assert.ok(failures.includes('screen-orientation-not-observed'));
});
test('Android missing screen orientation cannot pass', () =>
  assert.ok(androidOrientationFailures(good(portrait),'portrait',base).includes('screen-orientation-not-observed')));
test('Android matching orientation cannot hide bad hit geometry', () => {
  const s = androidSample('landscape',landscape); s.hit[1] = false;
  assert.ok(androidOrientationFailures(s,'landscape',base).includes('canvas-obscured'));
});
