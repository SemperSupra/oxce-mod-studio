import { openIndexedStore } from '../../repository-workspace/src/indexeddb.mjs';
import { openStoredRepository } from '../../repository-workspace/src/index.mjs';
import { workingCopyFileSystem } from './repository-provider.mjs';

// The web app and this extension use the same origin and default database.
// This mounts existing source bytes; it does not fetch Git or build game content.
export function storedProjectProvider(vscode) {
  const events = new vscode.EventEmitter(), mounted = new Map(), subscriptions = [];
  let storePromise, disposed = false;
  async function project(uri) {
    if (disposed || uri.scheme !== 'oxce-source' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(uri.authority)) {
      throw vscode.FileSystemError.NoPermissions('Invalid stored project');
    }
    if (!mounted.has(uri.authority)) {
      const task = (async () => {
        const store = await (storePromise ??= openIndexedStore());
        const workspace = await openStoredRepository({ store, projectId: uri.authority });
        const mount = await workingCopyFileSystem(vscode, workspace, { scheme: 'oxce-source', authority: uri.authority });
        subscriptions.push(mount.provider.onDidChangeFile(changes => events.fire(changes)));
        return mount;
      })();
      mounted.set(uri.authority, task);
      task.catch(() => { if (mounted.get(uri.authority) === task) mounted.delete(uri.authority); });
    }
    return mounted.get(uri.authority);
  }
  const provider = {
    onDidChangeFile: events.event,
    watch() { return new vscode.Disposable(() => {}); },
    ...Object.fromEntries(['stat', 'readDirectory', 'createDirectory', 'readFile', 'writeFile', 'delete'].map(method =>
      [method, async (uri, ...args) => (await project(uri)).provider[method](uri, ...args)])),
    async rename(from, to, options) {
      if (from.scheme !== to.scheme || from.authority !== to.authority) throw vscode.FileSystemError.NoPermissions('Move files within the same stored project');
      return (await project(from)).provider.rename(from, to, options);
    },
  };
  return {
    provider,
    async snapshot(projectId) {
      await project(vscode.Uri.from({scheme:'oxce-source',authority:projectId,path:'/'}));
      const workspace=await openStoredRepository({store:await storePromise,projectId});
      return workspace.snapshot();
    },
    async open(projectId) {
      const uri = vscode.Uri.from({ scheme: 'oxce-source', authority: projectId, path: '/' });
      await project(uri); return uri;
    },
    dispose() {
      disposed = true; events.dispose();
      for (const listener of subscriptions) listener.dispose();
      for (const task of mounted.values()) task.then(mount => mount.dispose()).catch(() => {});
      storePromise?.then(store => store.close()).catch(() => {});
    },
  };
}
