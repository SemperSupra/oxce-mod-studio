const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const playwright = require('playwright');

const [engine, fixture, scratch, evidence] = process.argv.slice(2);
assert.ok(['chromium', 'firefox', 'webkit'].includes(engine));
const profile = path.resolve(scratch, 'profile');
const result = { engine, node: process.version, playwright: require('playwright/package.json').version };
let child;
let context;

async function openProfile() {
  context = await playwright[engine].launchPersistentContext(profile, {
    headless: true,
    executablePath: process.env.CEDAR_BROWSER_EXECUTABLE || undefined,
  });
  context.setDefaultTimeout(15000);
  return context.newPage();
}

async function closeProfile() {
  await context.close();
  context = undefined;
}

async function refuse(page, address, reason) {
  const response = await page.goto(address, {timeout: 15000});
  assert.equal(response.status(), 503);
  assert.equal((await page.locator('body').innerText()).trim(), reason);
  assert.equal(await page.evaluate(() => typeof verifyStored), 'undefined');
  return {status: response.status(), reason};
}

async function main() {
  await mkdir(evidence, {recursive: true});
  try {
    child = spawn(process.execPath, [path.resolve(fixture, 'server.cjs')], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const lines = readline.createInterface({input: child.stdout});
    const [line] = await Promise.race([
      once(lines, 'line', {signal: AbortSignal.timeout(10000)}),
      once(child, 'exit').then(() => { throw new Error('fixture server exited before listening'); }),
    ]);
    const {port, token} = JSON.parse(line);
    const origin = 'http://127.0.0.1:' + port;
    const address = origin + '/cold.html';
    const online = await openProfile();
    assert.equal((await online.goto(address)).status(), 200);
    result.online = await online.evaluate(async () => {
      await navigator.serviceWorker.register('/worker.js');
      await navigator.serviceWorker.ready;
      for (const sequence of [1, 2, 3]) await commit(await prepare(sequence));
      return verifyStored();
    });
    assert.equal(result.online.sequence, 3);
    assert.equal(result.online.artifacts, 11);
    assert.ok(Date.parse(result.online.expires) > Date.now());
    result.onlineShell = await online.evaluate(async () => {
      const cache = await caches.open('cedar-fixed-shell-v1');
      const entries = (await cache.keys()).map(request => request.url);
      return {
        entries,
        relativeHit: Boolean(await cache.match('/cold.html')),
        absoluteHit: Boolean(await cache.match(new URL('/cold.html', location.href).href)),
      };
    });
    await closeProfile();

    const stopped = once(child, 'exit', {signal: AbortSignal.timeout(10000)});
    const shutdown = await fetch(origin + '/shutdown/' + token, {method: 'POST'});
    assert.equal(shutdown.ok, true);
    await shutdown.text();
    assert.deepEqual(await stopped, [0, null]);
    await assert.rejects(fetch(address), error => error.cause?.code === 'ECONNREFUSED');
    result.originStoppedBeforeProfileReopen = true;

    const offline = await openProfile();
    const response = await offline.goto(address);
    result.coldHttp = { status: response.status() };
    if (response.status() !== 200) {
      result.coldHttp.body = await response.text();
      result.coldHttp.cache = await offline.evaluate(async () => {
        const cache = await caches.open('cedar-fixed-shell-v1');
        return (await cache.keys()).map(request => request.url);
      }).catch(error => ({ diagnosticError: error.message }));
    }
    assert.equal(response.status(), 200);
    result.cold = await offline.evaluate(async () => {
      const controlled = Boolean(navigator.serviceWorker.controller);
      const active = await verifyStored();
      const shellCache = await caches.open('cedar-fixed-shell-v1');
      const entries = (await shellCache.keys()).map(request => new URL(request.url).pathname);
      let refusal;
      try { await prepare(4); } catch (error) { refusal = error.message; }
      const afterRefusal = await verifyStored();
      const blocked = new Promise(resolve => {
        addEventListener('securitypolicyviolation', event => resolve(event.violatedDirective), {once: true});
      });
      const script = document.createElement('script');
      script.textContent = 'window.cedarUnexpectedExecution = true';
      document.head.append(script);
      const directive = await Promise.race([blocked, new Promise(resolve => setTimeout(resolve, 2000))]);
      return { controlled, active, entries, refusal, afterRefusal, directive,
        markerRan: Boolean(window.cedarUnexpectedExecution) };
    });
    assert.equal(result.cold.controlled, true);
    assert.deepEqual(result.cold.active, result.online);
    assert.deepEqual(result.cold.entries, ['/cold.html']);
    assert.match(result.cold.refusal ?? '', /Failed to fetch|NetworkError|Load failed/i);
    assert.deepEqual(result.cold.afterRefusal, result.online);
    assert.match(result.cold.directive ?? '', /^script-src/);
    assert.equal(result.cold.markerRan, false);

    await offline.evaluate(async () => {
      const cache = await caches.open('cedar-fixed-shell-v1');
      await cache.put('/cold.html', new Response('<script>window.cedarTampered = true</script>'));
    });
    await closeProfile();
    const tampered = await openProfile();
    result.tampered = await refuse(tampered, address, 'shell digest');
    assert.equal(await tampered.evaluate(() => window.cedarTampered), undefined);
    assert.equal(await tampered.evaluate(async () => (await caches.open('cedar-fixed-shell-v1'))
      .delete('/cold.html')), true);
    await closeProfile();
    result.missing = await refuse(await openProfile(), address, 'shell unavailable');
    result.status = 'PASS';
  } catch (error) {
    result.status = 'FAIL';
    result.failure = error.stack;
    process.exitCode = 1;
  } finally {
    if (context) await closeProfile();
    if (child && child.exitCode === null && child.signalCode === null) child.kill();
    await writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify({engine, status: result.status, failure: result.failure,
      restartedSequence: result.cold?.active.sequence, tampered: result.tampered, missing: result.missing}));
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
