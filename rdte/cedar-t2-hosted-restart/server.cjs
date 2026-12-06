const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const token = randomUUID();
const requests = [];
const html = '<!doctype html><meta charset="utf-8"><title>Cedar signed-store fixture</title><h1>Cedar signed-store fixture</h1><script src="/verify.js"></script><script src="/app.js"></script>';
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'POST' && url.pathname === '/shutdown/' + token) {
    res.end('stopping', () => server.close());
    return;
  }
  if (url.pathname === '/receipt/' + token) {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(requests));
    return;
  }
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (url.pathname === '/') {
    res.setHeader('content-type', 'text/html');
    res.end(html);
    return;
  }
  const name = url.pathname.slice(1);
  if (!/^(?:app\.js|verify\.js|(?:bootstrap|metadata|stages|targets|cabins)\/[a-zA-Z0-9./-]+)$/.test(name) ||
      name.split('/').includes('..')) { res.writeHead(404).end(); return; }
  try {
    const body = await fs.readFile(path.join(__dirname, name));
    const fault = url.searchParams.get('fault');
    const isTarget = name.startsWith('targets/');
    requests.push({ name, treatment: isTarget ? fault ?? 'original' : 'original' });
    const headers = { 'content-type': name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream',
      'content-length': body.length, 'cache-control': 'no-store' };
    if (isTarget && fault === 'truncate') {
      res.writeHead(200, headers);
      res.write(body.subarray(0, Math.floor(body.length / 2)), () => res.destroy());
      return;
    }
    if (isTarget && fault === 'tamper') body[0] ^= 1;
    res.writeHead(200, headers).end(body);
  } catch (error) {
    res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
});
server.listen(0, '127.0.0.1', () => {
  console.log(JSON.stringify({port: server.address().port, token}));
});
setTimeout(() => server.close(), 5 * 60 * 1000).unref();
