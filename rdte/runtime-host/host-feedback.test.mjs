import test from 'node:test';
import assert from 'node:assert/strict';
import { observeBrowserHost, createLoadFeedback, cedarHostOptions } from './host-feedback.mjs';

test('touch and hybrid devices preserve observed capabilities', () => {
  const host = { navigator: { maxTouchPoints: 5 }, isSecureContext: true, WebAssembly: {},
    indexedDB: {}, visualViewport: {}, document: { createElement() {} },
    matchMedia: query => ({ matches: query === '(any-pointer: coarse)' }) };
  const touch = observeBrowserHost(host);
  assert.equal(touch.touchPreferred, true);
  assert.equal(touch.physicalKeyboard, 'unknown');
  assert.ok(touch.host.includes('pointer.touch'));
  host.matchMedia = query => ({ matches: query.startsWith('(any-pointer:') });
  const hybrid = observeBrowserHost(host);
  assert.equal(hybrid.touchPreferred, false);
  assert.ok(hybrid.host.includes('pointer.touch') && hybrid.host.includes('pointer.fine'));
  assert.equal(observeBrowserHost({}).host.length, 0);
});

test('loading reports measured work, ready, failure and stops heartbeat', () => {
  const elements = Object.fromEntries(['load-feedback','load-phase','load-progress','load-elapsed'].map(id =>
    [id, { hidden:true, dataset:{}, textContent:'', removeAttribute(name) { delete this[name]; }, scrollIntoView() {} }]));
  let now = 0, tick, stopped = 0;
  const clock = { performance: { now: () => now }, setInterval: fn => { tick = fn; return 1; },
    clearInterval: () => { stopped++; } };
  const feedback = createLoadFeedback({ getElementById: id => elements[id] }, clock);
  feedback.begin(); now = 3200; tick();
  assert.match(elements['load-elapsed'].textContent, /3s/);
  feedback.phase('Checking', 3, 5);
  assert.equal(elements['load-progress'].value, 3);
  assert.equal(elements['load-progress'].max, 5);
  feedback.phase('Checking', 6, 5);
  assert.equal(elements['load-progress'].value, undefined);
  feedback.ready('Ready'); assert.equal(elements['load-feedback'].dataset.state, 'ready');
  assert.equal(stopped, 1);
  feedback.begin(); feedback.fail(); assert.equal(elements['load-feedback'].dataset.state, 'error');
  feedback.dismiss(); assert.equal(elements['load-feedback'].hidden, true);
});

test('Cedar options require independent admission', () => {
  const observed = observeBrowserHost({ navigator: { maxTouchPoints: 1 } });
  assert.throws(() => cedarHostOptions(observed, { job:'play' }));
  const options = cedarHostOptions(observed, { job:'play', admittedRelease:'release-1', admittedProfiles:['touch'] });
  assert.deepEqual(options.host, observed.host);
  assert.notEqual(options.host, observed.host);
  assert.deepEqual(options.admittedProfiles, ['touch']);
});

import { probeWebGL } from './host-feedback.mjs';
test('graphics preflight rejects lost contexts and missing shaders', () => {
  const doc = gl => ({ createElement: () => ({ getContext: () => gl }) });
  assert.equal(probeWebGL(doc(null)), false);
  assert.equal(probeWebGL(doc({ isContextLost: () => true })), false);
  assert.equal(probeWebGL(doc({ isContextLost: () => false, createShader: () => null })), false);
  let released = false;
  const gl = { VERTEX_SHADER: 1, isContextLost: () => false, createShader: () => ({}), deleteShader() {},
    getExtension: () => ({ loseContext() { released = true; } }) };
  assert.equal(probeWebGL(doc(gl)), true); assert.equal(released, true);
});

test('the browser launch keeps its software fallback when WebGL is unavailable', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('./app.mjs', import.meta.url), 'utf8');
  assert.match(app, /const graphicsAvailable = probeWebGL\(document\)/);
  assert.doesNotMatch(app, /if \(!probeWebGL\(document\)\)/);
});


import { classifyRuntimeMessage, createToasts, TOAST_TIMEOUTS } from './host-feedback.mjs';

function fakeToastDocument() {
  function element(tag) {
    return {
      tagName: tag.toUpperCase(), children: [], dataset: {}, hidden: false,
      textContent: '', className: '', attributes: {}, listeners: {}, _parent: null,
      classList: { classes: new Set(), add(name) { this.classes.add(name); } },
      setAttribute(name, value) { this.attributes[name] = value; },
      getAttribute(name) { return this.attributes[name]; },
      append(...kids) { for (const kid of kids) { kid._parent = this; this.children.push(kid); } },
      remove() { const p = this._parent; if (p) { const i = p.children.indexOf(this); if (i >= 0) p.children.splice(i, 1); this._parent = null; } },
      addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); },
      dispatch(type, event = {}) { for (const fn of this.listeners[type] ?? []) fn(event); },
      contains(node) { return node === this || this.children.includes(node); },
    };
  }
  const region = element('div');
  return { region, document: { getElementById: id => id === 'runtime-toasts' ? region : null,
    createElement: tag => element(tag) } };
}
function fakeToastClock() {
  let now = 0, seq = 1; const timers = new Map();
  return {
    performance: { now: () => now },
    setTimeout(fn, ms) { const id = seq++; timers.set(id, { fn, at: now + ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let next = null;
        for (const [id, t] of timers) if (t.at <= target && (!next || t.at < next.at)) next = { id, ...t };
        if (!next) break;
        timers.delete(next.id); now = next.at; next.fn();
      }
      now = target;
    },
  };
}
const toastChild = (toast, cls) => toast.children.find(c => c.className.split(' ').includes(cls));

test('runtime message classification maps channels and patterns to levels', () => {
  // The known-benign emscripten timing line stays a warning, as the old bar counted it.
  assert.equal(classifyRuntimeMessage({ channel: 'stderr',
    message: 'emscripten_set_main_loop_timing: Cannot set timing mode 0 for renderer' }), 'warning');
  assert.equal(classifyRuntimeMessage({ channel: 'stderr', message: 'Error: failed to open file' }), 'error');
  assert.equal(classifyRuntimeMessage({ channel: 'stdout', message: 'Exception thrown: see the console' }), 'error');
  assert.equal(classifyRuntimeMessage({ channel: 'stderr', message: 'fatal: out of memory' }), 'error');
  assert.equal(classifyRuntimeMessage({ channel: 'stdout', message: 'Warning: deprecated option' }), 'warning');
  assert.equal(classifyRuntimeMessage({ channel: 'stderr', message: 'cannot create directory' }), 'warning');
  assert.equal(classifyRuntimeMessage({ channel: 'stderr', message: 'SDL video: using software renderer' }), 'info');
  assert.equal(classifyRuntimeMessage({ channel: 'stdout', message: 'Geoscape time advanced' }), 'debug');
  // Parity with the old counter bar: every message it matched still surfaces.
  for (const word of ['error', 'fatal', 'abort', 'aborted', 'exception', 'warn', 'warning', 'cannot', 'failed'])
    assert.ok(['error', 'warning'].includes(
      classifyRuntimeMessage({ channel: 'stdout', message: `engine said ${word} here` })), word);
});

test('toasts auto-dismiss on per-level timeouts', () => {
  assert.deepEqual({ ...TOAST_TIMEOUTS }, { debug: 4000, info: 5000, warning: 8000, error: 15000 });
  for (const [level, ms] of Object.entries(TOAST_TIMEOUTS)) {
    const { document, region } = fakeToastDocument();
    const clock = fakeToastClock();
    const toasts = createToasts(document, clock);
    toasts.show(level, 'sample ' + level);
    assert.equal(region.children.length, 1, level);
    assert.equal(region.children[0].dataset.level, level);
    clock.advance(ms - 1); assert.equal(region.children.length, 1, level);
    clock.advance(1); assert.equal(region.children.length, 0, level);
  }
});

test('toasts dismiss manually and stay gone', () => {
  const { document, region } = fakeToastDocument();
  const clock = fakeToastClock();
  const toasts = createToasts(document, clock);
  toasts.show('warning', 'dismiss me');
  toastChild(region.children[0], 'toast-close').dispatch('click');
  assert.equal(region.children.length, 0);
  clock.advance(60000);
  assert.equal(region.children.length, 0);
});

test('identical repeats aggregate with a count and a reset timer', () => {
  const { document, region } = fakeToastDocument();
  const clock = fakeToastClock();
  const toasts = createToasts(document, clock);
  toasts.show('warning', 'same line');
  clock.advance(7000);
  toasts.show('warning', 'same line');
  toasts.show('warning', 'same line');
  assert.equal(region.children.length, 1);
  const count = toastChild(region.children[0], 'toast-count');
  assert.equal(count.textContent, '×3');
  assert.equal(count.hidden, false);
  clock.advance(7999); assert.equal(region.children.length, 1);
  clock.advance(1); assert.equal(region.children.length, 0);
});

test('toast timers pause on hover and on focus inside the toast', () => {
  const { document, region } = fakeToastDocument();
  const clock = fakeToastClock();
  const toasts = createToasts(document, clock);
  toasts.show('info', 'hover me');
  const toast = region.children[0];
  clock.advance(3000);
  toast.dispatch('mouseenter');
  clock.advance(10000); assert.equal(region.children.length, 1);
  toast.dispatch('mouseleave');
  clock.advance(1999); assert.equal(region.children.length, 1);
  clock.advance(1); assert.equal(region.children.length, 0);
  toasts.show('info', 'focus me');
  const focused = region.children[0];
  focused.dispatch('focusin');
  clock.advance(10000); assert.equal(region.children.length, 1);
  focused.dispatch('focusout', { relatedTarget: toastChild(focused, 'toast-close') });
  clock.advance(10000); assert.equal(region.children.length, 1);
  focused.dispatch('focusout', { relatedTarget: null });
  clock.advance(5000); assert.equal(region.children.length, 0);
});

test('overflow collapses into one summary toast that points at the log', () => {
  const { document, region } = fakeToastDocument();
  const clock = fakeToastClock();
  let viewed = 0;
  const toasts = createToasts(document, clock, { onViewLog: () => viewed++ });
  for (let i = 1; i <= 6; i++) toasts.show('info', 'message ' + i);
  assert.equal(toasts.visibleCount(), 4);
  assert.equal(toasts.overflowCount(), 2);
  const summary = region.children.find(c => c.classList.classes.has('toast-summary'));
  assert.ok(summary);
  assert.match(toastChild(summary, 'toast-message').textContent, /\+2 more messages/);
  toastChild(summary, 'toast-view-log').dispatch('click');
  assert.equal(viewed, 1);
  clock.advance(5000);
  assert.equal(region.children.length, 0);
  assert.equal(toasts.overflowCount(), 0);
});

test('clear empties all toasts for a new session', () => {
  const { document, region } = fakeToastDocument();
  const clock = fakeToastClock();
  const toasts = createToasts(document, clock);
  toasts.show('error', 'boom');
  toasts.show('info', 'note');
  toasts.show('info', 'note'); // aggregates, still one toast
  assert.equal(region.children.length, 2);
  toasts.clear();
  assert.equal(region.children.length, 0);
  assert.equal(toasts.visibleCount(), 0);
  clock.advance(60000);
  assert.equal(region.children.length, 0);
});

test('the workshop page surfaces toasts instead of the persistent counter bar', async () => {
  const { readFile } = await import('node:fs/promises');
  const page = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  const app = await readFile(new URL('./app.mjs', import.meta.url), 'utf8');
  assert.match(page, /id="runtime-toasts"/);
  assert.doesNotMatch(page, /runtime-alert|log-alert/);
  assert.match(page, /id="view-runtime-log"/);
  assert.match(app, /createToasts\(document/);
  assert.match(app, /classifyRuntimeMessage\(row\)/);
  assert.doesNotMatch(app, /runtimeWarnings/);
});

import { describeSessionEnd, bindGameViewport } from './host-feedback.mjs';
test('end feedback distinguishes normal exits, no saves, validation, failure and persistence conflicts', () => {
  const ok = { exitCode: 0, saves: [{ path: 'example.asav' }] };
  assert.equal(describeSessionEnd({ mode: 'play', result: ok }).title, 'Game session ended');
  assert.match(describeSessionEnd({ mode: 'play', result: ok }).detail, /kept in this browser/);
  assert.match(describeSessionEnd({ mode: 'play', result: { exitCode:0, saves:[] } }).detail, /No saved game/);
  assert.equal(describeSessionEnd({ mode: 'validate', result: ok }).title, 'Validation complete');
  assert.equal(describeSessionEnd({ mode: 'play', result: { exitCode:1, error:'runtime failure' } }).kind, 'error');
  assert.equal(describeSessionEnd({ mode: 'play', result:ok, persistenceFailed:true }).kind, 'warning');
  assert.equal(describeSessionEnd({ mode: 'play', result:ok, saveConflict:true }).kind, 'warning');
  assert.equal(describeSessionEnd({ mode: 'play', result:ok, preferenceConflict:true }).kind, 'warning');
});
test('viewport follows native drawing dimensions without changing the engine buffer', () => {
  const canvas = { width:640, height:400 };
  let aspect, callback, options, disconnected = false;
  const stage = { style: { setProperty(name, value) { assert.equal(name, '--game-aspect'); aspect = value; } } };
  class Observer { constructor(fn) { callback = fn; } observe(target, opts) { assert.equal(target, canvas); options = opts; } disconnect() { disconnected = true; } }
  const fitted = bindGameViewport(canvas, stage, Observer);
  assert.equal(aspect, '1.6');
  assert.deepEqual(options.attributeFilter, ['width', 'height']);
  canvas.width = 800; canvas.height = 600; callback();
  assert.equal(aspect, String(800/600)); assert.deepEqual(canvas, { width:800,height:600 });
  canvas.height = 0; assert.equal(fitted.refresh(), false); assert.equal(aspect, String(800/600));
  fitted.disconnect(); assert.equal(disconnected, true);
});

test('visual viewport shrink fits presentation without changing native screen size', () => {
  const values = new Map(), canvas = { width: 3440, height: 1440 };
  const host = { visualViewport: { height: 680 } };
  const stage = { style: { setProperty(k,v) { values.set(k,v); }, removeProperty(k) { values.delete(k); } } };
  const fit = bindGameViewport(canvas, stage, null, host);
  assert.equal(values.get('--game-visible-height'), '680px');
  host.visualViewport.height = 140; fit.refresh();
  assert.equal(values.get('--game-visible-height'), '140px');
  assert.deepEqual(canvas, { width:3440,height:1440 });
  host.visualViewport.height = 0; fit.refresh();
  assert.ok(!values.has('--game-visible-height'));
});
