import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT ?? 4173);
const url = `http://127.0.0.1:${port}/`;
const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  cwd: root,
  env: { ...process.env, PORT: String(port) },
  stdio: 'ignore',
  windowsHide: true
});
let serverError;
let serverClosed = false;
server.on('error', error => { serverError = error; });
server.on('close', () => { serverClosed = true; });

try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (serverError) throw serverError;
    if (server.exitCode !== null) throw new Error(`Editor server exited early (${server.exitCode})`);
    try {
      const response = await fetch(url);
      if (response.ok) { ready = true; break; }
    } catch { /* Wait for the loopback server to bind. */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error('Editor server did not become ready');
  const result = spawnSync(process.execPath, ['tests/browser.smoke.mjs'], {
    cwd: root,
    env: { ...process.env, EDITOR_URL: url },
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
