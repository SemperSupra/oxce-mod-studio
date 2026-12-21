// Public, non-deploying browser qualification against the real compiled engine.
import { createServer } from 'node:http';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { parseAllDocuments } from 'yaml';
import { captureViewport, viewportFailures, roundTrips, androidOrientationFailures } from './orientation.mjs';

const root = resolve(process.env.STAGE_DIR, 'preview');
const target = process.env.TARGET;
const receipt = { schema: 1, target, result: 'FAIL', observations: {}, logs: {} };
const mime = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.wasm':'application/wasm', '.png':'image/png', '.svg':'image/svg+xml',
  '.webmanifest':'application/manifest+json' };
const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!path.startsWith('/preview/')) throw Error('outside preview');
    path = path.slice('/preview/'.length) || 'index.html';
    const file = resolve(root, path);
    if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) throw Error('not a file');
    res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Cache-Control':'no-cache' });
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end('Not found'); }
});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, description, ms = 90000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) {
    try { const result = await fn(); if (result) return result; } catch (e) { last = e.cause ? new Error(e.message + ' · ' + e.cause.message) : e; }
    await sleep(500);
  }
  throw Error('Timed out: ' + description + (last ? ' · ' + last.message : ''));
}
function installCapture() {
  performance.setResourceTimingBufferSize?.(20000);
  const blobs = new Map(), create = URL.createObjectURL.bind(URL);
  const click = HTMLAnchorElement.prototype.click;
  window.__qa = { console: [], errors: [], exportText: null, feedback: [] };
  const panel = document.getElementById('load-feedback');
  if (panel) new MutationObserver(() => {
    const value = panel.dataset.state;
    if (window.__qa.feedback.at(-1) !== value) window.__qa.feedback.push(value);
  }).observe(panel, { attributes:true, attributeFilter:['data-state'] });
  URL.createObjectURL = blob => { const url = create(blob); blobs.set(url, blob); return url; };
  HTMLAnchorElement.prototype.click = function() {
    if (this.download && blobs.has(this.href)) {
      blobs.get(this.href).text().then(text => { window.__qa.exportText = text; });
      return;
    }
    return click.call(this);
  };
  for (const kind of ['warn', 'error']) {
    const original = console[kind].bind(console);
    console[kind] = (...args) => {
      if (window.__qa.console.length < 100) window.__qa.console.push(kind + ': ' + args.map(String).join(' ').slice(0, 500));
      original(...args);
    };
  }
  window.addEventListener('error', e => window.__qa.errors.push(String(e.message || 'Resource error').slice(0, 500)));
  window.addEventListener('unhandledrejection', e => window.__qa.errors.push(String(e.reason).slice(0, 500)));
}
function state() {
  const get = id => document.getElementById(id);
  return { status: get('status')?.textContent, phase: get('load-phase')?.textContent,
    feedback: get('load-feedback')?.dataset.state, log: get('log')?.textContent?.split('\n').slice(-100),
    error: get('error')?.hidden ? '' : get('error')?.textContent,
    saved: get('save-status')?.textContent, textPanel: !get('text-keyboard')?.hidden, host: get('host-summary')?.textContent,
    feedbackHistory: window.__qa?.feedback, console: window.__qa?.console, errors: window.__qa?.errors, exported: window.__qa?.exportText !== null };
}
function loadingMetrics() {
  const resources = performance.getEntriesByType('resource');
  const groups = {};
  for (const entry of resources) {
    const path = new URL(entry.name).pathname;
    const group = path.includes('/engines/') ? 'engine' : path.includes('/content/') ? 'content' : 'app';
    const item = groups[group] ??= { count: 0, transferBytes: 0, decodedBytes: 0, durationMs: 0 };
    item.count++; item.transferBytes += entry.transferSize || 0; item.decodedBytes += entry.decodedBodySize || 0;
    item.durationMs += entry.duration;
  }
  for (const item of Object.values(groups)) item.durationMs = Math.round(item.durationMs);
  const nav = performance.getEntriesByType('navigation')[0];
  return { elapsedMs: Math.round(performance.now()), navigationDomReadyMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
    resourceGroups: groups, transferSizesMayBeUnavailable: true };
}
function startFrameSample() {
  const sample = window.__qaFrames = { intervals: [], start: performance.now(), last: null, done: false };
  function tick(time) {
    if (sample.last !== null && sample.intervals.length < 240) sample.intervals.push(time - sample.last);
    sample.last = time;
    if (performance.now() - sample.start < 2500 && sample.intervals.length < 240) requestAnimationFrame(tick);
    else sample.done = true;
  }
  requestAnimationFrame(tick);
}
function frameSample() {
  const sample = window.__qaFrames;
  if (!sample) return null;
  const values = [...sample.intervals].sort((a,b) => a-b);
  const percentile = p => values.length ? Math.round(values[Math.floor((values.length-1)*p)] * 10) / 10 : null;
  return { callbacks: values.length, p50Ms: percentile(.5), p95Ms: percentile(.95), maxMs: percentile(1),
    completed: sample.done, meaning: 'requestAnimationFrame callback intervals, not game FPS' };
}
function graphicsProbe() {
  const result = {};
  for (const kind of ['webgl', 'webgl2']) {
    try {
      const canvas = document.createElement('canvas'), gl = canvas.getContext(kind);
      if (!gl) { result[kind] = { available: false }; continue; }
      const shader = gl.createShader(gl.VERTEX_SHADER);
      result[kind] = { available: true, contextLost: gl.isContextLost(), shaderCreated: !!shader };
      if (shader) gl.deleteShader(shader);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch (error) { result[kind] = { error: String(error.message).slice(0, 300) }; }
  }
  return result;
}
function canvasPoint(point) {
  const canvas = document.getElementById('canvas');
  canvas.scrollIntoView({ block: 'center', behavior: 'instant' });
  const box = canvas.getBoundingClientRect();
  return { x: Math.round(box.x + point[0] * box.width / 640), y: Math.round(box.y + point[1] * box.height / 400) };
}
function saveProbe() {
  // F5 is a test-only save oracle. Text itself is entered through the visible UI.
  const canvas = document.getElementById('canvas');
  for (const type of ['keydown', 'keyup']) canvas.dispatchEvent(new KeyboardEvent(type, {
    key: 'F5', code: 'F5', keyCode: 116, which: 116, bubbles: true, cancelable: true }));
}

let driver, browser, appium, sim, appiumLog = '', lastState;
const simctl = (...args) => {
  console.log('Simulator:', args[0]);
  return execFileSync('xcrun', ['simctl', ...args], { encoding:'utf8', timeout:45000, maxBuffer:16 * 1024 * 1024 }).trim();
};
async function playwrightDriver(url) {
  const pw = await import('playwright');
  const engine = target.startsWith('chromium') ? pw.chromium : target.startsWith('firefox') ? pw.firefox : pw.webkit;
  browser = await engine.launch();
  const tablet = target.endsWith('tablet');
  const mobile = target.endsWith('mobile') || tablet;
  const descriptor = tablet ? { viewport:{ width: 800, height: 1100 }, deviceScaleFactor:2, isMobile:true, hasTouch:true } :
    target === 'chromium-mobile' ? pw.devices['Pixel 7'] : pw.devices['iPhone 13'];
  const context = await browser.newContext(mobile ? descriptor : { viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.evaluate(installCapture);
  const click = async id => { const el = page.locator('#' + id); if (mobile) await el.tap({ timeout: 30000 }); else await el.click({ timeout: 30000 }); };
  return {
    eval: (fn, arg) => page.evaluate(fn, arg), click,
    // Layout-viewport emulation only; not Android/iOS device rotation.
    viewport: () => page.viewportSize(),
    mobileViewport: mobile,
    rotateViewport: async size => {
      await page.setViewportSize(size);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    },
    shot: async name => { try { await page.locator('#canvas').screenshot({ path: process.env.RECEIPT.replace('touch-receipt.json', 'touch-' + name + '.png') }); } catch {} },
    fill: async (id, value) => { await page.locator('#' + id).fill(value); },
    visible: async id => page.locator('#' + id).isVisible(),
    native: async (x,y) => {
      const p = await page.evaluate(canvasPoint, [x,y]);
      if (mobile) await page.touchscreen.tap(p.x,p.y); else await page.mouse.click(p.x,p.y);
      await sleep(1100);
    },
    close: async () => { await context.close(); await browser.close(); browser = null; }
  };
}
async function androidDriver(url) {
  const { chromium } = await import('playwright');
  browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0], page = context.pages()[0] ?? await context.newPage();
  const cdp = await context.newCDPSession(page);
  // Only the disposable AVD selected by the existing startup script may rotate.
  if (process.env.ANDROID_SERIAL !== 'emulator-5554') throw Error('Expected disposable AVD emulator-5554');
  const adb = (...args) => execFileSync('adb', ['-s', 'emulator-5554', 'shell', ...args], { encoding:'utf8', timeout:15000 }).trim();
  const lockOrientation = kind => {
    const rotation = kind === 'portrait' ? '0' : kind === 'landscape' ? '1' : null;
    if (rotation === null) throw Error('Invalid orientation request');
    adb('wm','user-rotation','lock',rotation);
    const observed = adb('wm','user-rotation');
    if (observed !== 'lock ' + rotation) throw Error('AVD orientation lock readback mismatch: ' + observed.slice(0,100));
    return { requested:kind, windowManager:observed };
  };
  receipt.observations.android = { os:adb('getprop','ro.build.version.release'), chrome:browser.version(), disposableAvd:true };
  lockOrientation('portrait');
  async function tap(x,y) {
    await cdp.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x,y}] });
    await cdp.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
  }
  await page.goto(url, { waitUntil:'domcontentloaded', timeout:90000 });
  await page.evaluate(installCapture);
  return {
    eval: (fn,arg) => page.evaluate(fn,arg),
    rotateAndroid: async kind => lockOrientation(kind),
    shot: async name => { try { await page.locator('#canvas').screenshot({ path: process.env.RECEIPT.replace('touch-receipt.json', 'touch-' + name + '.png') }); } catch {} },
    save: async () => { await page.locator('#canvas').focus(); await page.keyboard.press('F5'); },
    click: async id => {
      const el = page.locator('#' + id);
      await el.scrollIntoViewIfNeeded();
      const box = await el.boundingBox();
      if (!box) throw Error('Element not visible: ' + id);
      await tap(Math.round(box.x + box.width/2), Math.round(box.y + box.height/2));
    },
    fill: async (id,value) => page.locator('#' + id).fill(value),
    visible: async id => page.locator('#' + id).isVisible(),
    native: async (x,y) => { const p = await page.evaluate(canvasPoint,[x,y]); await tap(p.x,p.y); await sleep(1100); },
    close: async () => { await cdp.detach(); await browser.close(); browser = null; }
  };
}
async function iosDriver(url) {
  const devices = JSON.parse(simctl('list','devices','available','-j')).devices;
  const choices = Object.entries(devices).filter(([runtime]) => runtime.includes('.iOS-'))
    .flatMap(([runtime, list]) => list.filter(d => d.isAvailable && d.name.startsWith('iPhone') && d.deviceTypeIdentifier)
      .map(d => ({ runtime, ...d })));
  choices.sort((a,b) => b.runtime.localeCompare(a.runtime, undefined, { numeric:true }) ||
    Number(b.name === 'iPhone 17e') - Number(a.name === 'iPhone 17e'));
  if (!choices.length) throw Error('No available iPhone simulator runtime');
  const choice = choices[0];
  sim = simctl('create', 'Touch-QA-' + process.pid, choice.deviceTypeIdentifier, choice.runtime);
  receipt.observations.simulator = { device: choice.name, runtime: choice.runtime };
  simctl('boot', sim);
  await until(() => {
    const list = JSON.parse(simctl('list','devices','-j')).devices;
    return Object.values(list).flat().some(d => d.udid === sim && d.state === 'Booted');
  }, 'simulator Booted state', 120000);
  simctl('getenv', sim, 'HOME');
  simctl('spawn', sim, '/usr/bin/true');
  console.log('Simulator guest process verified');
  appium = spawn(process.env.APPIUM_BIN, ['--address','127.0.0.1','--port','4723','--log-level','info'], { stdio:['ignore','pipe','pipe'] });
  for (const stream of [appium.stdout, appium.stderr]) stream.on('data', data => {
    const line = data.toString(); appiumLog = (appiumLog + line).slice(-16000);
    for (const part of line.split('\n')) if (/error:|failed|exception|launching webdriveragent|build succeeded/i.test(part)) console.log('iOS driver:', part.slice(0, 1000));
  });
  appium.on('error', error => { appiumLog += ' Spawn error: ' + error.message; });
  appium.on('exit', (code, signal) => { appiumLog += ' Exit: ' + code + ' ' + signal; });
  const endpoint = 'http://127.0.0.1:4723';
  async function request(method, path, body) {
    let response;
    try {
      response = await fetch(endpoint + path, { method, headers: { 'Content-Type':'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(900000) });
    } catch (error) {
      throw Error('Appium ' + method + ' ' + path.split('/').slice(0, 2).join('/') + ': ' +
        error.message + (error.cause ? ' · ' + String(error.cause.message ?? error.cause).slice(0, 300) : ''));
    }
    const data = await response.json();
    if (!response.ok || data.value?.error) throw Error(data.value?.message?.slice(0, 800) ?? 'WebDriver HTTP ' + response.status);
    return data.value;
  }
  await until(async () => { const r = await fetch(endpoint + '/status'); return r.ok; }, 'Appium startup', 180000);
  const session = await request('POST','/session',{ capabilities: { alwaysMatch: {
    platformName:'iOS', browserName:'Safari', 'appium:automationName':'XCUITest',
    'appium:udid':sim, 'appium:deviceName':choice.name,
    'appium:showXcodeLog':true, 'appium:wdaLaunchTimeout':300000, 'appium:wdaStartupRetries':1,
    'appium:wdaConnectionTimeout':300000,
    'appium:newCommandTimeout':600
  } } });
  const base = '/session/' + session.sessionId;
  const cmd = (method,path,body) => request(method,base + path,body);
  const evaluate = (fn,arg) => cmd('POST','/execute/sync',{ script:'return (' + fn.toString() + ')(arguments[0]);', args:[arg ?? null] });
  const element = async id => {
    const el = await cmd('POST','/element',{ using:'css selector', value:'#' + id });
    return '/element/' + el['element-6066-11e4-a52e-4f735466cecf'];
  };
  await cmd('POST','/url',{ url });
  await evaluate(installCapture);
  return {
    eval: evaluate,
    shot: async name => { try { const image = await cmd('GET','/screenshot'); await writeFile(process.env.RECEIPT.replace('touch-receipt.json', 'touch-' + name + '.png'), Buffer.from(image,'base64')); } catch {} },
    click: async id => cmd('POST',(await element(id)) + '/click',{}),
    fill: async (id,value) => {
      const el = await element(id);
      await cmd('POST',el + '/clear',{});
      await cmd('POST',el + '/value',{ text:value, value:[...value] });
    },
    visible: id => evaluate(id => { const el = document.getElementById(id); return !!el && !el.hidden && !el.closest('[hidden]'); }, id),
    native: async (x,y) => {
      const p = await evaluate(canvasPoint,[x,y]);
      await cmd('POST','/actions',{ actions:[{ type:'pointer', id:'touch', parameters:{ pointerType:'touch' },
        actions:[{ type:'pointerMove', duration:0, x:p.x, y:p.y },{ type:'pointerDown', button:0 },
          { type:'pause', duration:100 },{ type:'pointerUp', button:0 }] }] });
      await sleep(1100);
    },
    close: async () => { await request('DELETE',base); }
  };
}

try {
  await new Promise(resolve => server.listen(target === 'android-chrome' ? 8765 : 0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/preview/';
  driver = target === 'ios-safari' ? await iosDriver(url) : target === 'android-chrome' ? await androidDriver(url) : await playwrightDriver(url);
  const read = async () => {
    lastState = await driver.eval(state);
    const messages = [...(lastState.log ?? []), ...(lastState.errors ?? [])].filter(line =>
      /emscripten|uncaught|runtimeerror|aborted|\b(?:error|fatal|warning)\b/i.test(line));
    const prior = receipt.observations.runtimeMessages ?? [];
    for (const message of messages) if (!prior.includes(message)) console.log('Runtime diagnostic:', message.slice(0, 500));
    receipt.observations.runtimeMessages = [...new Set([...prior, ...messages])].slice(-50);
    return lastState;
  };
  await until(async () => (await read()).status?.includes('Choose'), 'project ready');
  receipt.observations.workspaceReadyTiming = await driver.eval(loadingMetrics);
  await driver.click('prepare-stock');
  // Sample while loading, including the case where a fast cache finishes immediately.
  const loading = await read(); receipt.observations.loadingState = loading.feedback;
  await until(() => driver.visible('start-runtime'), 'visible start action', 120000);
  const ready = await read();
  if (ready.feedback !== 'ready' || !ready.phase?.includes('ready')) throw Error('Missing ready indication');
  receipt.observations.gameReadyTiming = await driver.eval(loadingMetrics);
  receipt.observations.ready = ready.phase;
  receipt.observations.feedbackTransitions = ready.feedbackHistory;
  if (!ready.feedbackHistory?.includes('loading') || !ready.feedbackHistory.includes('ready')) throw Error('Loading transitions were not observed');
  await driver.click('start-runtime');
  await until(async () => (await read()).log?.join('\n').includes('OpenXcom started successfully!'), 'engine startup', 90000);
  receipt.observations.orientation = { result: 'NOT_RUN', kind: 'device-orientation-unavailable-in-driver' };
  if (driver.rotateAndroid) {
    // Real Chrome on a disposable Android emulator, not Playwright viewport emulation.
    const samples = [];
    receipt.observations.orientation = { result:'FAIL', kind:'android-emulator-window-rotation', samples };
    let initial;
    await until(async () => {
      initial = await driver.eval(captureViewport);
      return initial && initial.viewport.width < initial.viewport.height;
    }, 'initial portrait canvas', 15000);
    const backing = initial.backing;
    for (const kind of ['portrait','landscape','portrait','landscape','portrait']) {
      const sampleReceipt = { requested:kind, result:'FAIL' }; samples.push(sampleReceipt);
      sampleReceipt.lock = await driver.rotateAndroid(kind);
      let observed, consecutive = 0;
      await until(async () => {
        observed = await driver.eval(captureViewport);
        const failures = androidOrientationFailures(observed,kind,backing);
        Object.assign(sampleReceipt,{ observed, failures });
        if (failures.length) { consecutive = 0; throw Error(failures.join(',')); }
        return ++consecutive >= 2;
      }, `stable ${kind} fitted canvas after Android rotation`, 15000);
      sampleReceipt.result = 'PASS';
    }
    receipt.observations.orientation.result = 'PASS';
  } else if (driver.rotateViewport) {
    const initial = await until(() => driver.eval(captureViewport), 'visible game canvas', 15000);
    const original = driver.viewport();
    const samples = [];
    receipt.observations.orientation = { result: 'FAIL', kind: 'browser-viewport-emulation', original, samples };
    for (const size of roundTrips(original, driver.mobileViewport)) {
      await driver.rotateViewport(size);
      let sample;
      try {
        await until(async () => {
          sample = await driver.eval(captureViewport);
          const failures = viewportFailures(sample, size, initial.backing);
          if (failures.length) throw Error(failures.join(','));
          return true;
        }, 'correct fitted viewport after resize', 10000);
      } catch (error) {
        samples.push({ expected:size, observed:sample, failures:viewportFailures(sample,size,initial.backing) });
        throw error;
      }
      samples.push({ expected:size, observed:sample, failures:[] });
    }
    receipt.observations.orientation.result = 'PASS';
  }
  await driver.eval(startFrameSample);
  await sleep(3000);
  receipt.observations.frameCallbacks = await driver.eval(frameSample);
  for (const [x,y] of [[220,200],[320,82],[238,344],[320,205]]) await driver.native(x,y);
  await driver.shot?.('before-text');
  receipt.observations.textBridge = { activation:'manual-visible-CTA', delivery:'HTML-input-fill-then-touch-submit', systemIME:'NOT_RUN', physicalDevice:'NOT_RUN' };
  if ((await read()).textPanel) throw Error('Text panel was already visible before manual CTA');
  await driver.click('text-keyboard-toggle');
  await until(async () => (await read()).textPanel, 'manual text panel visible', 15000);
  receipt.observations.textBridge.focus = await driver.eval(() => document.activeElement?.id ?? null);
  await driver.fill('game-text','Web Base');
  await driver.click('game-text-submit');
  await until(async () => !(await read()).textPanel, 'text panel closed', 15000);
  await sleep(1800);
  await driver.shot?.('after-text');
  if ((await read()).saved?.includes('Saved in this browser')) throw Error('Unexpected already-persisted save before probe');
  if (driver.save) await driver.save(); else await driver.eval(saveProbe);
  await until(async () => (await read()).saved?.includes('Saved in this browser'), 'native save', 20000);
  await driver.click('export-saves');
  const text = await until(() => driver.eval(() => window.__qa.exportText), 'native save export', 20000);
  const documents = parseAllDocuments(text);
  if (documents.some(doc => doc.errors.length)) throw Error('Native save is not valid YAML');
  const game = documents.map(doc => doc.toJSON()).find(value => Array.isArray(value?.bases));
  if (game?.bases?.length !== 1 || game.bases[0].name !== 'Web Base') throw Error('Base name did not survive native save');
  receipt.observations.nativeSave = { baseNameVerified: true, baseCount: game.bases.length };
  receipt.result = 'PASS';
} catch (error) {
  receipt.error = String(error.message).slice(0, 1000);
  process.exitCode = 1;
} finally {
  if (driver) {
    try { lastState = await driver.eval(state); if (receipt.result !== 'PASS') await driver.shot?.('failure'); } catch {}
  }
  if (lastState) {
    try { receipt.observations.graphicsProbe = await driver.eval(graphicsProbe); } catch {}
    receipt.observations.host = lastState.host;
    receipt.observations.finalStatus = lastState.status;
    receipt.logs = { engine: lastState.log?.slice(-100), console: lastState.console, errors: lastState.errors, uiError: lastState.error };
    const combined = [...(lastState.log ?? []), ...(lastState.errors ?? [])].join('\n');
    if (/Uncaught (?:Error|RuntimeError)|RuntimeError:|Aborted\(|\bFATAL\b/i.test(combined)) {
      receipt.result = 'FAIL'; receipt.error ??= 'Fatal runtime message observed'; process.exitCode = 1;
    }
  }
  try { await driver?.close(); } catch {}
  try { await browser?.close(); } catch {}
  if (appium) appium.kill();
  if (sim) {
    try { simctl('shutdown',sim); } catch {}
    try { simctl('delete',sim); } catch {}
  }
  await new Promise(resolve => server.close(resolve));
  if (receipt.result !== 'PASS' && appiumLog) console.error('Appium diagnostic tail:', appiumLog.slice(-2000));
  await writeFile(process.env.RECEIPT, JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ target, result: receipt.result, observations: receipt.observations, error: receipt.error,
    engineMessages: receipt.logs.engine?.length, consoleMessages: receipt.logs.console?.length, uiError: receipt.logs.uiError }));
}
