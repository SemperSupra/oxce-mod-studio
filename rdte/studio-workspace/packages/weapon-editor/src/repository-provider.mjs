import { sha256, sourcePath, WorkspaceConflict } from '../../repository-workspace/src/index.mjs';

const encoder = new TextEncoder();
const sameUri = (a, b) => a.toString() === b.toString();

// Repository identity is independent of the host's Git transport. Only the
// documented GitHub SSH endpoints are mapped; credentials never become identity.
export function repositoryIdentityFromGitRemote(value) {
  if (typeof value !== 'string' || !value || value !== value.trim() || /[\u0000-\u0020\u007f]/.test(value)) {
    throw new Error('Unsupported or unsafe Git repository remote');
  }
  const scp = /^git@github\.com:([^?#]+)$/.exec(value);
  let url;
  try { url = new URL(scp ? 'https://github.com/' + scp[1] : value); }
  catch { throw new Error('Unsupported or unsafe Git repository remote'); }
  if (url.password || url.search || url.hash) throw new Error('Git repository identity must not contain credentials, query or fragment');
  const github = url.hostname === 'github.com';
  const ssh = url.protocol === 'ssh:' && github && url.username === 'git' && (!url.port || url.port === '22');
  const https = url.protocol === 'https:' && !url.username;
  if (!ssh && !https) throw new Error('Use HTTPS or the standard GitHub SSH remote for repository identity');
  if (github) {
    if (!ssh && url.port) throw new Error('Unsupported GitHub repository port');
    const path = url.pathname.replace(/\/$/, '').replace(/\.git$/, '');
    if (!/^\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(path)) {
      throw new Error('Expected an exact GitHub owner/repository identity');
    }
    return 'https://github.com' + path;
  }
  return url.href.replace(/\/$/, '');
}

export async function nativeGitIdentity(vscode, rootUri) {
  // The official Git command serializes its state across extension hosts; do not
  // assume a web-worker extension can call a Node extension's exported functions.
  const state = await vscode.commands.executeCommand('git.api.getRepositoryState', rootUri.toString());
  const commit = state?.HEAD?.commit;
  const remote = state?.remotes?.find(x => x.name === 'origin') ?? state?.remotes?.[0];
  const origin = remote?.fetchUrl;
  if (!origin || !/^[a-f0-9]{40}$/.test(commit ?? '')) throw new Error('The active Git repository lacks a pinned commit or origin');
  return { repository: repositoryIdentityFromGitRemote(origin), commit, revisionEvidence: 'vscode.git.api.getRepositoryState' };
}

// Uses the existing VS Code provider, including local files and remote virtual workspaces.
// The provider API has no cross-process compare-and-swap primitive. Write-back is serialized
// within this adapter, checks expected bytes and dirty documents, and verifies readback.
export function createVscodeWorkspaceAdapter(vscode, { rootUri, projectId, sourceRoots = [''], getIdentity }) {
  if (!vscode.workspace.getWorkspaceFolder(rootUri)) throw new Error('Repository root must be inside an open VS Code workspace');
  if (typeof projectId !== 'string' || !projectId) throw new Error('Project id is required');
  if (!Array.isArray(sourceRoots) || !sourceRoots.length) throw new Error('Source roots are required');
  sourceRoots = sourceRoots.map(root => root === '.' ? '' : root);
  for (const root of sourceRoots) if (root !== '') sourcePath(root);
  const identity = getIdentity ?? (() => nativeGitIdentity(vscode, rootUri));
  const uri = name => vscode.Uri.joinPath(rootUri, sourcePath(name));
  let generation = 0, lastTree, tail = Promise.resolve();
  const serial = work => { const result = tail.then(work); tail = result.catch(() => {}); return result; };
  function rejectDirty(name) {
    const target = uri(name);
    if (vscode.workspace.textDocuments.some(document => sameUri(document.uri, target) && document.isDirty)) {
      throw new WorkspaceConflict(`Save the open source document before projecting or writing it: ${name}`);
    }
  }
  async function entries() {
    const found = new Set();
    if ((await vscode.workspace.fs.stat(rootUri)).type & vscode.FileType.SymbolicLink) throw new Error('A symlink cannot be a repository source root');
    async function walk(relative) {
      const location = relative ? uri(relative) : rootUri;
      for (const [name, type] of await vscode.workspace.fs.readDirectory(location)) {
        if (name.toLowerCase() === '.git') continue;
        const file = sourcePath(relative ? `${relative}/${name}` : name);
        if (type & vscode.FileType.SymbolicLink) throw new Error('Symlinks are not projected as repository source');
        if (type & vscode.FileType.Directory) await walk(file);
        else if (type & vscode.FileType.File) found.add(file);
        else throw new Error('Unsupported source entry type');
        if (found.size > 4096) throw new Error('Repository file budget exceeded');
      }
    }
    for (const root of sourceRoots) {
      const type = root ? (await vscode.workspace.fs.stat(uri(root))).type : vscode.FileType.Directory;
      if (type & vscode.FileType.SymbolicLink) throw new Error('A symlink cannot be a source root');
      if (type & vscode.FileType.File) found.add(root); else await walk(root);
    }
    return [...found].sort();
  }
  async function snapshot() {
    const before = await identity(), names = await entries(), files = [];
    if (!/^[a-f0-9]{40}$/.test(before.commit ?? '')) throw new Error('Host did not supply an exact Git revision');
    const origin = new URL(before.repository);
    if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash) throw new Error('Host supplied an unsafe repository identity');
    let total = 0;
    for (const name of names) {
      rejectDirty(name);
      const bytes = await vscode.workspace.fs.readFile(uri(name)); total += bytes.byteLength;
      if (total > 128 * 1024 * 1024) throw new Error('Repository byte budget exceeded');
      files.push({ path: name, bytes: bytes.slice(), sha256: await sha256(bytes) });
    }
    // Detect ordinary source changes during collection; this is not an OS filesystem lock.
    if (JSON.stringify(await entries()) !== JSON.stringify(names)) throw new WorkspaceConflict('Source file list changed while taking a snapshot');
    for (const file of files) {
      rejectDirty(file.path);
      if (await sha256(await vscode.workspace.fs.readFile(uri(file.path))) !== file.sha256) throw new WorkspaceConflict('Source changed while taking a snapshot');
    }
    const after = await identity();
    if (before.repository !== after.repository || before.commit !== after.commit) throw new WorkspaceConflict('Git revision changed while taking a snapshot');
    const treeSha256 = await sha256(encoder.encode(JSON.stringify(files.map(file => [file.path, file.sha256]))));
    if (lastTree != null && lastTree !== treeSha256) generation++;
    lastTree = treeSha256;
    return { schema: 1, projectId, repository: before.repository, commit: before.commit, generation,
      generationScope: 'bridge-session', treeSha256, origin: 'vscode-workspace.fs',
      revisionEvidence: before.revisionEvidence ?? 'host-supplied', consistency: 'two-pass-readback', files };
  }
  return {
    snapshot: () => serial(snapshot),
    async listFiles() { return (await serial(snapshot)).files.map(({ path, sha256 }) => ({ path, sha256 })); },
    async readFile(name) { rejectDirty(name); return (await vscode.workspace.fs.readFile(uri(name))).slice(); },
    writeFile(name, bytes, { expectedSha256 } = {}) {
      return serial(async () => {
        rejectDirty(name);
        if (!(bytes instanceof Uint8Array) || bytes.byteLength > 128 * 1024 * 1024 || !/^[a-f0-9]{64}$/.test(expectedSha256 ?? '')) throw new Error('Write-back requires bytes and expected source SHA256');
        if (await sha256(await vscode.workspace.fs.readFile(uri(name))) !== expectedSha256) throw new WorkspaceConflict(`Source changed: ${name}`);
        await vscode.workspace.fs.writeFile(uri(name), bytes);
        const hash = await sha256(bytes);
        if (await sha256(await vscode.workspace.fs.readFile(uri(name))) !== hash) throw new WorkspaceConflict(`Source changed during write-back: ${name}`);
        const state = await snapshot();
        return { generation: state.generation, sha256: hash, atomicAcrossExternalWriters: false };
      });
    },
  };
}

export async function workingCopyFileSystem(vscode, workspace, { scheme = 'oxce-source', authority = workspace.projectId } = {}) {
  const emitter = new vscode.EventEmitter(), emptyDirectories = new Set(['']);
  let known = new Map((await workspace.listFiles()).map(file => [file.path, file])), refreshing = Promise.resolve();
  const uri = name => vscode.Uri.from({ scheme, authority, path: '/' + name });
  const name = value => {
    if (value.scheme !== scheme || value.authority !== authority) throw vscode.FileSystemError.NoPermissions('Different working copy');
    const relative = value.path.replace(/^\//, '').replace(/\/$/, '');
    return relative ? sourcePath(relative) : '';
  };
  async function refresh() {
    const next = new Map((await workspace.listFiles()).map(file => [file.path, file])), changes = [];
    for (const [path, file] of next) if (known.get(path)?.sha256 !== file.sha256) changes.push({
      type: known.has(path) ? vscode.FileChangeType.Changed : vscode.FileChangeType.Created, uri: uri(path) });
    for (const path of known.keys()) if (!next.has(path)) changes.push({ type: vscode.FileChangeType.Deleted, uri: uri(path) });
    known = next; if (changes.length) emitter.fire(changes);
  }
  const unsubscribe = workspace.store?.subscribe?.(event => {
    if (event.table === 'source' && event.key === workspace.projectId) refreshing = refreshing.then(refresh).catch(error => console.error(error));
  });
  const provider = {
    onDidChangeFile: emitter.event,
    watch() { return new vscode.Disposable(() => {}); },
    async stat(value) {
      const path = name(value), files = await workspace.listFiles(), file = files.find(file => file.path === path);
      if (file) return { type: vscode.FileType.File, ctime: 0, mtime: file.modifiedAt, size: file.size };
      if (emptyDirectories.has(path) || files.some(file => file.path.startsWith(path ? path + '/' : ''))) {
        return { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 };
      }
      throw vscode.FileSystemError.FileNotFound(value);
    },
    async readDirectory(value) {
      const path = name(value), prefix = path ? path + '/' : '', entries = new Map();
      if ((await provider.stat(value)).type !== vscode.FileType.Directory) throw vscode.FileSystemError.FileNotADirectory(value);
      for (const file of await workspace.listFiles()) if (file.path.startsWith(prefix)) {
        const rest = file.path.slice(prefix.length), parts = rest.split('/');
        entries.set(parts[0], parts.length > 1 ? vscode.FileType.Directory : vscode.FileType.File);
      }
      for (const directory of emptyDirectories) if (directory.startsWith(prefix) && directory !== path) {
        const part = directory.slice(prefix.length).split('/')[0]; if (part) entries.set(part, vscode.FileType.Directory);
      }
      return [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    },
    async createDirectory(value) {
      const path = name(value);
      if ((await workspace.listFiles()).some(file => file.path === path)) throw vscode.FileSystemError.FileExists(value);
      emptyDirectories.add(path); emitter.fire([{ type: vscode.FileChangeType.Created, uri: value }]);
    },
    async readFile(value) {
      const path = name(value);
      if (!path) throw vscode.FileSystemError.FileIsADirectory(value);
      try { return await workspace.readFile(path); } catch { throw vscode.FileSystemError.FileNotFound(value); }
    },
    async writeFile(value, bytes, options) {
      const path = name(value), file = (await workspace.listFiles()).find(file => file.path === path);
      if (!path) throw vscode.FileSystemError.FileIsADirectory(value);
      if (!file && !options.create) throw vscode.FileSystemError.FileNotFound(value);
      if (file && !options.overwrite) throw vscode.FileSystemError.FileExists(value);
      await workspace.writeFile(path, bytes, { expectedSha256: file?.sha256 ?? null }); await refresh();
    },
    async delete(value) {
      const path = name(value), file = (await workspace.listFiles()).find(file => file.path === path);
      if (!file) throw vscode.FileSystemError.NoPermissions('Delete source files individually; directory deletion is not provided by this working-copy adapter');
      await workspace.deleteFile(path, { expectedSha256: file.sha256 }); await refresh();
    },
    async rename(from, to, options) {
      const before = name(from), after = name(to), file = (await workspace.listFiles()).find(file => file.path === before);
      if (!file) throw vscode.FileSystemError.NoPermissions('Rename source files individually; directory renaming is not provided by this working-copy adapter');
      await workspace.renameFile(before, after, { expectedSha256: file.sha256, overwrite: options.overwrite }); await refresh();
    },
  };
  return { provider, rootUri: uri(''), dispose() { unsubscribe?.(); emitter.dispose(); } };
}
