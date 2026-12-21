// Ordinary repository bytes and revision identity; no OXCE rules interpretation.
const encoder = new TextEncoder();
const MAX_FILES = 4096;
const MAX_BYTES = 128 * 1024 * 1024;
const SHA = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;

export class WorkspaceConflict extends Error {
  constructor(message) { super(message); this.name = 'WorkspaceConflict'; this.code = 'SOURCE_CONFLICT'; }
}
export function sourcePath(value) {
  if (typeof value !== 'string' || !value || value.includes('\\') || value.startsWith('/')) throw new Error('Expected a repository-relative POSIX path');
  const parts = value.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git' ||
    /[<>:"|?*\u0000-\u001f]/u.test(part) || /[. ]$/.test(part) ||
    /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part) || part !== part.normalize('NFC'))) {
    throw new Error('Nonportable or unsafe source path');
  }
  return value;
}
export async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function gitBlob(bytes) {
  const header = encoder.encode(`blob ${bytes.byteLength}\0`), input = new Uint8Array(header.length + bytes.length);
  input.set(header); input.set(bytes, header.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', input))].map(x => x.toString(16).padStart(2, '0')).join('');
}
function copyBytes(value) {
  if (!(value instanceof Uint8Array)) throw new TypeError('Source contents must be Uint8Array bytes');
  if (value.byteLength > MAX_BYTES) throw new Error('Source byte budget exceeded');
  return value.slice();
}
function projectKey(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value)) throw new Error('Invalid project id');
  return value;
}
function repositoryIdentity(repository, commit) {
  const url = new URL(repository);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Repository identity must be an HTTPS URL without credentials');
  if (!COMMIT.test(commit)) throw new Error('An exact Git commit is required');
  return { repository: url.href.replace(/\/$/, ''), commit };
}
function checkPaths(files) {
  const folded = new Set();
  for (const file of files) {
    sourcePath(file.path);
    const key = file.path.toLowerCase();
    if (folded.has(key)) throw new Error('Case-folding path collision');
    folded.add(key);
  }
  for (const name of folded) {
    const parts = name.split('/');
    for (let n = 1; n < parts.length; n++) if (folded.has(parts.slice(0, n).join('/'))) throw new Error('File/directory path collision');
  }
}
async function prepareFiles(input) {
  if (!Array.isArray(input) || !input.length || input.length > MAX_FILES) throw new Error('Invalid source file count');
  let total = 0;
  const files = [];
  for (const entry of input) {
    const bytes = copyBytes(entry.bytes); total += bytes.byteLength;
    if (total > MAX_BYTES) throw new Error('Repository byte budget exceeded');
    const blobSha1 = await gitBlob(bytes);
    if (entry.baseBlobSha1 != null && entry.baseBlobSha1 !== blobSha1) throw new Error(`Imported Git blob mismatch: ${entry.path}`);
    files.push({ path: sourcePath(entry.path), bytes, sha256: await sha256(bytes),
      baseBlobSha1: entry.baseBlobSha1 ?? null, baseSha256: await sha256(bytes), version: 0, modifiedAt: Date.now() });
  }
  checkPaths(files);
  return files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

// Store transaction callbacks are synchronous: IndexedDB transactions must not wait on crypto promises.
export async function openRepository({ store, projectId, repository, commit, files, origin = 'imported-git-snapshot' }) {
  const id = projectKey(projectId), identity = repositoryIdentity(repository, commit);
  const current = await store.readSource(id);
  if (!current) {
    const prepared = await prepareFiles(files);
    await store.updateSource(id, existing => {
      if (existing) throw new WorkspaceConflict('Project was initialized concurrently; reopen it');
      return { id, ...identity, origin, generation: 0, files: prepared, deleted: [] };
    });
  } else if (current.repository !== identity.repository || current.commit !== identity.commit) {
    throw new WorkspaceConflict('Stored working copy belongs to a different repository revision');
  }
  return new RepositoryWorkspace(store, id);
}
export async function openStoredRepository({ store, projectId }) {
  const id = projectKey(projectId);
  if (!await store.readSource(id)) throw new Error('Stored project not found');
  return new RepositoryWorkspace(store, id);
}

// Published updates may advance a clean working copy, but cannot merge or erase
// edits. Generation is local to one exact Git commit; a new baseline starts at 0.
export async function adoptCleanRepositorySnapshot({ store, projectId, repository, commit, files,
  origin = 'published-project-snapshot', expectedCommit, expectedGeneration }) {
  const id = projectKey(projectId), identity = repositoryIdentity(repository, commit);
  if (!COMMIT.test(expectedCommit) || !Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0) {
    throw new Error('Expected prior repository commit and generation are required');
  }
  const prepared = await prepareFiles(files);
  await store.updateSource(id, source => {
    if (!source || source.repository !== identity.repository || source.commit !== expectedCommit || source.generation !== expectedGeneration) {
      throw new WorkspaceConflict('Working-copy identity or generation changed before repository adoption');
    }
    if (source.commit === identity.commit) {
      // An already-current publication is a no-op, even when the user has edits.
      // Its bytes must match the imported baseline, not the current edited tree.
      const baseline = new Map([...source.files.filter(file => file.baseSha256).map(file => [file.path, file.baseSha256]),
        ...source.deleted.map(file => [file.path, file.baseSha256])]);
      if (baseline.size !== prepared.length || prepared.some(file => baseline.get(file.path) !== file.sha256)) {
        throw new WorkspaceConflict('Published bytes differ from the stored baseline at the same Git commit');
      }
      return source;
    }
    if (source.deleted.length || source.files.some(file => file.sha256 !== file.baseSha256)) {
      throw new WorkspaceConflict('Working copy has local edits; keep them before adopting another repository revision');
    }
    const previous = new Map(source.files.map(file => [file.path, file]));
    const nextFiles = prepared.map(file => {
      const old = previous.get(file.path);
      return { ...file, version: (old?.version ?? -1) + 1,
        modifiedAt: Math.max(file.modifiedAt, (old?.modifiedAt ?? 0) + 1) };
    });
    return { ...source, ...identity, origin, generation: 0, files: nextFiles, deleted: [] };
  });
  return new RepositoryWorkspace(store, id);
}

export class RepositoryWorkspace {
  constructor(store, projectId) { this.store = store; this.projectId = projectId; }
  async listFiles() {
    const source = await this.store.readSource(this.projectId);
    return source.files.map(({ path, sha256, version, baseSha256, bytes, modifiedAt }) =>
      ({ path, sha256, version, baseSha256, size: bytes.byteLength, modifiedAt }));
  }
  async readFile(name) {
    sourcePath(name);
    const source = await this.store.readSource(this.projectId), file = source.files.find(x => x.path === name);
    if (!file) throw new Error(`Source file not found: ${name}`);
    return file.bytes.slice();
  }
  // Apply a reviewed set in one store transaction. A concurrent edit rejects the
  // entire import, preserving the previous working copy.
  async writeFiles(input) {
    if (!Array.isArray(input) || !input.length || input.length > MAX_FILES) throw new Error('Invalid import file count');
    checkPaths(input);
    let total = 0;
    const prepared = [];
    for (const entry of input) {
      if (entry.expectedSha256 !== null && !SHA.test(entry.expectedSha256))
        throw new Error('Expected prior source hash is required');
      const bytes = copyBytes(entry.bytes); total += bytes.byteLength;
      if (total > MAX_BYTES) throw new Error('Repository byte budget exceeded');
      prepared.push({ path: sourcePath(entry.path), bytes, sha256: await sha256(bytes), expectedSha256: entry.expectedSha256 });
    }
    const updated = await this.store.updateSource(this.projectId, source => {
      if (!source) throw new Error('Stored project not found');
      const byPath = new Map(source.files.map(file => [file.path, file]));
      for (const entry of prepared) if ((byPath.get(entry.path)?.sha256 ?? null) !== entry.expectedSha256)
        throw new WorkspaceConflict('Source changed: ' + entry.path);
      let changed = 0;
      for (const entry of prepared) {
        const file = byPath.get(entry.path);
        if (file?.sha256 === entry.sha256) continue;
        const base = file ?? source.deleted.find(x => x.path === entry.path);
        byPath.set(entry.path, { path: entry.path, bytes: entry.bytes, sha256: entry.sha256,
          baseSha256: base?.baseSha256 ?? null, baseBlobSha1: base?.baseBlobSha1 ?? null,
          version: (file?.version ?? 0) + 1, modifiedAt: Math.max(Date.now(), (file?.modifiedAt ?? 0) + 1) });
        changed++;
      }
      const files = [...byPath.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
      if (files.length > MAX_FILES || files.reduce((n, file) => n + file.bytes.byteLength, 0) > MAX_BYTES)
        throw new Error('Repository budget exceeded');
      checkPaths(files);
      return changed ? { ...source, files, generation: source.generation + 1,
        deleted: source.deleted.filter(x => !prepared.some(entry => entry.path === x.path)) } : source;
    });
    return { generation: updated.generation };
  }
  async writeFile(name, value, { expectedSha256 } = {}) {
    sourcePath(name);
    if (expectedSha256 !== null && !SHA.test(expectedSha256)) throw new Error('Expected prior source hash is required; use null only for creation');
    const bytes = copyBytes(value), hash = await sha256(bytes);
    const updated = await this.store.updateSource(this.projectId, source => {
      if (!source) throw new Error('Stored project not found');
      const file = source.files.find(x => x.path === name);
      if ((file?.sha256 ?? null) !== expectedSha256) throw new WorkspaceConflict(`Source changed: ${name}`);
      if (file?.sha256 === hash) return source;
      const base = file ?? source.deleted.find(x => x.path === name);
      const files = source.files.filter(x => x.path !== name);
      files.push({ path: name, bytes, sha256: hash, baseSha256: base?.baseSha256 ?? null,
        baseBlobSha1: base?.baseBlobSha1 ?? null, version: (file?.version ?? 0) + 1,
        modifiedAt: Math.max(Date.now(), (file?.modifiedAt ?? 0) + 1) });
      if (files.length > MAX_FILES || files.reduce((total, x) => total + x.bytes.byteLength, 0) > MAX_BYTES) throw new Error('Repository budget exceeded');
      checkPaths(files); files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
      return { ...source, files, generation: source.generation + 1, deleted: source.deleted.filter(x => x.path !== name) };
    });
    return { generation: updated.generation, sha256: hash };
  }
  async deleteFile(name, { expectedSha256 } = {}) {
    sourcePath(name);
    if (!SHA.test(expectedSha256)) throw new Error('Expected prior source hash is required');
    const updated = await this.store.updateSource(this.projectId, source => {
      const file = source?.files.find(x => x.path === name);
      if (!file || file.sha256 !== expectedSha256) throw new WorkspaceConflict(`Source changed: ${name}`);
      const deleted = source.deleted.filter(x => x.path !== name);
      if (file.baseSha256) deleted.push({ path: name, baseSha256: file.baseSha256, baseBlobSha1: file.baseBlobSha1 });
      return { ...source, files: source.files.filter(x => x.path !== name), deleted, generation: source.generation + 1 };
    });
    return { generation: updated.generation };
  }
  async snapshot() {
    const source = await this.store.readSource(this.projectId);
    const files = source.files.map(file => ({ path: file.path, sha256: file.sha256,
      baseBlobSha1: file.baseBlobSha1, bytes: file.bytes.slice() }));
    const treeSha256 = await sha256(encoder.encode(JSON.stringify(files.map(file => [file.path, file.sha256]))));
    return { schema: 1, projectId: source.id, repository: source.repository, commit: source.commit,
      generation: source.generation, treeSha256, origin: source.origin, gitOperations: 'NOT_PROVIDED',
      dirty: !!source.deleted.length || source.files.some(file => file.sha256 !== file.baseSha256), files };
  }
  async renameFile(from, to, { expectedSha256, overwrite = false } = {}) {
    sourcePath(from); sourcePath(to);
    if (!SHA.test(expectedSha256)) throw new Error('Expected prior source hash is required');
    return this.store.updateSource(this.projectId, source => {
      const file = source?.files.find(x => x.path === from), target = source?.files.find(x => x.path === to);
      if (!file || file.sha256 !== expectedSha256) throw new WorkspaceConflict(`Source changed: ${from}`);
      if (from === to) return source;
      if (target && !overwrite) throw new WorkspaceConflict(`Target exists: ${to}`);
      const base = target ?? source.deleted.find(x => x.path === to);
      const files = source.files.filter(x => x.path !== from && x.path !== to);
      files.push({ ...file, path: to, baseSha256: base?.baseSha256 ?? null,
        baseBlobSha1: base?.baseBlobSha1 ?? null, version: file.version + 1, modifiedAt: Date.now() });
      checkPaths(files); files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
      const deleted = source.deleted.filter(x => x.path !== from && x.path !== to);
      if (file.baseSha256) deleted.push({ path: from, baseSha256: file.baseSha256, baseBlobSha1: file.baseBlobSha1 });
      return { ...source, files, deleted, generation: source.generation + 1 };
    }).then(source => ({ generation: source.generation }));
  }
  async changes() {
    const source = await this.store.readSource(this.projectId);
    return [...source.deleted.map(file => ({ ...file, deleted: true })),
      ...source.files.filter(file => file.sha256 !== file.baseSha256).map(file => ({ path: file.path,
        expectedSha256: file.baseSha256, baseBlobSha1: file.baseBlobSha1, sha256: file.sha256, bytes: file.bytes.slice() }))];
  }
  async writeSave(namespace, name, value, { expectedSha256 } = {}) {
    projectKey(namespace); sourcePath(name);
    if (expectedSha256 !== null && !SHA.test(expectedSha256)) throw new Error('Expected prior save hash is required; use null only for creation');
    const bytes = copyBytes(value), hash = await sha256(bytes);
    return this.store.updateSave([this.projectId, namespace, name], previous => {
      if ((previous?.sha256 ?? null) !== expectedSha256) throw new WorkspaceConflict(`Saved state changed in another session: ${name}`);
      return { bytes, sha256: hash, version: (previous?.version ?? 0) + 1 };
    }).then(saved => ({ sha256: saved.sha256, version: saved.version }));
  }
  async readSave(namespace, name) {
    projectKey(namespace); sourcePath(name);
    const saved = await this.store.readSave([this.projectId, namespace, name]);
    return saved ? { bytes: saved.bytes.slice(), sha256: saved.sha256 } : null;
  }
  async listSaveNamespaces(prefix) {
    projectKey(prefix);
    const keys = this.store.listSaveKeys ? await this.store.listSaveKeys([this.projectId]) :
      (await this.store.listSaves([this.projectId])).map(({ key }) => key);
    return [...new Set(keys.filter(key => key.length === 3 && key[0] === this.projectId && typeof key[1] === 'string' &&
      key[1].startsWith(prefix + '.') && /\.(?:a?sav)$/.test(key[2])).map(key => key[1]))].sort();
  }
  async listSaves(namespace) {
    projectKey(namespace);
    return (await this.store.listSaves([this.projectId, namespace])).map(({ key, value }) =>
      ({ name: key[2], sha256: value.sha256, size: value.bytes.byteLength, version: value.version }));
  }
}

