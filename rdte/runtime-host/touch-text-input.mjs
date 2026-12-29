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

export function bindTouchTextInput(document, send = sequence => dispatchGameKeys(document.getElementById('canvas'), sequence)) {
  const get = id => document.getElementById(id);
  const toggle = get('text-keyboard-toggle'), panel = get('text-keyboard'),
    input = get('game-text'), form = get('game-text-form'), error = get('game-text-error');
  let available = false;
  const focus = () => input.focus();
  function close() {
    panel.hidden = true; toggle.setAttribute('aria-expanded', 'false');
    error.textContent = '';
  }
  function setAvailable(value) {
    available = !!value; toggle.hidden = !available;
    if (!available) { close(); input.value = ''; }
  }
  function flush() {
    try {
      const sequence = textKeySequence(input.value);
      // Synthetic key events are ignored by some browser/SDL combinations
      // unless the game canvas owns focus at dispatch time.
      get('canvas').focus();
      if (sequence.length) send(sequence);
      input.value = ''; error.textContent = ''; return true;
    } catch (e) { error.textContent = e.message; return false; }
  }
  function key(name) {
    if (!available || !flush()) return;
    send(specialKeySequence(name)); focus();
  }
  toggle.addEventListener('click', () => {
    if (!available) return;
    if (!panel.hidden) { close(); return; }
    panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); focus();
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
  return { setAvailable };
}
