// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { requestJSON } from './http-json.mjs';

test('reads delayed local Appium-style JSON responses within the bounded idle timeout', async () => {
  const server = createServer((_request, response) => {
    setTimeout(() => { response.writeHead(201, { 'content-type': 'application/json' }); response.end('{"value":{"sessionId":"ready"}}'); }, 40);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const result = await requestJSON(`http://127.0.0.1:${server.address().port}/session`, { method: 'POST', body: '{}' });
    assert.equal(result.status, 201);
    assert.equal(result.data.value.sessionId, 'ready');
  } finally { server.close(); await once(server, 'close'); }
});

test('bounds a stalled local Appium-style response', async () => {
  const server = createServer(() => {});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await assert.rejects(requestJSON(`http://127.0.0.1:${server.address().port}/session`, { timeoutMs: 100, idleTimeoutMs: 30 }), /HTTP response idle for 30ms/);
  } finally { server.closeAllConnections(); server.close(); await once(server, 'close'); }
});

test('enforces an absolute deadline while response chunks keep arriving', async () => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.write('{"value":');
    const timer = setInterval(() => response.write('1'), 10);
    response.on('close', () => clearInterval(timer));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await assert.rejects(requestJSON(`http://127.0.0.1:${server.address().port}/session`, { timeoutMs: 65, idleTimeoutMs: 25 }),
      /HTTP request timed out after 65ms/);
  } finally { server.closeAllConnections(); server.close(); await once(server, 'close'); }
});
