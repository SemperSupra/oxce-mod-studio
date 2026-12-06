const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const playwright = require('playwright');
const runFixture = require('./run-fixture.cjs');

const [engine, fixture, scratch, evidence] = process.argv.slice(2);
assert.ok(['chromium', 'firefox', 'webkit'].includes(engine));
const browser = playwright[engine];
const profile = path.join(scratch, 'profile');
const errors = [];
const result = { engine, node: process.version, playwright: require('playwright/package.json').version };
let child;
let context;

function bounded(promise, seconds, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label + ' timed out')), seconds * 1000);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function openProfile(origin) {
  context = await browser.launchPersistentContext(profile, {headless: true});
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  const page = await context.newPage();
  await page.goto(origin);
  assert.equal(await page.evaluate(() => isSecureContext), true);
  return page;
}

async function main() {
  await mkdir(evidence, {recursive: true});
  try {
    child = spawn(process.execPath, [path.join(fixture, 'server.cjs')], {stdio: ['ignore', 'pipe', 'pipe']});
    const lines = readline.createInterface({input: child.stdout});
    const [line] = await bounded(Promise.race([
      once(lines, 'line'),
      once(child, 'exit').then(() => { throw new Error('fixture server exited before listening'); }),
    ]), 6, 'fixture server');
    const {port, token} = JSON.parse(line);
    const origin = 'http://127.0.0.1:' + port;
    const first = await openProfile(origin);
    result.initial = await runFixture(first, {origin, token, shutdown: false});
    await context.close();
    context = undefined;

    // Closing a persistent Playwright context closes its entire browser.
    // Reopen the same profile in a new browser instance before reading storage.
    const reopened = await openProfile(origin);
    const afterRestart = await reopened.evaluate(() => verifyStored());
    assert.deepEqual(afterRestart, result.initial.final);
    result.afterRestart = afterRestart;

    const stopped = once(child, 'exit');
    const shutdown = await reopened.request.post(origin + '/shutdown/' + token);
    assert.ok(shutdown.ok());
    const [exitCode] = await bounded(stopped, 10, 'fixture server shutdown');
    assert.equal(exitCode, 0);
    assert.deepEqual(await reopened.evaluate(() => verifyStored()), afterRestart);
    let refusal;
    try { await reopened.evaluate(() => prepare(4)); } catch (error) { refusal = String(error); }
    assert.match(refusal ?? '', /Failed to fetch|NetworkError|Load failed/i);
    assert.deepEqual(await reopened.evaluate(() => verifyStored()), afterRestart);
    result.afterOriginShutdown = { refusal, stored: afterRestart };
    if (engine === 'firefox') {
      // Firefox also emits pageerror for rejected page.evaluate operations.
      // Attribute each event once, to a refusal verified by this fixture.
      const expected = [...result.initial.controls.map(control => ({
        name: control.name, reason: control.reason,
      })), {name: 'competing tab', reason: result.initial.race.refused},
      {name: 'origin unavailable', reason: refusal}];
      const attributed = [];
      const unexpected = errors.filter(message => {
        const match = expected.findIndex(control => control.reason.split('\n', 1)[0]
          .replace(/^Error: page\.evaluate: /, '') === message);
        if (match < 0) return true;
        const [control] = expected.splice(match, 1);
        attributed.push({name: control.name, message});
        return false;
      });
      result.attributedPageErrors = attributed;
      assert.deepEqual(unexpected, []);
    } else {
      assert.deepEqual(errors, []);
    }
    result.status = 'PASS';
  } catch (error) {
    result.status = 'FAIL';
    result.failure = String(error);
    process.exitCode = 1;
  } finally {
    if (context) await context.close();
    if (child && child.exitCode === null && child.signalCode === null) child.kill();
    result.pageErrors = errors;
    await writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify({ engine, status: result.status, failure: result.failure,
      restart: result.afterRestart?.sequence, refusals: result.initial?.controls.length }));
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
