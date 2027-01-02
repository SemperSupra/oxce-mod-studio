import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  cwd: root,
  env: { ...process.env, PORT: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
  windowsHide: true
});
let serverError;
let serverClosed = false;
let serverUrl;
let serverOutput = '';
server.on('error', error => { serverError = error; });
server.on('close', () => { serverClosed = true; });
server.stdout.setEncoding('utf8');
server.stdout.on('data', chunk => {
  serverOutput += chunk;
  serverUrl ??= serverOutput.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
});

try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (serverError) throw serverError;
    if (server.exitCode !== null) throw new Error(`Editor server exited early (${server.exitCode})`);
    if (serverUrl) {
      try {
        const response = await fetch(`${serverUrl}/`);
        if (response.ok) { ready = true; break; }
      } catch { /* Wait for the loopback server to become reachable. */ }
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error(`Editor server did not become ready: ${serverOutput}`);
  const result = spawnSync(process.execPath, ['tests/browser.smoke.mjs'], {
    cwd: root,
    env: { ...process.env, EDITOR_URL: `${serverUrl}/` },
    stdio: 'inherit',
    windowsHide: true
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Standalone browser smoke exited with ${result.status}`);
} finally {
  if (!serverClosed) {
    const stopped = new Promise(resolve => server.once('close', resolve));
    server.kill();
    await stopped;
  }
}
