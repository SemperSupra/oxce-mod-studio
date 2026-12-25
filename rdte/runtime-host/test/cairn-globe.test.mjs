import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createCairnGlobe, attachInteractions } from '../cairn-globe.mjs';

const data = JSON.parse(await readFile(fileURLToPath(new URL('../cairn-data.json', import.meta.url)), 'utf8'));
const W = 320, H = 200;
const blank = () => ({ data: new Uint8ClampedArray(W * H * 4), width: W, height: H });

test('baked data carries the full world and lore corpus', () => {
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
  assert.ok(data.archive.length >= 30, `archive entries ${data.archive.length}`);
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
