// Generic canvas navigation. No game-specific action bindings.
import { specialKeySequence, dispatchGameKeys } from './touch-text-input.mjs';

const directions = [[12,'ArrowUp'], [13,'ArrowDown'], [14,'ArrowLeft'], [15,'ArrowRight']];
const clamp = n => Math.max(0, Math.min(1, n));
const deadzone = n => Math.abs(n || 0) < .22 ? 0 : Math.sign(n) * (Math.abs(n) - .22) / .78;
const pressed = (pad, n) => !!pad.buttons[n]?.pressed;

export class GamepadNavigation {
  constructor({ key, pointer, text }) {
    this.key = key; this.pointer = pointer; this.text = text;
    this.x = .5; this.y = .5; this.down = false; this.held = new Map(); this.last = null;
  }
  reset() {
    if (this.down) this.pointer('mouseup', this.x, this.y);
    this.down = false; this.held.clear(); this.last = null;
  }
  update(pad, time) {
    if (!pad || pad.mapping !== 'standard') { this.reset(); return; }
    const elapsed = this.last === null ? 0 : Math.min(50, Math.max(0, time - this.last));
    this.last = time;
    const dx = deadzone(pad.axes[0]), dy = deadzone(pad.axes[1]);
    if (dx || dy) {
      this.x = clamp(this.x + dx * elapsed * .00055);
      this.y = clamp(this.y + dy * elapsed * .00075);
      this.pointer('mousemove', this.x, this.y);
    }
    const click = pressed(pad, 0);
    if (click !== this.down) {
      this.down = click; this.pointer(click ? 'mousedown' : 'mouseup', this.x, this.y);
    }
    const actions = [...directions, [1,'Escape'], [2,'Enter'], [3,'Text'], [4,'BackTab'], [5,'Tab']];
    for (const [button, action] of actions) {
      if (!pressed(pad, button)) { this.held.delete(button); continue; }
      const previous = this.held.get(button);
      const repeats = button >= 12;
      if (previous === undefined || repeats && time >= previous) {
        if (action === 'Text') this.text(); else this.key(action);
        this.held.set(button, time + (previous === undefined ? 380 : 95));
      }
    }
  }
}

export function bindGameInputControls(document, textInput) {
  const win = document.defaultView, get = id => document.getElementById(id);
  const canvas = get('canvas'), padPanel = get('virtual-pad'), padToggle = get('virtual-pad-toggle');
  const gamepadToggle = get('gamepad-toggle'), status = get('gamepad-status'), cursor = get('gamepad-cursor');
  let available = false, enabled = false, frame = null, textButtons = new Set();
  const key = name => {
    if (name === 'BackTab') {
      dispatchGameKeys(canvas, [
        {type:'keydown', key:'Shift', code:'ShiftLeft', keyCode:16, shiftKey:true},
        ...specialKeySequence('Tab').map(e => ({...e, shiftKey:true})),
        {type:'keyup', key:'Shift', code:'ShiftLeft', keyCode:16, shiftKey:false}
      ]);
    } else dispatchGameKeys(canvas, specialKeySequence(name));
  };
  const pointer = (type, x, y) => {
    const rect = canvas.getBoundingClientRect();
    const buttons = type === 'mousedown' || type === 'mousemove' && pointerState.down ? 1 : 0;
    if (type === 'mousedown') pointerState.down = true;
    if (type === 'mouseup') pointerState.down = false;
    cursor.style.left = (x * 100) + '%'; cursor.style.top = (y * 100) + '%';
    canvas.dispatchEvent(new win.MouseEvent(type, { bubbles:true, cancelable:true, button:0,
      buttons:type === 'mousedown' ? 1 : type === 'mouseup' ? 0 : buttons,
      clientX:rect.left + x * rect.width, clientY:rect.top + y * rect.height }));
  };
  const pointerState = { down:false };
  const controller = new GamepadNavigation({ key, pointer, text:() => textInput.open() });
  const findPad = () => {
    try { return [...(win.navigator.getGamepads?.() ?? [])].find(p => p?.connected && p.mapping === 'standard'); }
    catch { return null; }
  };
  function stop() {
    enabled = false; if (frame !== null) win.cancelAnimationFrame(frame); frame = null;
    controller.reset(); textButtons.clear(); cursor.hidden = true; gamepadToggle.setAttribute('aria-pressed', 'false');
    gamepadToggle.textContent = 'Enable gamepad navigation';
  }
  function tick(time) {
    if (!enabled) return;
    const pad = findPad();
    if (!pad || document.hidden) { stop(); refresh(); return; }
    if (textInput.isOpen()) {
      controller.reset(); cursor.hidden = true;
      const current = new Set([1, 2].filter(n => pressed(pad, n)));
      if (current.has(1) && !textButtons.has(1)) textInput.cancel();
      if (current.has(2) && !textButtons.has(2)) textInput.submit();
      textButtons = current;
    } else {
      // Require a release after leaving the text panel.
      if (textButtons.size) {
        if ([...textButtons].some(n => pressed(pad, n))) { frame = win.requestAnimationFrame(tick); return; }
        textButtons.clear();
      }
      cursor.hidden = false; controller.update(pad, time);
    }
    frame = win.requestAnimationFrame(tick);
  }
  function refresh() {
    const found = !!findPad();
    gamepadToggle.hidden = !available || !found;
    status.textContent = available && found ? (enabled ? 'Gamepad navigation enabled.' : 'Standard gamepad connected.') : '';
    if (!found && enabled) stop();
  }
  padToggle.addEventListener('click', () => {
    padPanel.hidden = !padPanel.hidden; padToggle.setAttribute('aria-expanded', String(!padPanel.hidden));
  });
  for (const button of padPanel.querySelectorAll('[data-key]')) {
    button.addEventListener('click', () => {
      if (!available) return;
      if (textInput.isOpen()) {
        if (button.dataset.key === 'Enter') textInput.submit();
        return;
      }
      key(button.dataset.key);
    });
  }
  gamepadToggle.addEventListener('click', () => {
    if (enabled) { stop(); refresh(); return; }
    if (!available || !findPad()) return;
    enabled = true; cursor.hidden = false; cursor.style.left = (controller.x * 100) + '%';
    cursor.style.top = (controller.y * 100) + '%'; gamepadToggle.setAttribute('aria-pressed', 'true');
    gamepadToggle.textContent = 'Disable gamepad navigation'; refresh(); frame = win.requestAnimationFrame(tick);
  });
  win.addEventListener('gamepadconnected', refresh);
  win.addEventListener('gamepaddisconnected', () => { stop(); refresh(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { stop(); refresh(); } });
  function setAvailable(value) {
    available = !!value; padToggle.hidden = !available;
    if (!available) { stop(); padPanel.hidden = true; padToggle.setAttribute('aria-expanded', 'false'); }
    refresh();
  }
  setAvailable(false);
  return { setAvailable };
}
