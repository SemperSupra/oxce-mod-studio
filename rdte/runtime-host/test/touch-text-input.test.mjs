import test from 'node:test';
import assert from 'node:assert/strict';
import { bindTouchTextInput, textKeySequence, specialKeySequence } from '../touch-text-input.mjs';

function fixture() {
  const elements = Object.fromEntries([
    'text-keyboard-toggle', 'text-keyboard', 'game-text', 'game-text-form',
    'game-text-error', 'game-text-send', 'game-text-backspace', 'game-text-escape',
    'game-text-close', 'canvas'
  ].map(id => [id, {
    hidden: false, value: '', textContent: '', attributes: {}, listeners: {}, focused: false,
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    focus() { this.focused = true; },
    fire(type, event = {}) { this.listeners[type]?.(event); }
  }]));
  const sent = [];
  const events = {};
  const view = { addEventListener(type, fn) { events[type] = fn; } };
  const controls = bindTouchTextInput({ getElementById: id => elements[id], defaultView:view },
    sequence => sent.push(sequence), { autoOpen:() => true });
  return { elements, controls, sent, events };
}

test('touch text entry opens only during play and submits once', () => {
  const { elements: e, controls, sent } = fixture();
  assert.equal(e['text-keyboard-toggle'].hidden, true);
  e['text-keyboard-toggle'].fire('click');
  assert.equal(e['text-keyboard'].hidden, true);
  controls.setAvailable(true);
  e['text-keyboard-toggle'].fire('click');
  assert.equal(e['text-keyboard-toggle'].attributes['aria-expanded'], 'true');
  assert.equal(e['game-text'].focused, true);
  e['game-text'].value = 'Base 7';
  let prevented = false;
  e['game-text-form'].fire('submit', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(sent, [textKeySequence('Base 7'), specialKeySequence('Enter')]);
  assert.equal(e['game-text'].value, '');
  assert.equal(e['text-keyboard'].hidden, true);
  assert.equal(e.canvas.focused, true);
});

test('unsupported input remains editable and is never partially sent', () => {
  const { elements: e, controls, sent } = fixture();
  controls.setAvailable(true);
  e['text-keyboard-toggle'].fire('click');
  e['game-text'].value = 'Base 🛰';
  e['game-text-send'].fire('click');
  assert.equal(sent.length, 0);
  assert.equal(e['game-text'].value, 'Base 🛰');
  assert.match(e['game-text-error'].textContent, /printable/);
  controls.setAvailable(false);
  assert.equal(e['game-text'].value, '');
  assert.equal(e['text-keyboard'].hidden, true);
});

test('native input events stay in the panel and special keys flush pending text', () => {
  const { elements: e, controls, sent } = fixture();
  controls.setAvailable(true);
  e['text-keyboard-toggle'].fire('click');
  let stopped = 0;
  for (const type of ['keydown', 'keypress', 'keyup']) {
    e['text-keyboard'].fire(type, { stopPropagation() { stopped++; } });
  }
  assert.equal(stopped, 3);
  e['game-text'].value = 'A';
  e['game-text-backspace'].fire('click');
  e['game-text-escape'].fire('click');
  assert.deepEqual(sent, [textKeySequence('A'), specialKeySequence('Backspace'), specialKeySequence('Escape')]);
  assert.throws(() => textKeySequence('x'.repeat(129)));
  assert.throws(() => specialKeySequence('F24'));
});

test('engine focus opens the text field and replaces its prior value before Enter', () => {
  const { elements:e, controls, sent, events } = fixture();
  controls.setAvailable(true);
  events['oxce-text-focus']({ detail:{ id:7, focused:true, value:'Old', constraint:0 } });
  assert.equal(e['text-keyboard'].hidden, false);
  assert.equal(e['game-text'].value, 'Old');
  e['game-text'].value = 'New';
  e['game-text-form'].fire('submit', { preventDefault() {} });
  assert.deepEqual(sent[0], [...specialKeySequence('End'),
    ...Array.from({length:3}, () => specialKeySequence('Backspace')).flat(), ...textKeySequence('New')]);
  assert.deepEqual(sent[1], specialKeySequence('Enter'));
  events['oxce-text-focus']({ detail:{ id:7, focused:false } });
  assert.equal(e['text-keyboard'].hidden, true);
});
test('stale blur does not close a newer field and invalid input sends nothing', () => {
  const { elements:e, controls, sent, events } = fixture();
  controls.setAvailable(true);
  events['oxce-text-focus']({ detail:{ id:1, focused:true, value:'A' } });
  events['oxce-text-focus']({ detail:{ id:2, focused:true, value:'B' } });
  events['oxce-text-focus']({ detail:{ id:1, focused:false } });
  assert.equal(e['text-keyboard'].hidden, false);
  e['game-text'].value = '🛰';
  e['game-text-send'].fire('click');
  assert.equal(sent.length, 0);
});
