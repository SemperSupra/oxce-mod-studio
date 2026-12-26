import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { localDriverRequest } from './local-driver-http.mjs';
test('waits for delayed local driver responses and reports errors', async () => {
  const server = createServer((req, res) => {
    setTimeout(() => {
      res.writeHead(req.url === '/bad' ? 500 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(req.url === '/bad' ? { value: { error: 'failed', message: 'driver failed' } } : { value: 'ready' }));
    }, 30);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    assert.equal(await localDriverRequest(server.address().port, 'POST', '/session', {}), 'ready');
    await assert.rejects(localDriverRequest(server.address().port, 'GET', '/bad'), /driver failed/);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
