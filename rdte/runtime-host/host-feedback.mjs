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
