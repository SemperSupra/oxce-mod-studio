import test from 'node:test';
import assert from 'node:assert/strict';
import { bindTouchTextInput, textKeySequence, specialKeySequence } from '../touch-text-input.mjs';

function fixture() {
  const elements = Object.fromEntries([
    'text-keyboard-toggle', 'text-keyboard', 'game-text', 'game-text-form',
    'game-text-error', 'game-text-send', 'game-text-submit', 'game-text-backspace',
    'game-text-escape', 'game-text-close', 'canvas'
  ].map(id => [id, {
    hidden:false, value:'', textContent:'', attributes:{}, listeners:{}, focused:false,
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    focus() { this.focused = true; },
    fire(type, event = {}) { return this.listeners[type]?.(event); }
  }]));
  const events = {}, sent = [];
  const view = { addEventListener(type, fn) { events[type] = fn; },
    requestAnimationFrame(fn) { queueMicrotask(fn); } };
  const controls = bindTouchTextInput({ getElementById:id => elements[id], defaultView:view },
    sequence => sent.push(sequence), { autoOpen:() => true });
  return { elements, controls, sent, events };
}
const drain = () => new Promise(resolve => setImmediate(resolve));
test('manual text entry opens only during play and submits once', async () => {
  const { elements:e, controls, sent } = fixture();
  assert.equal(e['text-keyboard-toggle'].hidden, true);
  controls.setAvailable(true); e['text-keyboard-toggle'].fire('click');
  e['game-text'].value = 'Base 7';
  e['game-text-form'].fire('submit', { preventDefault() {} }); await drain();
  assert.deepEqual(sent, [textKeySequence('Base 7'), specialKeySequence('Enter')]);
  assert.equal(e['text-keyboard'].hidden, true);
});
test('unsupported input is never partially sent', async () => {
  const { elements:e, controls, sent, events } = fixture();
  controls.setAvailable(true);
  events['cedar-text-focus']({ detail:{id:1,focused:true} });
  e['game-text'].value = 'Base 🛰';
  await e['game-text-send'].fire('click');
  assert.equal(sent.length, 0); assert.match(e['game-text-error'].textContent, /printable/);
});
test('focus hint opens native input and explicitly replaces before Enter', async () => {
  const { elements:e, controls, sent, events } = fixture();
  controls.setAvailable(true);
  events['cedar-text-focus']({ detail:{id:7,focused:true} });
  assert.equal(e['text-keyboard'].hidden, false);
  assert.equal(e['game-text-submit'].textContent, 'Replace and Enter');
  e['game-text'].value = 'New';
  await controls.submit();
  assert.deepEqual(sent[0], specialKeySequence('End'));
  assert.equal(sent.flat().filter(x => x.type === 'keydown' && x.key === 'Backspace').length, 256);
  assert.deepEqual(sent.at(-1), specialKeySequence('Enter'));
  assert.equal(e['text-keyboard'].hidden, true);
});
test('focus loss aborts a replacement and stale blur does not close a newer field', async () => {
  const { elements:e, controls, sent, events } = fixture();
  controls.setAvailable(true);
  events['cedar-text-focus']({ detail:{id:1,focused:true} });
  events['cedar-text-focus']({ detail:{id:2,focused:true} });
  events['cedar-text-focus']({ detail:{id:1,focused:false} });
  assert.equal(e['text-keyboard'].hidden, false);
  e['game-text'].value = 'New';
  const pending = controls.submit();
  events['cedar-text-focus']({ detail:{id:2,focused:false} });
  await pending;
  assert.equal(sent.flat().some(x => x.key === 'Enter'), false);
  assert.throws(() => textKeySequence('x'.repeat(129)));
  assert.throws(() => specialKeySequence('F24'));
});

test('ModLab preloads the current value and clears only its measured length', async () => {
  const { elements:e, controls, sent, events } = fixture();
  controls.setAvailable(true);
  events['cedar-text-focus']({ detail:{id:3,focused:true,source:'modlab-textedit',value:'Old',length:3} });
  assert.equal(e['game-text'].value, 'Old');
  e['game-text'].value = 'New';
  await controls.submit();
  assert.equal(sent.flat().filter(x => x.type === 'keydown' && x.key === 'Backspace').length, 3);
  assert.deepEqual(sent.at(-1), specialKeySequence('Enter'));
});
test('sending a focused value clears the host field and Enter does not erase it', async () => {
  const { elements:e, controls, sent, events } = fixture();
  controls.setAvailable(true);
  events['cedar-text-focus']({ detail:{id:4,focused:true,source:'modlab-textedit',value:'Old',length:3} });
  e['game-text'].value = 'New';
  await e['game-text-send'].fire('click');
  assert.equal(e['game-text'].value, '');
  const before = sent.length;
  await controls.submit();
  assert.deepEqual(sent.slice(before), [specialKeySequence('Enter')]);
});
test('deliberately clearing a prefilled field replaces it with an empty value', async () => {
  const { elements:e, controls, sent, events } = fixture();
  controls.setAvailable(true);
  events['cedar-text-focus']({ detail:{id:6,focused:true,source:'modlab-textedit',value:'Old',length:3} });
  e['game-text'].value = '';
  e['game-text'].fire('input');
  await controls.submit();
  assert.equal(sent.flat().filter(x => x.type === 'keydown' && x.key === 'Backspace').length, 3);
  assert.deepEqual(sent.at(-1), specialKeySequence('Enter'));
});
test('closing the panel cancels a pending replacement', async () => {
  const { elements:e, controls, sent, events } = fixture();
  controls.setAvailable(true);
  events['cedar-text-focus']({ detail:{id:5,focused:true} });
  e['game-text'].value = 'New';
  const pending = controls.submit();
  e['game-text-close'].fire('click');
  await pending;
  assert.equal(sent.flat().some(x => x.key === 'Enter'), false);
  assert.equal(e['text-keyboard'].hidden, true);
});
