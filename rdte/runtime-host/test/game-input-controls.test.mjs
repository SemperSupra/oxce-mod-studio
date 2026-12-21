import test from 'node:test';
import assert from 'node:assert/strict';
import { GamepadNavigation } from '../game-input-controls.mjs';
function fixture() {
  const events = [], nav = new GamepadNavigation({
    key:key => events.push(['key',key]), pointer:(...args) => events.push(['pointer',...args]),
    text:() => events.push(['text'])
  });
  const pad = { mapping:'standard', axes:[0,0], buttons:Array.from({length:16}, () => ({pressed:false})) };
  return { events, nav, pad };
}
test('standard gamepad maps navigation, repeats directions and releases pointer', () => {
  const { events, nav, pad } = fixture();
  pad.buttons[0].pressed = true; pad.buttons[12].pressed = true; nav.update(pad, 0);
  nav.update(pad, 100); nav.update(pad, 400);
  assert.deepEqual(events, [['pointer','mousedown',.5,.5],['key','ArrowUp'],['key','ArrowUp']]);
  nav.reset(); assert.deepEqual(events.at(-1), ['pointer','mouseup',.5,.5]);
});
test('deadzone, unsupported mappings, and text button are bounded', () => {
  const { events, nav, pad } = fixture();
  pad.axes = [.1, -.1]; nav.update(pad, 0); nav.update(pad, 20);
  assert.equal(events.length, 0);
  pad.buttons[3].pressed = true; nav.update(pad, 40); nav.update(pad, 60);
  assert.deepEqual(events, [['text']]);
  pad.mapping = ''; nav.update(pad, 80); assert.equal(events.length, 1);
});
