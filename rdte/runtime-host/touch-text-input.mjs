/* SPDX-License-Identifier: GPL-3.0-or-later */
// SDL's browser backend consumes keyboard events on window. Keep native
// text editing in a real input and send explicit, canvas-targeted events.
const rows = [
  ['`~', 'Backquote', 192], ['-_', 'Minus', 189], ['=+', 'Equal', 187],
  ['[{', 'BracketLeft', 219], [']}', 'BracketRight', 221],
  ['\\|', 'Backslash', 220], [';:', 'Semicolon', 186],
  ["'\"", 'Quote', 222], [',<', 'Comma', 188], ['.>', 'Period', 190],
  ['/?', 'Slash', 191], ['  ', 'Space', 32], ['1!', 'Digit1', 49],
  ['2@', 'Digit2', 50], ['3#', 'Digit3', 51], ['4$', 'Digit4', 52],
  ['5%', 'Digit5', 53], ['6^', 'Digit6', 54], ['7&', 'Digit7', 55],
  ['8*', 'Digit8', 56], ['9(', 'Digit9', 57], ['0)', 'Digit0', 48],
];
const keys = new Map();
for (const [pair, code, keyCode] of rows) {
  keys.set(pair[0], { code, keyCode, shift: false });
  if (pair[1] !== pair[0]) keys.set(pair[1], { code, keyCode, shift: true });
}
for (let n = 0; n < 26; n++) {
  const upper = String.fromCharCode(65 + n), lower = upper.toLowerCase();
  keys.set(lower, { code: 'Key' + upper, keyCode: 65 + n, shift: false });
  keys.set(upper, { code: 'Key' + upper, keyCode: 65 + n, shift: true });
}
const special = {
  Enter: { code: 'Enter', keyCode: 13 },
  Backspace: { code: 'Backspace', keyCode: 8 },
  Escape: { code: 'Escape', keyCode: 27 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  Tab: { code: 'Tab', keyCode: 9 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  Delete: { code: 'Delete', keyCode: 46 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  PageDown: { code: 'PageDown', keyCode: 34 },
};

export function textKeySequence(text) {
  if (typeof text !== 'string' || text.length > 128 || [...text].some(c => !keys.has(c))) {
    throw new Error('Use up to 128 printable US keyboard characters for this game.');
  }
  const events = [];
  for (const key of text) {
    const { code, keyCode, shift } = keys.get(key);
    if (shift) events.push({ type: 'keydown', key: 'Shift', code: 'ShiftLeft', keyCode: 16, shiftKey: true });
    events.push({ type: 'keydown', key, code, keyCode, shiftKey: shift });
    events.push({ type: 'keypress', key, code, keyCode: key.charCodeAt(0), charCode: key.charCodeAt(0), shiftKey: shift });
    events.push({ type: 'keyup', key, code, keyCode, shiftKey: shift });
    if (shift) events.push({ type: 'keyup', key: 'Shift', code: 'ShiftLeft', keyCode: 16, shiftKey: false });
  }
  return events;
}

export function specialKeySequence(key) {
  if (!Object.hasOwn(special, key)) throw new Error('Unsupported game key.');
  return ['keydown', 'keyup'].map(type => ({ type, key, ...special[key] }));
}

export function dispatchGameKeys(canvas, sequence, Keyboard = KeyboardEvent) {
  for (const { type, ...options } of sequence) {
    canvas.dispatchEvent(new Keyboard(type, { ...options, which: options.keyCode,
      bubbles: true, cancelable: true }));
  }
}

export function bindTouchTextInput(document, send = sequence => dispatchGameKeys(document.getElementById('canvas'), sequence),
    { autoOpen = () => false } = {}) {
  const get = id => document.getElementById(id);
  const toggle = get('text-keyboard-toggle'), panel = get('text-keyboard'),
    input = get('game-text'), form = get('game-text-form'), error = get('game-text-error');
  let available = false, active = null, initial = '', automatic = false;
  const focus = () => input.focus();
  function close() {
    panel.hidden = true; toggle.setAttribute('aria-expanded', 'false');
    error.textContent = ''; automatic = false; initial = '';
  }
  function open(auto = false) {
    if (!available) return;
    if (!panel.hidden && !auto) { focus(); return; }
    automatic = auto; panel.hidden = false; toggle.setAttribute('aria-expanded', 'true');
    initial = active?.value ?? ''; input.value = initial;
    input.inputMode = active?.constraint === 1 ? 'numeric' : active?.constraint === 2 ? 'text' : 'text';
    focus();
  }
  function setAvailable(value) {
    available = !!value; toggle.hidden = !available;
    if (!available) { close(); active = null; input.value = ''; }
  }
  function flush() {
    try {
      let sequence;
      if (active) {
        if (input.value === initial) return true;
        // Validate before sending any destructive editing keys.
        const typed = textKeySequence(input.value);
        sequence = [...specialKeySequence('End')];
        for (let n = 0; n < [...initial].length; n++) sequence.push(...specialKeySequence('Backspace'));
        sequence.push(...typed);
        initial = input.value; active.value = initial;
      } else sequence = textKeySequence(input.value);
      if (sequence.length) send(sequence);
      if (!active) input.value = '';
      error.textContent = ''; return true;
    } catch (e) { error.textContent = e.message; return false; }
  }
  function key(name) {
    if (!available || !flush()) return;
    send(specialKeySequence(name)); focus();
  }
  toggle.addEventListener('click', () => {
    if (!available) return;
    if (!panel.hidden) { close(); return; }
    open();
  });
  document.defaultView?.addEventListener('oxce-text-focus', event => {
    const detail = event.detail;
    if (!available || !detail || typeof detail.id !== 'number') return;
    if (detail.focused) {
      active = { id:detail.id, value:String(detail.value ?? ''), constraint:detail.constraint };
      if (autoOpen()) open(true);
    } else if (active?.id === detail.id) {
      active = null;
      if (automatic) { close(); input.value = ''; }
    }
  });
  // SDL listens on window. Do not send the native input's own keyboard
  // events to it as well as the explicitly forwarded events.
  for (const type of ['keydown', 'keypress', 'keyup']) panel.addEventListener(type, e => e.stopPropagation());
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (available && flush()) { send(specialKeySequence('Enter')); close(); get('canvas').focus(); }
  });
  get('game-text-send').addEventListener('click', () => { if (available && flush()) focus(); });
  get('game-text-backspace').addEventListener('click', () => key('Backspace'));
  get('game-text-escape').addEventListener('click', () => key('Escape'));
  get('game-text-close').addEventListener('click', () => { close(); get('canvas').focus(); });
  setAvailable(false);
  const letters = get('game-virtual-letters'), lettersToggle = get('game-letters-toggle');
  lettersToggle?.addEventListener('click', () => {
    letters.hidden = !letters.hidden; lettersToggle.setAttribute('aria-expanded', String(!letters.hidden));
  });
  if (letters) {
    let shifted = false;
    const render = () => {
      letters.replaceChildren();
      for (const row of ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']) {
        const line = document.createElement('div'); line.className = 'virtual-letter-row';
        for (const char of row) {
          const button = document.createElement('button'); button.type = 'button';
          button.textContent = shifted ? char.toUpperCase() : char;
          button.addEventListener('click', () => {
            const start = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? start;
            input.setRangeText(button.textContent, start, end, 'end'); focus();
          });
          line.append(button);
        }
        letters.append(line);
      }
      const shift = document.createElement('button'); shift.type = 'button'; shift.textContent = shifted ? 'Lowercase' : 'Uppercase';
      shift.addEventListener('click', () => { shifted = !shifted; render(); }); letters.append(shift);
      const space = document.createElement('button'); space.type = 'button'; space.textContent = 'Space';
      space.addEventListener('click', () => {
        const start = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? start;
        input.setRangeText(' ', start, end, 'end'); focus();
      }); letters.append(space);
    };
    render();
  }
  return { setAvailable, open:() => open(), isOpen:() => !panel.hidden,
    submit:() => { if (available && flush()) { send(specialKeySequence('Enter')); close(); get('canvas').focus(); } },
    cancel:() => { close(); get('canvas').focus(); },
    sendKey:name => { if (available) send(specialKeySequence(name)); } };
}
