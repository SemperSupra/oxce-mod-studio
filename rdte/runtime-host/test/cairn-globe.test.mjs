import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createCairnGlobe, attachInteractions, cairnCycleFrame } from '../cairn-globe.mjs';

const data = JSON.parse(await readFile(fileURLToPath(new URL('../cairn-data.json', import.meta.url)), 'utf8'));
const W = 320, H = 200;
const blank = () => ({ data: new Uint8ClampedArray(W * H * 4), width: W, height: H });

test('baked data carries the full world and public guide only', () => {
  assert.equal(data.terrains.length, 6);
  assert.deepEqual(data.terrains.map(t => t.name), [
    'temperate lowland', 'ochre dryland', 'mineral highland',
    'violet xenoflora', 'teal wetland', 'cold upland',
  ]);
  assert.deepEqual(data.terrains.map(t => t.color), [
    '#769454', '#b69059', '#8199b3', '#9567ba', '#48aa88', '#d8d8c6',
  ]);
  assert.ok(data.polygons.length > 1000, `polygon count ${data.polygons.length}`);
  assert.equal(data.labels.length, 6);
  assert.deepEqual(data.labels.map(l => l.text), data.terrains.map(t => t.name));
  const cairn = data.archive.find(e => e.id === 'STR_SF_ARCHIVE_CAIRN');
  assert.ok(cairn, 'Cairn archive entry present');
  assert.ok(cairn.paragraphs[0].startsWith('Cairn, Kepler-442 system'));
  assert.deepEqual(data.archive.map(e => e.id), ['STR_SF_ARCHIVE_CAIRN', 'STR_SF_ARCHIVE_SERVICE', 'STR_SF_ARCHIVE_INSTRUMENT']);
  assert.equal(data.stars.length, 59);
  assert.deepEqual(data.marker.color, [232, 164, 64]);
});

test('render is deterministic for a fixed view', () => {
  const globe = createCairnGlobe({ data });
  const a = blank(), b = blank();
  globe.render(a);
  globe.render(b);
  assert.deepEqual(a.data, b.data);
});

test('rotating the view changes the picture', () => {
  const globe = createCairnGlobe({ data });
  const a = blank(), b = blank();
  globe.render(a);
  globe.render(b, { lon: 140 });
  assert.notDeepEqual(a.data, b.data);
});

test('land covers a sane share of the disc at the default view', () => {
  const globe = createCairnGlobe({ data });
  const img = blank(), mask = new Uint8Array(W * H);
  globe.render(img, undefined, mask);
  let landPx = 0, discPx = 0;
  for (const m of mask) { if (m) discPx++; if (m === 1) landPx++; }
  const fraction = landPx / discPx;
  assert.ok(fraction > 0.05 && fraction < 0.60, `land fraction ${fraction.toFixed(3)}`);
});

test('terminator shading gives the ocean several brightness steps', () => {
  const globe = createCairnGlobe({ data });
  const img = blank(), mask = new Uint8Array(W * H);
  globe.render(img, undefined, mask);
  const levels = new Set();
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 2) continue;
    const j = i * 4;
    levels.add(Math.round((img.data[j] + img.data[j + 1] + img.data[j + 2]) / 3));
  }
  assert.ok(levels.size >= 3, `ocean brightness steps ${levels.size}`);
});

test('labels project visible on the front face and hidden on the back', () => {
  const globe = createCairnGlobe({ data });
  const view = globe.getView();
  // The temperate-lowland anchor sits near the default view meridian.
  const front = globe.projectLabel(data.labels[0]);
  assert.equal(front.visible, true);
  assert.ok(front.x > 0 && front.x < W && front.y > 0 && front.y < H);
  const back = globe.projectLabel({ text: 'antipode', lon: view.lon + 180, lat: 0 });
  assert.equal(back.visible, false);
  // Projection agrees with the sampler: the front label's pixel is land
  // of its own terrain more often than not is too strong a claim at this
  // resolution, so instead assert the projected point lands inside the disc.
  const dx = front.x - W / 2, dy = front.y - H / 2;
  assert.ok(Math.hypot(dx, dy) < 74, 'front label inside the disc');
});

function stubCanvas() {
  const handlers = new Map();
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: () => {},
  };
  return {
    width: W, height: H,
    getContext: () => ctx,
    addEventListener: (name, fn) => handlers.set(name, fn),
    removeEventListener: (name) => handlers.delete(name),
    fire: (name, event) => handlers.get(name)?.(event),
    has: (name) => handlers.has(name),
  };
}

test('drag rotates, wheel zooms with clamps, keys step the view', () => {
  const globe = createCairnGlobe({ data });
  const canvas = stubCanvas();
  const controls = attachInteractions(canvas, globe, { motionOK: false });
  const before = globe.getView();
  canvas.fire('pointerdown', { button: 0, clientX: 100, clientY: 100 });
  canvas.fire('pointermove', { clientX: 60, clientY: 100 });
  canvas.fire('pointerup', {});
  const afterDrag = globe.getView();
  assert.ok(Math.abs(afterDrag.lon - before.lon) > 5, `drag rotated lon ${before.lon} -> ${afterDrag.lon}`);
  canvas.fire('wheel', { deltaY: -1200, preventDefault() {} });
  assert.equal(globe.getView().zoom, 1.6, 'zoom clamped at max');
  canvas.fire('wheel', { deltaY: 2400, preventDefault() {} });
  assert.equal(globe.getView().zoom, 0.8, 'zoom clamped at min');
  canvas.fire('keydown', { key: 'ArrowRight', preventDefault() {} });
  assert.equal(globe.getView().lon, afterDrag.lon + 6);
  canvas.fire('keydown', { key: 'ArrowDown', preventDefault() {} });
  assert.equal(globe.getView().tilt, 18);
  controls.detach();
  assert.equal(canvas.has('pointerdown'), false);
});

test('auto-rotate never starts when motion is not OK', () => {
  const globe = createCairnGlobe({ data });
  const canvas = stubCanvas();
  let rafCalls = 0;
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => { rafCalls++; return rafCalls; };
  try {
    const controls = attachInteractions(canvas, globe, { motionOK: false });
    assert.equal(rafCalls, 0);
    controls.detach();
  } finally {
    if (original === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = original;
  }
});

// --- Palette cycling --------------------------------------------------------

const twinkle = data.cycles.find(c => c.name === 'star-twinkle');
const lamp = data.cycles.find(c => c.name === 'relay-lamp');
const brightness = ([r, g, b]) => r + g + b;

test('cycle descriptors: rings cover all 59 stars exactly once', () => {
  assert.ok(twinkle && lamp, 'both cycle descriptors baked');
  assert.equal(twinkle.mode, 'forward');
  assert.equal(lamp.mode, 'pingpong');
  assert.deepEqual(twinkle.rings.map(r => r.length), [11, 13, 17]);
  assert.equal(twinkle.ramp.length, 5);
  // The ramp passes through the plate's own star color at factor 1.0.
  assert.deepEqual(twinkle.ramp[3], data.plate.star);
  for (let i = 1; i < twinkle.ramp.length; i++) {
    assert.ok(brightness(twinkle.ramp[i]) >= brightness(twinkle.ramp[i - 1]), 'star ramp brightens monotonically');
  }
  for (const ring of twinkle.rings) {
    assert.equal(ring.pattern.length, ring.length, 'pattern length matches its ring');
    assert.ok(ring.pattern.every(idx => Number.isInteger(idx) && idx >= 0 && idx < twinkle.ramp.length),
      'pattern entries are ramp indices');
  }
  const perRing = [0, 0, 0];
  for (const star of data.stars) {
    assert.equal(star.length, 5, 'star tuple carries [x, y, level, ring, offset]');
    assert.equal(star[2], 3, 'baked level stays 3 (the static render is unchanged)');
    const [, , , ring, offset] = star;
    assert.ok(ring >= 0 && ring < twinkle.rings.length, `ring ${ring} exists`);
    assert.ok(offset >= 0 && offset < twinkle.rings[ring].length, `offset ${offset} inside ring ${ring}`);
    perRing[ring]++;
  }
  assert.equal(perRing.reduce((a, b) => a + b, 0), 59);
  assert.ok(perRing.every(n => n > 0), `every ring used: ${perRing}`);
  // The lamp ramp is authored amber shades through the baked blip color.
  assert.ok(lamp.ramp.length >= 4);
  assert.ok(lamp.ramp.some(c => c[0] === data.marker.color[0] && c[1] === data.marker.color[1] && c[2] === data.marker.color[2]),
    'lamp ramp passes through the baked marker color');
  for (let i = 1; i < lamp.ramp.length; i++) {
    assert.ok(brightness(lamp.ramp[i]) >= brightness(lamp.ramp[i - 1]), 'lamp ramp brightens monotonically');
  }
  for (const c of lamp.ramp) assert.ok(c[0] > c[1] && c[1] > c[2], 'lamp shades stay amber (r > g > b)');
});

test('cycle frame is deterministic: same time, same palette', () => {
  assert.deepEqual(cairnCycleFrame(data, 1234), cairnCycleFrame(data, 1234));
  assert.equal(cairnCycleFrame({ ...data, cycles: undefined }, 100), null);
  const globe = createCairnGlobe({ data });
  assert.equal(globe.hasCycles, true);
  globe.setCycleTime(1234);
  const a = blank(), b = blank();
  globe.render(a);
  globe.render(b);
  assert.deepEqual(a.data, b.data);
});

test('star rotation wraps forward per ring and actually moves', () => {
  const t0 = 350; // mid-step, away from step boundaries
  const base = cairnCycleFrame(data, t0).starColors;
  data.stars.forEach((star, i) => {
    const ringLen = twinkle.rings[star[3]].length;
    const wrapped = cairnCycleFrame(data, t0 + ringLen / twinkle.rate * 1000).starColors;
    assert.deepEqual(wrapped[i], base[i], `star ${i} repeats after its own ring period`);
  });
  const nextStep = cairnCycleFrame(data, t0 + 1000 / twinkle.rate).starColors;
  assert.notDeepEqual(nextStep, base, 'one step later the field has changed');
});

test('lamp ping-pong: endpoints, period, and BlendShift midpoint', () => {
  const span = lamp.ramp.length - 1;
  const at = ms => cairnCycleFrame(data, ms).lampColor;
  assert.deepEqual(at(0), lamp.ramp[0], 'starts at the dim end');
  assert.deepEqual(at(span / lamp.rate * 1000), lamp.ramp[span], 'peaks at the bright end');
  assert.deepEqual(at(2 * span / lamp.rate * 1000), lamp.ramp[0], 'full period returns to dim');
  // Halfway between ramp entries 1 and 2 on the way up, the color is
  // their per-channel midpoint (BlendShift interpolation, +-1 rounding).
  const mid = at(1.5 / lamp.rate * 1000);
  for (let ch = 0; ch < 3; ch++) {
    const want = (lamp.ramp[1][ch] + lamp.ramp[2][ch]) / 2;
    assert.ok(Math.abs(mid[ch] - want) <= 1, `channel ${ch}: ${mid[ch]} vs midpoint ${want}`);
  }
  // Interpolation endpoints are exact: at an integer step the color is
  // the ramp entry itself, untouched.
  assert.deepEqual(at(2 / lamp.rate * 1000), lamp.ramp[2]);
});

test('cycling off renders byte-identical to the static plate', () => {
  const globe = createCairnGlobe({ data });
  const statik = blank();
  globe.render(statik);
  // Same globe with the cycle clock set and then cleared returns to the
  // exact static bytes — reduced motion is this path, and it must not
  // drift from the shipped render.
  globe.setCycleTime(2750);
  const moving = blank();
  globe.render(moving);
  assert.notDeepEqual(moving.data, statik.data, 'cycling visibly changes the plate');
  globe.setCycleTime(null);
  const cleared = blank();
  globe.render(cleared);
  assert.deepEqual(cleared.data, statik.data);
  // Data without descriptors renders the same statics (no cycle path).
  const bare = createCairnGlobe({ data: { ...data, cycles: undefined } });
  assert.equal(bare.hasCycles, false);
  const bareImg = blank();
  bare.render(bareImg);
  assert.deepEqual(bareImg.data, statik.data);
});

test('cycling moves stars and lamp only: the globe mask is untouched', () => {
  const globe = createCairnGlobe({ data });
  const a = blank(), maskA = new Uint8Array(W * H);
  globe.render(a, undefined, maskA);
  globe.setCycleTime(2750);
  const b = blank(), maskB = new Uint8Array(W * H);
  globe.render(b, undefined, maskB);
  assert.deepEqual(maskB, maskA);
  // The marker pixel at its baked center takes the lamp ramp's ends.
  const px = (img, x, y) => [...img.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];
  assert.deepEqual(px(a, data.marker.x, data.marker.y), data.marker.color);
  const peak = createCairnGlobe({ data });
  peak.setCycleTime((lamp.ramp.length - 1) / lamp.rate * 1000);
  const peakImg = blank();
  peak.render(peakImg);
  assert.deepEqual(px(peakImg, data.marker.x, data.marker.y), lamp.ramp[lamp.ramp.length - 1]);
});

test('the interaction loop drives the cycle clock and detach stops it', () => {
  const globe = createCairnGlobe({ data });
  const frames = [];
  const handlers = new Map();
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: img => frames.push(new Uint8ClampedArray(img.data)),
  };
  const canvas = {
    width: W, height: H,
    getContext: () => ctx,
    addEventListener: (name, fn) => handlers.set(name, fn),
    removeEventListener: (name) => handlers.delete(name),
  };
  let savedLoop = null;
  const origRaf = globalThis.requestAnimationFrame;
  const origDoc = globalThis.document;
  globalThis.requestAnimationFrame = cb => { savedLoop = cb; return 1; };
  try {
    const controls = attachInteractions(canvas, globe, { motionOK: true });
    const staticFrame = frames[frames.length - 1];
    savedLoop(1000); // first tick: dt = 0, clock not yet advanced
    savedLoop(1400); // +0.4 s of accumulated cycle time
    const cycledFrame = frames[frames.length - 1];
    assert.notDeepEqual(cycledFrame, staticFrame, 'cycle clock repaints the twinkle');
    // Hidden document: the clock must not advance.
    globalThis.document = { hidden: true };
    const before = frames.length;
    savedLoop(1800);
    assert.equal(frames.length, before, 'no cycle repaint while hidden');
    delete globalThis.document;
    canvas.closest = selector => selector === '[hidden]' ? {} : null;
    savedLoop(1900);
    assert.equal(frames.length, before, 'no hidden cover paint during a game');
    canvas.closest = () => null;
    savedLoop(2000);
    assert.equal(frames.length, before + 1, 'cover resumes after the game');
    controls.detach();
    const atDetach = frames.length;
    savedLoop(2200); // loop callback after detach is a no-op
    assert.equal(frames.length, atDetach, 'detach stops the cycle timer');
    // And the globe is back on its static plate after detach: at the
    // view the loop left it in (auto-rotate moved it), its render is
    // byte-identical to a fresh globe's static render at that view.
    const after = blank();
    globe.render(after);
    const fresh = createCairnGlobe({ data });
    fresh.setView(globe.getView());
    const freshImg = blank();
    fresh.render(freshImg);
    assert.deepEqual(after.data, freshImg.data);
  } finally {
    if (origRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = origRaf;
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
  }
});
