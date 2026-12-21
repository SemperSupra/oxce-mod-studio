import { LIMITS, prepareFiles, packProject, unpackProject } from './portable-project.mjs';
const $ = id => document.getElementById(id);
let files = [], dirty = false, busy = false;
const projectId = new URL(location.href).searchParams.get('project');
function message(s) { $('message').textContent = s; }
function render() {
  $('summary').textContent = files.length + ' files · ' + files.reduce((n, f) => n + f.bytes.length, 0).toLocaleString() + ' bytes';
  $('save').disabled = $('clear').disabled = !files.length;
  $('apply-workspace').disabled = !projectId || !files.length;
  $('load-workspace').disabled = !projectId;
  const list = $('inventory'); list.replaceChildren();
  for (const f of files) {
    const row = document.createElement('li'), name = document.createElement('span');
    name.textContent = f.path + ' · ' + f.bytes.length.toLocaleString() + ' bytes ';
    row.append(name);
    for (const [label, action] of [
      ['Download', () => download(f.path.split('/').at(-1), f.bytes)],
      ['Replace', () => replaceFile(f.path)],
      ['Remove', () => { files = files.filter(x => x.path !== f.path); dirty = true; render(); message('File removed.'); }]
    ]) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
      button.setAttribute('aria-label', label + ' ' + f.path);
      button.addEventListener('click', action); row.append(button, ' ');
    }
    list.append(row);
  }
}
function download(name, bytes, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type })), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
async function run(action) {
  if (busy) return;
  busy = true; $('tools').disabled = true;
  try { await action(); } catch (e) { message(e.message || 'Unable to process files.'); }
  finally { busy = false; $('tools').disabled = false; }
}
async function readFiles(selected) {
  if (selected.length > LIMITS.files || selected.reduce((n, f) => n + f.size, 0) > LIMITS.bytes)
    throw new Error('Selection exceeds package limits.');
  return Promise.all(selected.map(async f => ({ path: f.webkitRelativePath || f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
}
for (const id of ['folder', 'files']) $(id).addEventListener('change', event => {
  const input = event.target, selected = Array.from(input.files); input.value = '';
  if (!selected.length) return;
  run(async () => {
    const incoming = await readFiles(selected);
    const next = await prepareFiles([...files, ...incoming]);
    files = next; dirty = true; render(); message('Files added.');
  });
});
$('bundle').addEventListener('change', event => {
  const input = event.target, selected = input.files[0]; input.value = '';
  if (!selected || (files.length && !confirm('Replace the current list with this package?'))) return;
  run(async () => {
    if (selected.size > LIMITS.bundle) throw new Error('Bundle exceeds size limit.');
    const next = await unpackProject(await selected.text());
    files = next; dirty = false; render(); message('Package verified and opened.');
  });
});
function replaceFile(path) {
  const input = document.createElement('input'); input.type = 'file';
  input.addEventListener('change', () => {
    const selected = input.files[0]; if (!selected) return;
    run(async () => {
      const priorSize = files.filter(f => f.path !== path).reduce((n, f) => n + f.bytes.length, 0);
      if (priorSize + selected.size > LIMITS.bytes) throw new Error('Replacement exceeds package limits.');
      const bytes = new Uint8Array(await selected.arrayBuffer());
      const next = await prepareFiles(files.map(f => f.path === path ? { path, bytes } : f));
      files = next; dirty = true; render(); message('File replaced at its original path.');
    });
  });
  input.click();
}
$('save').addEventListener('click', () => run(async () => {
  const json = await packProject(files);
  download('local.oxce-project.json', json, 'application/json'); dirty = false;
  message('Package prepared for download. Confirm your browser saved it.');
}));
$('clear').addEventListener('click', () => {
  if (!confirm('Clear this list?')) return;
  files = []; dirty = false; render(); message('List cleared.');
});
window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
render();

async function workingCopy() {
  if (!projectId) throw new Error('Open this utility from a project to use its working copy.');
  const [{ openIndexedStore }, { openStoredRepository }] = await Promise.all([
    import('./workspace/indexeddb.mjs'), import('./workspace/index.mjs')]);
  const store = await openIndexedStore();
  try { return { store, workspace: await openStoredRepository({ store, projectId }) }; }
  catch (error) { store.close(); throw error; }
}
$('load-workspace').addEventListener('click', () => run(async () => {
  if (files.length && !confirm('Replace the current list with the working copy?')) return;
  const { store, workspace } = await workingCopy();
  try {
    const snapshot = await workspace.snapshot();
    files = await prepareFiles(snapshot.files); dirty = false; render(); message('Working copy loaded locally.');
  } finally { store.close(); }
}));
$('apply-workspace').addEventListener('click', () => run(async () => {
  const { store, workspace } = await workingCopy();
  try {
    const snapshot = await workspace.snapshot(), prior = new Map(snapshot.files.map(f => [f.path, f.sha256]));
    const changes = files.map(f => ({ path: f.path, bytes: f.bytes, expectedSha256: prior.get(f.path) ?? null }));
    const replacements = changes.filter(f => f.expectedSha256 !== null).length;
    if (!confirm('Apply ' + changes.length + ' files to this working copy? ' + replacements +
      ' existing paths will be replaced. No files will be deleted.')) return;
    await workspace.writeFiles(changes);
    message('Files applied to the local working copy. Review and rebuild in Studio before playing.');
  } finally { store.close(); }
}));
