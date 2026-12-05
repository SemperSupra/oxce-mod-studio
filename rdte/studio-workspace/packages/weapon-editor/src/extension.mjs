import * as vscode from 'vscode';
import { collectAuthoritativeRuleEvidence, parseCompileObserverJsonl } from './engine-evidence.mjs';
import { editWeaponScalar, readWeaponDocument } from './source-editor.mjs';
import { createVscodeWorkspaceAdapter, nativeGitIdentity, workingCopyFileSystem } from './repository-provider.mjs';
import { storedProjectProvider } from './stored-project.mjs';
import { registerGameLauncher } from './game-launcher.mjs';
import { projectBinding } from './studio-launch-contract.mjs';

let attachedEngineEvidenceText = null;
let attachedEngineEvidenceLabel = null;
// Shared by all inspector panels in this extension host; no cross-process claim.
const activeDocumentEdits = new Set();

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function minimalChange(before, after) {
  if (before === after) return null;
  let start = 0;
  const maxPrefix = Math.min(before.length, after.length);
  while (start < maxPrefix && before[start] === after[start]) start += 1;

  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }
  return { start, beforeEnd, replacement: after.slice(start, afterEnd) };
}

async function applyScalarEdit(document, weaponId, field, value, expectedVersion = document.version) {
  // All extension-host entry points share admission for this document URI.
  const documentKey = document.uri.toString();
  if (activeDocumentEdits.has(documentKey)) {
    throw new Error('Another source edit is still pending. Retry when it completes.');
  }
  activeDocumentEdits.add(documentKey);
  try {
    if (expectedVersion !== document.version) {
      throw new Error('Source changed since inspector opened. Reopen inspector before editing.');
    }
    const before = document.getText();
    const after = editWeaponScalar(before, { weaponId, field, value });
    const change = minimalChange(before, after);
    if (!change) return false;

    const edit = new vscode.WorkspaceEdit();
    edit.replace(
      document.uri,
      new vscode.Range(document.positionAt(change.start), document.positionAt(change.beforeEnd)),
      change.replacement
    );
    const applied = await vscode.workspace.applyEdit(edit);
    if (!applied) throw new Error('VS Code refused the structured weapon edit.');
    return true;
  } finally {
    activeDocumentEdits.delete(documentKey);
  }
}

function severityName(severity) {
  if (severity === vscode.DiagnosticSeverity.Error) return 'error';
  if (severity === vscode.DiagnosticSeverity.Warning) return 'warning';
  if (severity === vscode.DiagnosticSeverity.Information) return 'information';
  if (severity === vscode.DiagnosticSeverity.Hint) return 'hint';
  return 'unknown';
}

function diagnosticEvidenceOrigin(diagnostic) {
  const source = String(diagnostic.source ?? '').toLowerCase();
  if (source.includes('yaml')) return 'SCHEMA';
  if (source.includes('openxcom') || source.includes('ruleset') || source.includes('oxce')) return 'STATIC-SEMANTIC';
  return 'EDITOR-DIAGNOSTIC';
}

function notRunEngineEvidence() {
  return {
    evidenceOrigin: 'ENGINE-AUTHORITATIVE',
    state: 'not-run',
    message: 'No OXCE engine-authoritative evidence has been attached to this browser session yet.'
  };
}

function collectWeaponEngineEvidence(weapon) {
  if (!weapon || !attachedEngineEvidenceText) return notRunEngineEvidence();
  const evidence = collectAuthoritativeRuleEvidence(attachedEngineEvidenceText, {
    category: 'items',
    identity: weapon.id
  });
  return {
    ...evidence,
    attachedEvidence: attachedEngineEvidenceLabel
  };
}

function collectBrowserEvidence(document, weapon = null) {
  const rulesetTools = vscode.extensions.getExtension('openxcom.ruleset-tools');
  const yaml = vscode.extensions.getExtension('redhat.vscode-yaml');
  const diagnostics = vscode.languages.getDiagnostics(document.uri).map(diagnostic => ({
    evidenceOrigin: diagnosticEvidenceOrigin(diagnostic),
    severity: severityName(diagnostic.severity),
    source: diagnostic.source ?? 'unknown',
    code: typeof diagnostic.code === 'object' ? diagnostic.code?.value ?? null : diagnostic.code ?? null,
    message: diagnostic.message,
    range: {
      start: { line: diagnostic.range.start.line, character: diagnostic.range.start.character },
      end: { line: diagnostic.range.end.line, character: diagnostic.range.end.character }
    }
  }));

  return {
    source: {
      evidenceOrigin: 'SOURCE/TEXT',
      state: 'available'
    },
    providers: {
      rulesetTools: {
        id: 'openxcom.ruleset-tools',
        installed: rulesetTools ? true : null,
        active: rulesetTools ? Boolean(rulesetTools.isActive) : null,
        version: rulesetTools?.packageJSON?.version ?? null
      },
      yaml: {
        id: 'redhat.vscode-yaml',
        installed: yaml ? true : null,
        active: yaml ? Boolean(yaml.isActive) : null,
        version: yaml?.packageJSON?.version ?? null
      }
    },
    diagnostics,
    engine: collectWeaponEngineEvidence(weapon)
  };
}

function attachEngineEvidenceText(text, label = 'attached JSONL evidence') {
  const events = parseCompileObserverJsonl(text);
  const correlationIds = [...new Set(events.map(event => event.correlationId).filter(Boolean))];
  if (correlationIds.length > 1) {
    throw new Error(`OXCE observer evidence contains multiple correlation IDs: ${correlationIds.join(', ')}.`);
  }
  attachedEngineEvidenceText = text;
  attachedEngineEvidenceLabel = label;
  return {
    evidenceOrigin: 'ENGINE-AUTHORITATIVE',
    state: 'attached',
    label,
    eventCount: events.length,
    correlationId: correlationIds[0] ?? null
  };
}

async function attachEngineEvidenceFile() {
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    canSelectFiles: true,
    canSelectFolders: false,
    title: 'Attach OXCE compile observer evidence',
    filters: {
      'OXCE observer JSON Lines': ['jsonl', 'json']
    }
  });
  if (!picked?.length) return null;

  const uri = picked[0];
  const bytes = await vscode.workspace.fs.readFile(uri);
  const text = new TextDecoder('utf-8').decode(bytes);
  const result = attachEngineEvidenceText(text, uri.toString());
  const correlated = result.correlationId ? ` · correlation ${result.correlationId}` : '';
  void vscode.window.showInformationMessage(`Attached OXCE engine evidence (${result.eventCount} events${correlated}).`);
  return result;
}

function renderField(field, value) {
  const label = escapeHtml(field);
  if (typeof value === 'number') {
    return `<label class="row"><span>${label}</span><input data-field="${label}" data-kind="number" type="number" value="${escapeHtml(value)}" step="any" /></label>`;
  }
  if (typeof value === 'boolean') {
    return `<label class="row"><span>${label}</span><input data-field="${label}" data-kind="boolean" type="checkbox" ${value ? 'checked' : ''} /></label>`;
  }
  return `<label class="row"><span>${label}</span><input data-field="${label}" data-kind="string" type="text" value="${escapeHtml(value)}" /></label>`;
}

function renderEngineEvidence(engine) {
  if (engine.state === 'not-run') {
    return '<p><strong>ENGINE-AUTHORITATIVE:</strong> not run / no evidence attached.</p>';
  }

  const correlation = engine.correlationId
    ? `<p><strong>Correlation:</strong> <code>${escapeHtml(engine.correlationId)}</code></p>`
    : '<p><strong>Correlation:</strong> not present in this schema-1 trace.</p>';

  if (engine.state === 'not-found') {
    return `<p><strong>ENGINE-AUTHORITATIVE:</strong> attached evidence contains no bounded item snapshot for <code>${escapeHtml(engine.identity)}</code>.</p>${correlation}`;
  }

  const provenance = entry => {
    const source = entry?.source
      ? `<code>${escapeHtml(entry.source)}</code>`
      : escapeHtml(entry?.outcome ?? 'not reported');
    const details = [
      entry?.timestamp ? escapeHtml(entry.timestamp) : null,
      entry?.sequence != null ? `event #${escapeHtml(entry.sequence)}` : null
    ].filter(Boolean).join(' · ');
    return details ? `${source} <span class="note">(${details})</span>` : source;
  };

  return `
    <p><strong>ENGINE-AUTHORITATIVE:</strong> available · OXCE observer schema ${escapeHtml(engine.schema)}</p>
    ${correlation}
    <ul>
      <li>created by: ${provenance(engine.createdBy)}</li>
      <li>effective rule: ${provenance(engine.effectiveRule)}</li>
    </ul>`;
}

function renderDiagnostics(evidence) {
  const providerRows = [evidence.providers.rulesetTools, evidence.providers.yaml]
    .map(provider => `<li><code>${escapeHtml(provider.id)}</code>: ${provider.installed ? `installed${provider.version ? ` ${escapeHtml(provider.version)}` : ''}${provider.active ? ', active' : ', not active'}` : 'not visible in this extension host'}</li>`)
    .join('');

  const diagnosticRows = evidence.diagnostics.length === 0
    ? '<li>No diagnostics were reported when this inspector opened.</li>'
    : evidence.diagnostics.map(diagnostic => `
      <li>
        <strong>${escapeHtml(diagnostic.evidenceOrigin)}</strong>
        · ${escapeHtml(diagnostic.severity)}
        · ${escapeHtml(diagnostic.source)}
        — ${escapeHtml(diagnostic.message)}
      </li>`).join('');

  return `
    <section class="evidence-block">
      <h2>Evidence</h2>
      <p><strong>SOURCE/TEXT:</strong> authoritative source projection available.</p>
      <p><strong>Providers:</strong></p>
      <ul>${providerRows}</ul>
      <p><strong>Diagnostics captured when the inspector opened:</strong></p>
      <ul>${diagnosticRows}</ul>
      ${renderEngineEvidence(evidence.engine)}
    </section>`;
}

function renderWebview(webview, weapon, evidence, documentVersion) {
  const rows = Object.entries(weapon.fields).map(([field, value]) => renderField(field, value)).join('\n');
  const nonce = Math.random().toString(36).slice(2);
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>OXCE Weapon Inspector</title>
  <style>
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 16px; }
    h1 { font-size: 1.2rem; margin: 0 0 4px; }
    h2 { font-size: 1rem; margin: 0 0 8px; }
    code { font-family: var(--vscode-editor-font-family); }
    .identity, .note { color: var(--vscode-descriptionForeground); font-size: 0.9rem; }
    .identity { margin-bottom: 14px; }
    .evidence-block { margin: 10px 0 16px; padding: 10px; border-left: 2px solid var(--vscode-focusBorder); background: var(--vscode-editorWidget-background); }
    .evidence-block p { margin: 6px 0; }
    .evidence-block ul { margin: 4px 0 8px 20px; padding: 0; }
    .row { display: grid; grid-template-columns: minmax(130px, 1fr) minmax(100px, 1fr); gap: 12px; align-items: center; margin: 8px 0; }
    input { box-sizing: border-box; width: 100%; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); padding: 5px 7px; }
    input:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
    input[type=checkbox] { width: auto; justify-self: start; }
    #status { min-height: 1.2em; margin-top: 12px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(weapon.id)}</h1>
  <div class="identity"><code>${escapeHtml(weapon.id)}</code> · ${escapeHtml(weapon.kind)} · canonical engine identity</div>
  ${renderDiagnostics(evidence)}
  <p class="note">Edits only existing supported scalar fields in the open .rul file. Raw YAML remains authoritative; unknown fields and surrounding formatting are left untouched.</p>
  ${rows || '<p>No supported existing scalar fields are present.</p>'}
  <p class="note">Evidence is a snapshot from when the inspector opened. Reopen the inspector after external source changes to refresh it.</p>
  <div id="status" role="status" aria-live="polite" aria-atomic="true"></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const status = document.getElementById('status');
    const inputs = [...document.querySelectorAll('input[data-field]')];
    const fieldValue = input => input.type === 'checkbox' ? input.checked : input.value;
    const accepted = new Map(inputs.map(input => [input.dataset.field, fieldValue(input)]));
    let pendingRequest = null;
    let nextRequestId = 0;
    let expectedVersion = ${documentVersion};
    const restoreField = input => {
      const old = accepted.get(input.dataset.field);
      if (input.type === 'checkbox') input.checked = old;
      else input.value = old;
    };
    inputs.forEach(input => {
      input.addEventListener('change', () => {
        if (pendingRequest !== null) {
          // Blur/change can fire again for the very field currently awaiting an ACK.
          // Preserve its pending value; restore only unrelated edits.
          if (pendingRequest.field !== input.dataset.field) restoreField(input);
          status.textContent = 'Another edit is pending; try again after it finishes.';
          return;
        }
        let value;
        if (input.dataset.kind === 'number') {
          if (input.value.trim() === '') {
            restoreField(input);
            status.textContent = 'Enter a number; this field cannot be empty.';
            return;
          }
          value = Number(input.value);
          if (!Number.isFinite(value)) {
            restoreField(input);
            status.textContent = 'Enter a finite number.';
            return;
          }
        } else if (input.dataset.kind === 'boolean') {
          value = input.checked;
        } else {
          value = input.value;
        }
        status.textContent = 'Applying source-span edit…';
        pendingRequest = { field: input.dataset.field, requestId: ++nextRequestId };
        vscode.postMessage({ type: 'editScalar', field: input.dataset.field, value,
          requestId: pendingRequest.requestId, expectedVersion });
      });
    });
    window.addEventListener('message', event => {
      if (event.data?.type !== 'editResult' || !pendingRequest ||
        event.data.field !== pendingRequest.field || event.data.requestId !== pendingRequest.requestId) return;
      const input = inputs.find(candidate => candidate.dataset.field === pendingRequest.field);
      if (input) {
        if (event.data.ok) {
          if (input.type === 'checkbox') input.checked = event.data.value;
          else input.value = String(event.data.value);
          accepted.set(pendingRequest.field, fieldValue(input));
        } else {
          restoreField(input);
        }
      }
      if (event.data.ok && Number.isSafeInteger(event.data.documentVersion) && event.data.documentVersion > expectedVersion) {
        expectedVersion = event.data.documentVersion;
      }
      pendingRequest = null;
      status.textContent = event.data.message;
    });
  </script>
</body>
</html>`;
}

async function chooseWeapon(document) {
  const { weapons } = readWeaponDocument(document.getText());
  if (weapons.length === 0) throw new Error('No battleType 1 weapon exists in the active ruleset document.');
  if (weapons.length === 1) return weapons[0];
  const picked = await vscode.window.showQuickPick(
    weapons.map(weapon => ({ label: weapon.id, description: `${weapon.kind} · canonical ID`, weapon })),
    { title: 'Choose OXCE weapon' }
  );
  return picked?.weapon ?? null;
}

async function openWeaponEditor() {
  const editor = vscode.window.activeTextEditor;
  if (!editor || !editor.document.uri.path.toLowerCase().endsWith('.rul')) {
    throw new Error('Open an OXCE .rul document before opening the weapon inspector.');
  }

  const sourceVersion = editor.document.version;
  const weapon = await chooseWeapon(editor.document);
  if (!weapon) return null;
  if (editor.document.version !== sourceVersion) {
    throw new Error('Source changed while choosing a weapon. Reopen inspector before editing.');
  }
  const panel = vscode.window.createWebviewPanel(
    'oxceModStudio.weaponEditor',
    `OXCE Weapon: ${weapon.id}`,
    vscode.ViewColumn.Beside,
    { enableScripts: true, retainContextWhenHidden: false }
  );
  const evidence = collectBrowserEvidence(editor.document, weapon);
  panel.webview.html = renderWebview(panel.webview, weapon, evidence, editor.document.version);

  panel.webview.onDidReceiveMessage(async message => {
    if (message?.type !== 'editScalar') return;
    if (!Number.isSafeInteger(message.requestId) || message.requestId < 1 ||
      !Number.isSafeInteger(message.expectedVersion) || message.expectedVersion < 1) return;
    try {
      const modified = await applyScalarEdit(editor.document, weapon.id, message.field, message.value, message.expectedVersion);
      // An HTML reassignment destroys the focused input and its live status node.
      // The edited scalar already has its new value in this bounded webview.
      // Do not claim that this frozen view tracks external document changes.
      await panel.webview.postMessage({
        type: 'editResult', field: message.field, requestId: message.requestId, ok: true, value: message.value,
        documentVersion: editor.document.version,
        message: modified ? 'Applied to authoritative YAML source.' : 'Source already has that value.'
      });
    } catch (error) {
      await panel.webview.postMessage({
        type: 'editResult', field: message.field, requestId: message.requestId, ok: false,
        message: String(error.message ?? error)
      });
    }
  });

  return {
    weaponId: weapon.id,
    kind: weapon.kind,
    evidenceOrigin: weapon.evidenceOrigin,
    fields: weapon.fields,
    browserEvidence: evidence
  };
}

export function activate(context) {
  let storedProjects;
  const persistentProjects = () => {
    if (!storedProjects) {
      storedProjects = storedProjectProvider(vscode);
      context.subscriptions.push(storedProjects, vscode.workspace.registerFileSystemProvider('oxce-source', storedProjects.provider, { isCaseSensitive: true }));
    }
    return storedProjects;
  };
  if (vscode.workspace.workspaceFolders?.some(folder => folder.uri.scheme === 'oxce-source')) persistentProjects();
  registerGameLauncher(vscode, context, persistentProjects);
  context.subscriptions.push(
    vscode.commands.registerCommand('oxceModStudio.openStoredProject', async projectId => {
      projectId ??= await vscode.window.showInputBox({ title: 'Open stored Mod Studio project', prompt: 'Project id already imported by the Mod Studio web app' });
      if (!projectId) return;
      const uri = await persistentProjects().open(projectId);
      await vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: false });
      return uri;
    }),
    vscode.commands.registerCommand('oxceModStudio.openWeaponEditor', openWeaponEditor),
    vscode.commands.registerCommand('oxceModStudio.attachEngineEvidence', attachEngineEvidenceFile),
    vscode.commands.registerCommand('oxceModStudio._applyWeaponScalar', async (uri, weaponId, field, value) => {
      const document = await vscode.workspace.openTextDocument(uri);
      return applyScalarEdit(document, weaponId, field, value);
    }),
    vscode.commands.registerCommand('oxceModStudio._inspectBrowserEvidence', async uri => {
      const document = await vscode.workspace.openTextDocument(uri);
      return collectBrowserEvidence(document);
    }),
    vscode.commands.registerCommand('oxceModStudio._inspectEngineEvidence', (jsonl, category, identity) =>
      collectAuthoritativeRuleEvidence(jsonl, { category, identity })
    ),
    vscode.commands.registerCommand('oxceModStudio._attachEngineEvidenceText', (jsonl, label) =>
      attachEngineEvidenceText(jsonl, label)
    )
  );
  return Object.freeze({
    repositoryApiVersion: 1,
    launchApiVersion: 1,
    projectLaunchBinding: projectBinding,
    createRepositoryHost: options => createVscodeWorkspaceAdapter(vscode, options),
    nativeGitIdentity: rootUri => nativeGitIdentity(vscode, rootUri),
    registerWorkingCopy: async (workspace, options) => {
      const mounted = await workingCopyFileSystem(vscode, workspace, options);
      const registration = vscode.workspace.registerFileSystemProvider(mounted.rootUri.scheme, mounted.provider, { isCaseSensitive: true });
      context.subscriptions.push(registration, mounted);
      return mounted.rootUri;
    },
  });
}

export function deactivate() {}
