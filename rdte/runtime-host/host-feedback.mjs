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
export function bindGameViewport(canvas, stage, Observer = globalThis.MutationObserver) {
  function refresh() {
    const w = canvas.width, h = canvas.height;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return false;
    stage.style.setProperty('--game-aspect', String(w / h));
    return true;
  }
  refresh();
  const observer = Observer ? new Observer(refresh) : null;
  observer?.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
  return { refresh, disconnect() { observer?.disconnect(); } };
}
