import { portablePath, validateFiles, unpackZip } from './portable-files.mjs';
export const LIMITS = Object.freeze({ files: 2000, bytes: 32 * 1024 * 1024, bundle: 48 * 1024 * 1024 });
const FORMAT = 'oxce-portable-project/v1';
const encoder = new TextEncoder();
export function safePath(path) {
  return portablePath(path);
}
export async function digest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
}
function encode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
function decode(s) {
  if (typeof s !== 'string' || s.length > Math.ceil(LIMITS.bytes / 3) * 4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(s))
    throw new Error('Invalid base64 data');
  const raw = atob(s);
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  if (encode(bytes) !== s) throw new Error('Noncanonical base64 data');
  return bytes;
}
export async function prepareFiles(input) {
  if (!Array.isArray(input) || input.length > LIMITS.files) throw new Error('Too many files');
  const seen = new Set(), result = []; let total = 0;
  for (const file of input) {
    const path = safePath(file.path), key = path.toLowerCase();
    if (seen.has(key)) throw new Error('Duplicate file path: ' + path);
    seen.add(key);
    if (!(file.bytes instanceof Uint8Array)) throw new Error('Invalid file bytes');
    total += file.bytes.length;
    if (total > LIMITS.bytes) throw new Error('Local package exceeds 32 MiB');
    const bytes = file.bytes.slice();
    result.push({ path, bytes, sha256: await digest(bytes) });
  }
  for (const key of seen) {
    const parts = key.split('/');
    for (let n = 1; n < parts.length; n++) if (seen.has(parts.slice(0, n).join('/')))
      throw new Error('File and directory path collision');
  }
  if (result.length) validateFiles(result);
  return result.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
export async function packProject(input) {
  const files = await prepareFiles(input);
  return JSON.stringify({ format: FORMAT, files: files.map(f => ({
    path: f.path, size: f.bytes.length, sha256: f.sha256, base64: encode(f.bytes)
  })) });
}
export async function unpackProject(json) {
  if (typeof json !== 'string' || encoder.encode(json).length > LIMITS.bundle) throw new Error('Bundle exceeds size limit');
  const bundle = JSON.parse(json);
  if (bundle?.format !== FORMAT || !Array.isArray(bundle.files) || bundle.files.length > LIMITS.files)
    throw new Error('Unsupported portable project');
  let total = 0; const input = [];
  for (const f of bundle.files) {
    if (!f || !Number.isSafeInteger(f.size) || f.size < 0 || !/^[a-f0-9]{64}$/.test(f.sha256))
      throw new Error('Invalid file metadata');
    total += f.size;
    if (total > LIMITS.bytes || typeof f.base64 !== 'string' || f.base64.length !== Math.ceil(f.size / 3) * 4)
      throw new Error('Invalid file size');
    const bytes = decode(f.base64);
    if (bytes.length !== f.size || await digest(bytes) !== f.sha256) throw new Error('Integrity mismatch');
    input.push({ path: f.path, bytes });
  }
  return prepareFiles(input);
}
// The offline Go packer wraps files/ entries with a verified manifest.
export async function openLocalZip(bytes) {
  const entries = await unpackZip(bytes);
  const manifest = entries.find(f => f.path === 'manifest.json');
  if (!manifest || !entries.some(f => f.path.startsWith('files/'))) return prepareFiles(entries);
  let parsed;
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(manifest.bytes)); }
  catch { throw new Error('Invalid local packer manifest.'); }
  if (parsed?.format !== 'oxce-local-files/v1') return prepareFiles(entries);
  if (!Array.isArray(parsed.files) || parsed.files.length !== entries.length - 1)
    throw new Error('Local packer manifest count differs.');
  const byPath = new Map(entries.filter(f => f.path.startsWith('files/')).map(f => [f.path.slice(6), f]));
  const files = [];
  for (const record of parsed.files) {
    if (!record || typeof record.path !== 'string') throw new Error('Invalid local packer record.');
    const file = byPath.get(record.path);
    if (!file || file.bytes.length !== record.size || await digest(file.bytes) !== record.sha256)
      throw new Error('Local packer integrity check failed.');
    byPath.delete(record.path);
    files.push({ path:record.path, bytes:file.bytes });
  }
  if (byPath.size) throw new Error('Unexpected local packer entries.');
  return prepareFiles(files);
}

// Only write locally changed files. A baseline captured when the working copy
// was loaded prevents a stale editor from authorizing a newer source revision.
// The repository's atomic writeFiles check still guards the race after planning.
export function planWorkspaceChanges(files, snapshot, baseline = null) {
  const current = new Map(snapshot.files.map(file => [file.path, file.sha256]));
  const expected = baseline ?? current;
  const nextBaseline = new Map(expected);
  const changes = [];
  for (const file of files) {
    const prior = expected.get(file.path) ?? null;
    const now = current.get(file.path) ?? null;
    if (file.sha256 === prior) continue;
    if (file.sha256 === now) {
      nextBaseline.set(file.path, now);
      continue;
    }
    if (now !== prior) throw new Error('Working copy changed: ' + file.path +
      '. Download your edits, then reload the working copy before applying.');
    changes.push({ path:file.path, bytes:file.bytes, expectedSha256:prior });
    nextBaseline.set(file.path, file.sha256);
  }
  return { changes, nextBaseline };
}
