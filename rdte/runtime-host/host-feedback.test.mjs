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
