// Fixed signed fixture. No executable payload is launched.
const fail = message => { throw Error(message); };
const requireValue = (condition, message) => condition || fail(message);
const openStore = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('cedar-wire-fixture', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('activation');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const active = async () => {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('activation').objectStore('activation').get('stable');
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
};

async function verifyChain(read, sequence, previous) {
  const verifier = createVerifier(read);
  const pointer = await verifier.verify(await verifier.bootstrap(), sequence, previous);
  requireValue(pointer.target === 'v1' || pointer.target === 'v2', 'unexpected Cabin');
  const prefix = 'cabins/' + pointer.target + '/';
  const bytes = await read(prefix + 'blueprint.json');
  requireValue(await verifier.sha(bytes) === pointer.blueprintSha256, 'blueprint digest');
  const cabin = verifier.parse(bytes);
  requireValue(cabin.release === pointer.release && cabin.artifacts.length === 11, 'Cabin binding');
  const paths = new Set();
  let payloadBytes = 0;
  for (const artifact of cabin.artifacts) {
    requireValue(/^[A-Za-z0-9._/-]+$/.test(artifact.url) && !artifact.url.startsWith('/') &&
      artifact.url.split('/').every(part => part && part !== '..' && part !== '.') &&
      !paths.has(artifact.url), 'artifact path');
    paths.add(artifact.url);
    const raw = await read(prefix + artifact.url);
    requireValue(raw.length === artifact.size && await verifier.sha(raw) === artifact.sha256, 'artifact bytes');
    payloadBytes += raw.length;
  }
  return { ...pointer, artifacts: paths.size, payloadBytes };
}

async function prepare(sequence, fault) {
  const previous = (await active())?.pointer.sequence ?? 0;
  const records = {};
  const reader = async name => {
    const url = new URL('/' + name, location.origin);
    if (fault) url.searchParams.set('fault', fault);
    const response = await fetch(url, { cache: 'no-store', redirect: 'error' });
    requireValue(response.ok, 'HTTP ' + response.status);
    const bytes = new Uint8Array(await response.arrayBuffer());
    records[name] = bytes;
    return bytes;
  };
  const pointer = await verifyChain(reader, sequence, previous);
  return { previous, pointer, records };
}

async function commit(candidate, interrupt = false) {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('activation', 'readwrite');
      const store = transaction.objectStore('activation');
      let reason;
      const abort = message => { reason = Error(message); transaction.abort(); };
      transaction.onabort = () => reject(reason ?? transaction.error);
      transaction.oncomplete = () => resolve(candidate.pointer);
      const request = store.get('stable');
      request.onsuccess = () => {
        const current = request.result?.pointer.sequence ?? 0;
        if (current !== candidate.previous || candidate.pointer.sequence <= current) return abort('write fence');
        if (Date.parse(candidate.pointer.expires) <= Date.now()) return abort('expired at commit');
        const write = store.put({ pointer: candidate.pointer, records: candidate.records }, 'stable');
        if (interrupt) write.onsuccess = () => abort('interrupted after put');
      };
    });
  } finally { db.close(); }
}

async function verifyStored() {
  const entry = await active();
  if (!entry) return null;
  const read = async name => entry.records[name] ?? fail('missing stored byte record');
  const verified = await verifyChain(read, entry.pointer.sequence, entry.pointer.sequence - 1);
  requireValue(JSON.stringify(verified) === JSON.stringify(entry.pointer), 'stored pointer mismatch');
  return { ...verified, records: Object.keys(entry.records).length };
}
