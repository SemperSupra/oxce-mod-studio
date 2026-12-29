// Browser observations are host evidence. They never grant permissions or
// establish that a Cedar profile has been independently qualified.
export function observeBrowserHost(host = globalThis) {
  const nav = host.navigator ?? {};
  const matches = query => typeof host.matchMedia === 'function' && host.matchMedia(query).matches;
  const touch = Number(nav.maxTouchPoints) > 0;
  const coarse = matches('(any-pointer: coarse)');
  const fine = matches('(any-pointer: fine)');
  const hover = matches('(any-hover: hover)');
  const primaryCoarse = matches('(pointer: coarse)');
  const capabilities = [
    ['input.text', typeof host.document?.createElement === 'function'],
    ['pointer.touch', touch], ['pointer.coarse', coarse],
    ['pointer.fine', fine], ['pointer.hover', hover], ['pointer.primary-coarse', primaryCoarse],
    ['display.visual-viewport', !!host.visualViewport],
    ['input.virtual-keyboard-api', !!nav.virtualKeyboard],
    ['runtime.wasm', typeof host.WebAssembly === 'object'],
    ['storage.indexeddb', !!host.indexedDB], ['storage.cache-api', !!host.caches],
    ['runtime.service-worker', !!nav.serviceWorker], ['context.secure', host.isSecureContext === true],
  ].filter(([, present]) => present).map(([id]) => id);
  return { schema: 1, host: capabilities, touchPreferred: primaryCoarse || (touch || coarse) && !fine,
    physicalKeyboard: 'unknown' };
}

// Feedback reports measured work only. A null total uses an indeterminate bar.
export function createLoadFeedback(document, clock = globalThis) {
  const panel = document.getElementById('load-feedback');
  const label = document.getElementById('load-phase');
  const bar = document.getElementById('load-progress');
  const elapsed = document.getElementById('load-elapsed');
  let timer, started;
  function tick() {
    const seconds = Math.floor((clock.performance.now() - started) / 1000);
    elapsed.textContent = 'Activity · ' + seconds + 's elapsed';
  }
  function stop() { if (timer !== undefined) clock.clearInterval(timer); timer = undefined; }
  function phase(message, complete = null, total = null) {
    panel.hidden = false; panel.dataset.state = 'loading'; label.textContent = message;
    if (Number.isSafeInteger(complete) && Number.isSafeInteger(total) && total > 0 && complete >= 0 && complete <= total) {
      bar.max = total; bar.value = complete; bar.hidden = false;
    } else { bar.removeAttribute('value'); bar.max = 1; bar.hidden = false; }
  }
  return {
    begin() {
      stop(); started = clock.performance.now(); phase('Checking project and saved games…');
      tick(); timer = clock.setInterval(tick, 1000);
      panel.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    },
    phase,
    ready(message) {
      stop(); panel.hidden = false; panel.dataset.state = 'ready';
      label.textContent = message; bar.hidden = true; elapsed.textContent = 'Ready for your next action.';
    },
    fail() {
      stop(); panel.hidden = false; panel.dataset.state = 'error';
      label.textContent = 'Loading stopped. Review the error below, then retry.'; bar.hidden = true;
      elapsed.textContent = '';
    },
    dismiss() { stop(); panel.hidden = true; },
  };
}

// Runtime message toasts replace the old persistent "N runtime warning or
// error message(s)" bar. Levels are color-coded, each toast is dismissible
// and auto-dismisses on a per-level timeout (paused on hover/focus), and
// identical repeats aggregate instead of stacking. The full log remains the
// record of every row; toasts are only a transient surface over it.
export const TOAST_TIMEOUTS = Object.freeze({ debug: 4000, info: 5000, warning: 8000, error: 15000 });
const TOAST_LEVEL_LABELS = { debug: 'Debug', info: 'Info', warning: 'Warning', error: 'Error' };
const TOAST_MAX_VISIBLE = 4;
const RUNTIME_ERROR_PATTERN = /\b(?:error|fatal|abort(?:ed)?|exception|failed)\b/i;
const RUNTIME_WARNING_PATTERN = /\b(?:warn(?:ing)?|cannot)\b/i;

// Rows carry no structured severity: createRuntimeSession emits only the
// Emscripten channels 'stdout' (print) and 'stderr' (printErr). Mapping:
//   error/warning patterns in the message -> error / warning. The union of
//     the two patterns is exactly the set the old counter bar matched, so
//     no previously surfaced row is lost; 'cannot' lands on warning, which
//     keeps the known-benign emscripten timing line a warning, as before.
//   unflagged stderr -> info (the engine's diagnostic channel, worth a
//     transient note but not an alarm).
//   unflagged stdout -> debug (plain engine chatter; the caller keeps it in
//     the log rather than toasting it).
export function classifyRuntimeMessage(row) {
  const message = String(row?.message ?? '');
  if (RUNTIME_ERROR_PATTERN.test(message)) return 'error';
  if (RUNTIME_WARNING_PATTERN.test(message)) return 'warning';
  return row?.channel === 'stderr' ? 'info' : 'debug';
}

// DOM-injected like createLoadFeedback so tests can drive it with a fake
// document and a fake clock (setTimeout/clearTimeout/performance.now).
export function createToasts(document, clock = globalThis, { onViewLog = () => {} } = {}) {
  const region = document.getElementById('runtime-toasts');
  const entries = new Map();
  let overflow = 0, summary = null;
  const now = () => clock.performance.now();
  function arm(entry) {
    entry.startedAt = now();
    entry.timer = clock.setTimeout(() => entry.expire(), entry.remaining);
  }
  function disarm(entry) {
    if (entry.timer !== undefined) clock.clearTimeout(entry.timer);
    entry.timer = undefined;
  }
  function pause(entry) {
    if (entry.timer === undefined || entry.paused) return;
    disarm(entry); entry.paused = true;
    entry.remaining = Math.max(0, entry.remaining - (now() - entry.startedAt));
  }
  function resume(entry) {
    if (!entry.paused) return;
    entry.paused = false; arm(entry);
  }
  function restart(entry) {
    disarm(entry); entry.remaining = TOAST_TIMEOUTS[entry.level];
    if (!entry.paused) arm(entry);
  }
  function watchPause(entry) {
    entry.element.addEventListener('mouseenter', () => pause(entry));
    entry.element.addEventListener('mouseleave', () => resume(entry));
    entry.element.addEventListener('focusin', () => pause(entry));
    entry.element.addEventListener('focusout', event => {
      if (typeof entry.element.contains !== 'function' || !entry.element.contains(event?.relatedTarget)) resume(entry);
    });
  }
  function buildToast(level, labelText) {
    const element = document.createElement('div');
    element.className = 'toast toast-' + level;
    element.dataset.level = level;
    element.setAttribute('role', level === 'error' ? 'alert' : 'status');
    const label = document.createElement('span');
    label.className = 'toast-level'; label.textContent = labelText;
    const text = document.createElement('span');
    text.className = 'toast-message';
    const count = document.createElement('span');
    count.className = 'toast-count'; count.hidden = true;
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'toast-close';
    close.setAttribute('aria-label', 'Dismiss message'); close.textContent = '×';
    element.append(label, text, count, close);
    return { element, text, count, close };
  }
  function dismiss(entry) {
    if (entries.get(entry.key) !== entry) return;
    disarm(entry); entries.delete(entry.key); entry.element.remove();
  }
  function dismissSummary() {
    if (!summary) return;
    disarm(summary); summary.element.remove(); summary = null; overflow = 0;
  }
  function noteOverflow() {
    overflow++;
    if (!summary) {
      const parts = buildToast('info', 'More');
      parts.element.classList?.add?.('toast-summary');
      const view = document.createElement('button');
      view.type = 'button'; view.className = 'text-button toast-view-log'; view.textContent = 'View log';
      view.addEventListener('click', () => onViewLog());
      parts.element.append(view);
      summary = { level: 'info', remaining: TOAST_TIMEOUTS.info, paused: false, timer: undefined,
        expire: dismissSummary, ...parts };
      parts.close.addEventListener('click', dismissSummary);
      watchPause(summary);
      region.append(parts.element); arm(summary);
    }
    summary.text.textContent = '+' + overflow + ' more message' + (overflow === 1 ? '' : 's') + ' in the log';
    restart(summary);
  }
  function show(level, message) {
    if (!Object.hasOwn(TOAST_TIMEOUTS, level)) level = 'info';
    message = String(message);
    const key = level + '\n' + message;
    const existing = entries.get(key);
    if (existing) {
      existing.count++;
      existing.countEl.textContent = '×' + existing.count; existing.countEl.hidden = false;
      restart(existing);
      return existing;
    }
    if (entries.size >= TOAST_MAX_VISIBLE) { noteOverflow(); return null; }
    const parts = buildToast(level, TOAST_LEVEL_LABELS[level]);
    parts.text.textContent = message;
    const entry = { key, level, message, count: 1, remaining: TOAST_TIMEOUTS[level],
      paused: false, timer: undefined, expire: () => dismiss(entry),
      element: parts.element, countEl: parts.count };
    entries.set(key, entry);
    parts.close.addEventListener('click', () => dismiss(entry));
    watchPause(entry);
    region.append(parts.element); arm(entry);
    return entry;
  }
  function clear() {
    for (const entry of [...entries.values()]) dismiss(entry);
    dismissSummary();
  }
  return { show, clear, dismissAll: clear,
    visibleCount: () => entries.size, overflowCount: () => overflow };
}

// Supply these options to an independently admitted Cedar resolver. Admission
// values must come from the host's policy, never from browser observations.
export function cedarHostOptions(observation, { job, profile, admittedRelease, admittedProfiles } = {}) {
  if (observation?.schema !== 1 || !Array.isArray(observation.host) ||
      typeof job !== 'string' || typeof admittedRelease !== 'string' ||
      !Array.isArray(admittedProfiles)) throw new Error('An observation and explicit host admission are required.');
  return { job, ...(profile ? { profile } : {}), host: [...observation.host],
    admittedRelease, admittedProfiles: [...admittedProfiles] };
}

// Probe a separate canvas before allocating the engine. A usable context is
// necessary for this browser build, but does not guarantee engine startup.
export function probeWebGL(document) {
  let gl;
  try {
    gl = document.createElement('canvas').getContext('webgl');
    if (!gl || gl.isContextLost()) return false;
    const shader = gl.createShader(gl.VERTEX_SHADER);
    if (!shader) return false;
    gl.deleteShader(shader);
    return !gl.isContextLost();
  } catch { return false; }
  finally {
    try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
  }
}

// Presentation is derived from the engine's actual terminal result, not a
// frozen frame or an inferred campaign victory/defeat.
export function describeSessionEnd({ mode, result, persistenceFailed = false, saveConflict = false, preferenceConflict = false }) {
  const failed = !!(result.error || result.exitCode !== 0 || result.traceError);
  const unsaved = persistenceFailed || saveConflict || preferenceConflict;
  if (failed) return { kind: 'error', title: mode === 'validate' ? 'Validation stopped' : 'Game stopped',
    detail: 'The engine did not finish normally. Review the error and export any available saves or diagnostics before trying again.',
    status: 'This run needs attention. Any captured saves and diagnostics remain available.' };
  if (unsaved) return { kind: 'warning', title: 'Session ended — save attention needed',
    detail: 'Some saves or settings may not be stored. Export your available saves or diagnostics before starting another session.',
    status: 'Session ended with unsaved state. Export your saved games or diagnostics before starting another session.' };
  if (mode === 'validate') return { kind: 'success', title: 'Validation complete',
    detail: 'The engine loaded the project successfully. Review the diagnostics or return to the workshop.',
    status: 'Validation complete. The engine loaded the project successfully.' };
  const saved = Array.isArray(result.saves) && result.saves.length > 0;
  return { kind: 'success', title: 'Game session ended',
    detail: saved ? 'Your captured saved games are kept in this browser. You can reopen a saved campaign from the game menu.' :
      'No saved game was captured in this session. You can start another game from the workshop.',
    status: saved ? 'Session ended. Your saved games are kept in this browser.' : 'Session ended. No saved game was captured.' };
}

// Track actual engine drawing dimensions without resizing its backing buffer.
// CSS fits that aspect to the available viewport, including orientation changes.
export function bindGameViewport(canvas, stage, Observer = globalThis.MutationObserver, host = globalThis) {
  function refresh() {
    const w = canvas.width, h = canvas.height;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return false;
    stage.style.setProperty('--game-aspect', String(w / h));
    // Keyboard/browser chrome can shrink the visible viewport without
    // changing the drawing buffer or the CSS layout viewport (e.g. iOS).
    const visibleHeight = host.visualViewport?.height;
    if (Number.isFinite(visibleHeight) && visibleHeight > 0) {
      stage.style.setProperty('--game-visible-height', visibleHeight + 'px');
    } else {
      stage.style.removeProperty?.('--game-visible-height');
    }
    return true;
  }
  refresh();
  const observer = Observer ? new Observer(refresh) : null;
  observer?.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
  return { refresh, disconnect() { observer?.disconnect(); } };
}
