module.exports = async (page, input) => {
  const context = page.context();
  const requireValue = (condition, message) => { if (!condition) throw Error(message); };
  await page.goto(input.origin);
  const info = await page.evaluate(() => ({
    userAgent: navigator.userAgent, now: new Date().toISOString(), secure: isSecureContext,
  }));
  requireValue(info.secure, 'fixture requires trustworthy loopback');
  requireValue(await page.evaluate(() => active()) === null, 'initial profile not clean');
  const first = await page.evaluate(async () => commit(await prepare(1)));
  const controls = [];
  async function refuse(name, test, verify, pattern) {
    let reason;
    try { await test(); } catch (error) { reason = String(error); }
    requireValue(reason && (pattern instanceof RegExp ? pattern.test(reason) : reason.includes(pattern)), name + ': ' + reason);
    const stored = await verify();
    controls.push({ name, reason, stored });
  }
  const read = () => page.evaluate(() => verifyStored());
  await refuse('truncated TCP response', () => page.evaluate(() => prepare(2, 'truncate')), read, /Failed to fetch|NetworkError|Load failed|Content-Length header of network response exceeds response Body/i);
  await refuse('changed network target bytes', () => page.evaluate(() => prepare(2, 'tamper')), read, 'target bytes');
  await refuse('interruption after IndexedDB write', () => page.evaluate(async () => commit(await prepare(2), true)), read, 'interrupted after put');
  requireValue(controls.every(x => x.stored.sequence === 1), 'prior signed bytes lost');
  const peer = await context.newPage();
  await peer.goto(input.origin);
  await Promise.all([page.evaluate(async () => { window.staged = await prepare(2); }),
    peer.evaluate(async () => { window.staged = await prepare(2); })]);
  const results = await Promise.allSettled([page.evaluate(() => commit(window.staged)),
    peer.evaluate(() => commit(window.staged))]);
  const wins = results.filter(x => x.status === 'fulfilled');
  const losses = results.filter(x => x.status === 'rejected');
  requireValue(wins.length === 1 && losses.length === 1 && String(losses[0].reason).includes('write fence'), 'tab arbitration');
  const second = await peer.evaluate(() => verifyStored());
  requireValue(second.sequence === 2, 'peer did not observe winner');
  const third = await peer.evaluate(async () => commit(await prepare(3)));
  await peer.close();
  const reopened = await context.newPage();
  await reopened.goto(input.origin);
  const final = await reopened.evaluate(() => verifyStored());
  await refuse('signed stale generation', () => reopened.evaluate(() => prepare(2)),
    () => reopened.evaluate(() => verifyStored()), 'timestamp rollback');
  requireValue(first.target === 'v1' && second.target === 'v2' &&
    third.target === 'v1' && final.sequence === 3 && final.artifacts === 11, 'generation or bytes mismatch');
  const request = await reopened.request.get(input.origin + '/receipt/' + input.token);
  const requests = await request.json();
  if (input.shutdown) {
    await reopened.request.post(input.origin + '/shutdown/' + input.token);
    await refuse('origin unavailable after commit', () => reopened.evaluate(() => prepare(4)),
      () => reopened.evaluate(() => verifyStored()), 'Failed to fetch');
  }
  return { status: 'PASS', scope: 'fixed T1 wire and atomic signed payload persistence',
    ...info, transport: 'actual HTTP TCP loopback in the isolated browser container',
    restart: 'tab closed/reopened in same browser process and context',
    first, second, third, final, controls,
    race: { accepted: wins[0].value.sequence, refused: String(losses[0].reason) }, requests };
}
