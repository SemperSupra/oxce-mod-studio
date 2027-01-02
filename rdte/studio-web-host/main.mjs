import { create, commands, env, URI } from './code/out/vs/workbench/workbench.web.main.internal.js';
import { openIndexedStore } from './repository/indexeddb.mjs';
import { openStoredRepository, sourcePath } from './repository/index.mjs';

export const workbenchCommands = commands;
export const ready = start().catch(error => {
  const status = document.getElementById('status');
  if (status) status.textContent = String(error.message ?? error);
  console.error('Studio startup failed', error);
  throw error;
});

async function start() {
  const query = new URL(location.href).searchParams;
  const projectId = query.get('project');
  if (!projectId || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(projectId)) throw new Error('Open a stored project from the project launcher.');
  const store = await openIndexedStore();
  try { await openStoredRepository({ store, projectId }); } finally { store.close(); }
  const response = await fetch(new URL('./host-config.json', import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error('Studio host configuration is unavailable.');
  const config = await response.json();
  if (typeof config.webviewEndpoint !== 'string' || !config.webviewEndpoint.includes('{{uuid}}')) {
    throw new Error('The Studio host needs its isolated webview endpoint configured.');
  }
  const isolated = new URL(config.webviewEndpoint.replace('{{uuid}}', 'studio-origin-check'));
  if (isolated.origin === location.origin || isolated.username || isolated.password ||
      (isolated.protocol !== 'https:' && !(isolated.protocol === 'http:' && isolated.hostname.endsWith('.localhost')))) {
    throw new Error('Studio webviews need a separate HTTPS origin.');
  }
  const folderUri = URI.from({ scheme: 'oxce-source', authority: projectId, path: '/' });
  const file = query.get('file') ?? 'modstudio.project.json';
  sourcePath(file);
  const resource = URI.from({ scheme: 'oxce-source', authority: projectId, path: '/' + file });
  const extensionUri = name => URI.parse(new URL('./extensions/' + name + '/', import.meta.url).href);
  document.getElementById('startup').remove();
  create(document.body, {
    webviewEndpoint: config.webviewEndpoint,
    additionalBuiltinExtensions: [extensionUri('studio'), extensionUri('yaml')],
    // Code OSS initializes this template only when creating the named profile.
    // Explicit stored opt-out settings also suppress Red Hat's first-use prompt;
    // configuration defaults alone are not treated as an explicit preference.
    profile: {
      name: 'OXCE Mod Studio',
      contents: JSON.stringify({
        name: 'OXCE Mod Studio',
        settings: JSON.stringify({ settings: JSON.stringify({
          'redhat.telemetry.enabled': false, 'telemetry.telemetryLevel': 'off',
        }, null, 2) }),
      }),
    },
    workspaceProvider: {
      workspace: { folderUri }, trusted: true,
      async open(workspace, options) {
        if (!workspace?.folderUri || workspace.folderUri.scheme !== 'oxce-source') return false;
        const url = new URL(location.href); url.search = ''; url.searchParams.set('project', workspace.folderUri.authority);
        if (options?.reuse) location.href = url.href; else window.open(url.href, '_blank', 'noopener');
        return true;
      },
    },
    productConfiguration: { enableTelemetry: false },
    configurationDefaults: {
      'files.associations': { '*.rul': 'yaml' }, 'yaml.validate': true, 'yaml.schemaStore.enable': false,
      'redhat.telemetry.enabled': false, 'telemetry.telemetryLevel': 'off', 'workbench.enableExperiments': false,
      'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false, 'chat.disableAIFeatures': true,
      'workbench.secondarySideBar.defaultVisibility': 'hidden', 'workbench.startupEditor': 'none',
      'window.title': '${rootName} — OXCE Mod Studio',
    },
    defaultLayout: { editors: [{ uri: resource, openOnlyIfExists: true }], force: true },
    windowIndicator: { label: '$(edit) Mod Studio', tooltip: 'Browser working copy. Git synchronization is not provided by this host.' },
  });
  // The default layout waits for fileService.canHandleResource() before choosing
  // the editor input. Opening the URI directly here races extension activation
  // and can cache a TextResourceEditorInput for this writable filesystem.
  await env.getUriScheme();
  return { projectId, sourceScheme: 'oxce-source', gitOperations: 'NOT_PROVIDED' };
}
