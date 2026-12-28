import { LIMITS, prepareFiles, packProject, unpackProject, openLocalZip, planWorkspaceChanges } from './portable-project.mjs';
import { LIMITS as ZIP_LIMITS, packZip, readText } from './portable-files.mjs';
const $ = id => document.getElementById(id);
let files = [], dirty = false, busy = false;
let editing = null, initialText = '', pendingExport = false;
let workspaceBaseline = null;
function updateConfirmation() {
  $('confirm-save').hidden = $('verify-download').hidden = !pendingExport;
}
function invalidateConfirmation() { pendingExport = false; updateConfirmation(); }
function markDirty() { dirty = true; invalidateConfirmation(); }
function markClean() { dirty = false; invalidateConfirmation(); }
function requestConfirmation(name) {
  $('download-name').textContent = name;
  pendingExport = true;
  updateConfirmation();
}
const encoder = new TextEncoder();
const projectId = new URL(location.href).searchParams.get('project');
$('workspace-source').hidden = $('workspace-target').hidden = !projectId;
function message(s) { $('message').textContent = s; }
function render() {
  $('review').hidden = !files.length;
  const size = files.reduce((n, f) => n + f.bytes.length, 0);
  $('summary').textContent = files.length + (files.length === 1 ? ' file' : ' files') +
    ' · ' + size.toLocaleString() + (size === 1 ? ' byte' : ' bytes');
  $('save').disabled = $('clear').disabled = !files.length;
  $('save-zip').disabled = !files.length;
  $('apply-workspace').disabled = !projectId || !files.length;
  $('load-workspace').disabled = !projectId;
  const list = $('inventory'); list.replaceChildren();
  for (const f of files) {
    const row = document.createElement('li'), name = document.createElement('span');
    name.textContent = f.path + ' · ' + f.bytes.length.toLocaleString() + ' bytes ';
    row.append(name);
    for (const [label, action] of [
      ...(readText(f.bytes) === null ? [] : [['Edit text', () => openEditor(f.path)]]),
      ['Download', () => download(f.path.split('/').at(-1), f.bytes)],
      ['Replace', () => replaceFile(f.path)],
      ['Remove', () => {
        if (editing === f.path && !finishDraft()) return;
        files = files.filter(x => x.path !== f.path);
        markDirty(); render(); message('File removed.');
        $(files.length ? 'summary' : 'folder').focus();
      }]
    ]) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
      button.className = label === 'Remove' ? 'text-button' : 'secondary';
      button.setAttribute('aria-label', label + ' ' + f.path);
      button.addEventListener('click', action); row.append(button, ' ');
    }
    list.append(row);
  }
}
function closeEditor() {
  editing = null; $('editor').hidden = true; $('editing-text').value = '';
}
function finishDraft() {
  if (editing && $('editing-text').value !== initialText && !confirm('Discard the unapplied text edit?')) return false;
  closeEditor(); return true;
}
function openEditor(path) {
  if (editing && $('editing-text').value !== initialText && !confirm('Discard the unapplied text edit?')) return;
  const file = files.find(f => f.path === path), text = file && readText(file.bytes);
  if (text == null) return;
  editing = path; initialText = text.replace(/\r\n?/g, '\n');
  $('editing-path').textContent = path; $('editing-text').value = initialText;
  $('editor').hidden = false; $('editing-text').focus();
}
// A new draft is not represented by the previous download.
$('editing-text').addEventListener('input', () => {
  if (editing && $('editing-text').value !== initialText) invalidateConfirmation();
});
$('apply-edit').addEventListener('click', () => run(async () => {
  const file = files.find(f => f.path === editing);
  if (!file) throw new Error('File is no longer available.');
  const original = readText(file.bytes);
  if (original === null) throw new Error('File is not editable text.');
  let value = $('editing-text').value;
  if (/\r\n/.test(original) && !/(^|[^\r])\n/.test(original)) value = value.replace(/\n/g, '\r\n');
  const body = encoder.encode(value), bom = file.bytes[0] === 239 && file.bytes[1] === 187 && file.bytes[2] === 191;
  const bytes = bom ? new Uint8Array(body.length + 3) : body;
  if (bom) { bytes.set([239,187,191]); bytes.set(body,3); }
  if (bytes.length > ZIP_LIMITS.text) throw new Error('Text exceeds the 1 MiB editor limit.');
  files = await prepareFiles(files.map(f => f.path === editing ? { path:f.path, bytes } : f));
  markDirty(); closeEditor(); render(); message('Text edit applied locally.');
  return $('summary');
}));
$('cancel-edit').addEventListener('click', () => {
  if ($('editing-text').value !== initialText && !confirm('Discard the unapplied text edit?')) return;
  closeEditor(); $('summary').focus();
});
$('zip').addEventListener('change', event => {
  const input = event.target, selected = input.files[0]; input.value = '';
  if (!selected || (files.length && !confirm('Replace the current list with this ZIP?'))) return;
  run(async () => {
    if (selected.size > ZIP_LIMITS.bytes + 8 * 1024 * 1024) throw new Error('ZIP exceeds input limit.');
    const next = await openLocalZip(new Uint8Array(await selected.arrayBuffer()));
    files = await prepareFiles(next); workspaceBaseline = null; closeEditor(); markDirty(); render(); message('ZIP opened and verified.');
    return $('summary');
  });
});
$('save-zip').addEventListener('click', () => run(async () => {
  if (!finishDraft()) return;
  const blob = packZip(files), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = 'local-edited.zip'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  requestConfirmation(a.download); message('ZIP prepared for download. Confirm your browser saved it.');
  return $('confirm-save');
}));
function download(name, bytes, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type })), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
async function run(action) {
  if (busy) return;
  const previous = document.activeElement;
  busy = true; $('tools').disabled = true;
  let nextFocus;
  try { nextFocus = await action(); }
  catch (e) { message(e.message || 'Unable to process files.'); nextFocus = $('message'); }
  finally { busy = false; $('tools').disabled = false; }
  (nextFocus ?? previous)?.focus();
}
async function readFiles(selected) {
  if (selected.length > LIMITS.files || selected.reduce((n, f) => n + f.size, 0) > LIMITS.bytes)
    throw new Error('Selection exceeds package limits.');
  return Promise.all(selected.map(async f => ({ path: f.webkitRelativePath ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
}
for (const id of ['folder', 'files']) $(id).addEventListener('change', event => {
  const input = event.target, selected = Array.from(input.files); input.value = '';
  if (!selected.length) return;
  run(async () => {
    const incoming = await readFiles(selected);
    const next = await prepareFiles([...files, ...incoming]);
    files = next; markDirty(); render(); message('Files added.');
    return $('summary');
  });
});
$('bundle').addEventListener('change', event => {
  const input = event.target, selected = input.files[0]; input.value = '';
  if (!selected || (files.length && !confirm('Replace the current list with this package?'))) return;
  run(async () => {
    if (selected.size > LIMITS.bundle) throw new Error('Bundle exceeds size limit.');
    const next = await unpackProject(await selected.text());
    files = next; workspaceBaseline = null; closeEditor(); markClean(); render(); message('Package verified and opened.');
    return files.length ? $('summary') : $('message');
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
      if (editing === path && !finishDraft()) return;
      files = next; markDirty(); render(); message('File replaced at its original path.');
      return $('summary');
    });
  });
  input.click();
}
$('save').addEventListener('click', () => run(async () => {
  if (!finishDraft()) return;
  const json = await packProject(files);
  const name = 'local.oxce-project.json';
  download(name, json, 'application/json'); requestConfirmation(name);
  message('Package prepared for download. Confirm your browser saved it.');
  return $('confirm-save');
}));
$('clear').addEventListener('click', () => {
  if (!finishDraft()) return;
  if (!confirm('Clear this list?')) return;
  files = []; workspaceBaseline = null; markClean(); render(); message('List cleared.'); $('folder').focus();
});
$('confirm-save').addEventListener('click', () => {
  if (!pendingExport || busy) return;
  markClean();
  message('Save confirmed. Your local list remains available.');
  $('summary').focus();
});
window.addEventListener('beforeunload', event => {
  if (dirty || (editing && $('editing-text').value !== initialText)) { event.preventDefault(); event.returnValue = ''; }
});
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
  if (!finishDraft()) return;
  if (files.length && !confirm('Replace the current list with the working copy?')) return;
  const { store, workspace } = await workingCopy();
  try {
    const snapshot = await workspace.snapshot();
    files = await prepareFiles(snapshot.files);
    workspaceBaseline = new Map(snapshot.files.map(file => [file.path, file.sha256]));
    markClean(); render(); message('Working copy loaded locally.');
    return files.length ? $('summary') : $('message');
  } finally { store.close(); }
}));
$('apply-workspace').addEventListener('click', () => run(async () => {
  if (!finishDraft()) return;
  const { store, workspace } = await workingCopy();
  try {
    const snapshot = await workspace.snapshot();
    const { changes, nextBaseline } = planWorkspaceChanges(files, snapshot, workspaceBaseline);
    if (!changes.length) { workspaceBaseline = nextBaseline; message('No local changes to apply.'); return; }
    const replacements = changes.filter(f => f.expectedSha256 !== null).length;
    if (!confirm('Apply ' + changes.length + ' files to this working copy? ' + replacements +
      ' existing paths will be replaced. No files will be deleted.')) return;
    await workspace.writeFiles(changes);
    workspaceBaseline = nextBaseline;
    // Updating the working copy is not acknowledgment of a browser download.
    message('Files applied to the local working copy. Review and rebuild in Studio before playing.');
  } finally { store.close(); }
}));
