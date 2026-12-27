// Qualification overlay. The compiled engine and game bytes stay unchanged.
// Recalculate the offline inventory after replacing the source host files.
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const root = join(process.env.STAGE_DIR, 'preview');
const hash = data => createHash('sha256').update(data).digest('hex');
const manifestPath = join(root, 'precache.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
if (hash(JSON.stringify(manifest.files)) !== manifest.release) throw Error('Original precache identity differs');
const oldRelease = manifest.release;
for (const name of ['index.html', 'app.mjs', 'styles.css', 'host-feedback.mjs', 'stale-shell.mjs']) {
  await copyFile(join('rdte/runtime-host', name), join(root, name));
  const bytes = await readFile(join(root, name));
  const item = { url: name, sha256: hash(bytes), size: bytes.length, offline: true };
  const existing = manifest.files.findIndex(file => file.url === name);
  if (existing < 0) manifest.files.push(item); else manifest.files[existing] = item;
}
manifest.files.sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
manifest.release = hash(JSON.stringify(manifest.files));
const workerPath = join(root, 'sw.js');
const worker = await readFile(workerPath, 'utf8');
if (!worker.includes(oldRelease)) throw Error('Original service worker identity missing');
await writeFile(workerPath, worker.replaceAll(oldRelease, manifest.release));
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ overlay: 'host source only', original: oldRelease, qualification: manifest.release }));
