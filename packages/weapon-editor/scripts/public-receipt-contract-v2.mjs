// Public-only structural contract. No private identity, approval or lifecycle metadata.
import { createHash } from 'node:crypto';

const PROJECT = 'SemperSupra/oxce-mod-studio';
const MANIFEST = 'promotion-manifest.json';
const MANIFEST_KIND = 'oxce-mod-studio-public-promotion-manifest';
const RECEIPT_KIND = 'oxce-mod-studio-public-release-receipt';
const MAX_FILES = 4096;
const fail = message => { throw new Error(message); };
const check = (condition, message) => { if (!condition) fail(message); };
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;
export function sha256(data) { return createHash('sha256').update(data).digest('hex'); }
function hex(value, n, label) {
  check(typeof value === 'string' && value.length === n && /^[0-9a-f]+$/.test(value), 'Invalid ' + label);
  return value;
}
function exactKeys(value, keys, label) {
  check(record(value) && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k)), 'Unexpected ' + label + ' fields');
}
export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (record(value)) return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
  check(value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isSafeInteger(value), 'Noncanonical JSON value');
  return JSON.stringify(value);
}
export function portablePath(value) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 512 &&
    !/[\x00-\x1f\x7f\\:<>\"|?*]/.test(value), 'Unsafe public path');
  for (const part of value.split('/')) {
    check(part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git' &&
      !/[. ]$/.test(part) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      'Unsafe public path segment');
  }
  return value;
}
const pathKey = p => p.normalize('NFC').toLowerCase();
export function canonicalEntries(entries, { allowManifest = false } = {}) {
  check(Array.isArray(entries) && entries.length <= MAX_FILES, 'Invalid public entry count');
  const seen = new Set();
  const normalized = entries.map(e => {
    exactKeys(e, ['path', 'gitMode', 'size', 'sha256'], 'public entry');
    const path = portablePath(e.path);
    const key = pathKey(path);
    check((allowManifest || key !== MANIFEST) && !key.startsWith(MANIFEST+'/') && !seen.has(key), 'Duplicate, reserved, or colliding public path');
    seen.add(key);
    check(['100644', '100755'].includes(e.gitMode), 'Unsupported public Git mode');
    check(Number.isSafeInteger(e.size) && e.size >= 0, 'Invalid public byte length');
    return { path, gitMode: e.gitMode, size: e.size, sha256: hex(e.sha256, 64, 'public bytes digest') };
  }).sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  // A file cannot also be an ancestor directory, including case/NFC aliases.
  const directories = new Map();
  for (const {path} of normalized) {
    const parts = path.split('/');
    for (let i=1;i<parts.length;i++) {
      const prefix=parts.slice(0,i).join('/'), key=pathKey(prefix);
      check(!seen.has(key), 'Public file/directory collision');
      check(!directories.has(key)||directories.get(key)===prefix, 'Public directory case or normalization collision');
      directories.set(key,prefix);
    }
  }
  return normalized;
}
export function publicContentDigest(entries) { return sha256(canonicalJson(canonicalEntries(entries))); }
export function makePublicManifest({ publicProjectionBaseSha, managed }) {
  const entries = canonicalEntries(managed);
  check(entries.length > 0 && entries.length < MAX_FILES, 'Empty or oversized managed projection');
  return { schema: 2, kind: MANIFEST_KIND, project: PROJECT,
    publicProjectionBaseSha: hex(publicProjectionBaseSha, 40, 'public parent'), managed: entries };
}
export function manifestBytes(document) {
  return Buffer.from(JSON.stringify(document, null, 2) + '\n', 'utf8');
}
export function finalizePublicManifest(draft, retained) {
  const canonical = validatePublicManifest(draft, {requireReceipt:false});
  check(!Object.hasOwn(canonical,'releaseReceipt'), 'Expected unfinalized public manifest');
  const kept = canonicalEntries(retained);
  const all = canonicalEntries([...canonical.managed, ...kept]);
  check(all.length < MAX_FILES, 'Tracked file limit');
  const body = {
    schema: 2, kind: RECEIPT_KIND,
    publicProjectionBaseSha: canonical.publicProjectionBaseSha,
    manifestPayloadSha256: sha256(manifestBytes(canonical)),
    retained: kept, expectedTrackedFileCount: all.length + 1,
    trackedContentSha256: publicContentDigest(all),
    authorizationAssurance: {mode:'structural-hash-commitment', cryptographicallySigned:false}
  };
  return {...canonical, releaseReceipt:{...body, receiptPayloadSha256:sha256(canonicalJson(body))}};
}
export function validatePublicManifest(document, {requireReceipt=true} = {}) {
  check(record(document), 'Invalid public manifest');
  const hasReceipt = Object.hasOwn(document,'releaseReceipt');
  exactKeys(document, ['schema','kind','project','publicProjectionBaseSha','managed',
    ...(hasReceipt?['releaseReceipt']:[])], 'public manifest');
  check(document.schema===2 && document.kind===MANIFEST_KIND && document.project===PROJECT, 'Unsupported public manifest identity');
  const draft = makePublicManifest(document);
  check(canonicalJson(document.managed)===canonicalJson(draft.managed), 'Noncanonical managed entries');
  if (!hasReceipt) {
    check(!requireReceipt, 'Missing public release receipt');
    return draft;
  }
  const supplied = document.releaseReceipt;
  check(record(supplied), 'Invalid public release receipt');
  const expected = finalizePublicManifest(draft, supplied.retained);
  check(canonicalJson(document)===canonicalJson(expected), 'Public receipt payload mismatch or forbidden fields');
  return expected;
}
export function verifyPublicTree(document, {publicHeadSha, parentShas, entries, retainedBaseEntries}) {
  const canonical = validatePublicManifest(document);
  hex(publicHeadSha,40,'public HEAD');
  check(Array.isArray(parentShas) && parentShas.length===1 && parentShas[0]===canonical.publicProjectionBaseSha,
    'Public HEAD is not a direct child of the projection base');
  const retainedBase = canonicalEntries(retainedBaseEntries);
  check(canonicalJson(retainedBase)===canonicalJson(canonical.releaseReceipt.retained),
    'Retained content does not match the actual public parent tree');
  const bytes = manifestBytes(canonical);
  const expected = canonicalEntries([...canonical.managed,...canonical.releaseReceipt.retained,
    {path:MANIFEST,gitMode:'100644',size:bytes.length,sha256:sha256(bytes)}], {allowManifest:true});
  const actual = canonicalEntries(entries,{allowManifest:true});
  check(canonicalJson(expected)===canonicalJson(actual), 'Public tracked content, mode, or path set mismatch');
  return {schema:2,status:'pass',publicHeadSha,publicProjectionBaseSha:canonical.publicProjectionBaseSha,
    trackedContentSha256:canonical.releaseReceipt.trackedContentSha256,
    receiptPayloadSha256:canonical.releaseReceipt.receiptPayloadSha256,
    authorizationAssurance:canonical.releaseReceipt.authorizationAssurance};
}
// Caller must obtain entries from the exact committed public tree, not trust
// the document's own assertions. Structural verification is not authorization.
