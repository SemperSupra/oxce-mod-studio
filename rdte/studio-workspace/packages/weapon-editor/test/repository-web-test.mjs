import * as vscode from 'vscode';
import { exerciseRepository } from '../../repository-workspace/test/browser-cases.mjs';
import { sha256 } from '../../repository-workspace/src/index.mjs';

const check = (condition, message) => { if (!condition) throw new Error(message); };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');

export async function run() {
  const extension = vscode.extensions.getExtension('sempersupra.oxce-mod-studio');
  check(extension, 'Packaged Studio extension not loaded');
  await extension.activate();
  const folder = vscode.workspace.workspaceFolders?.[0];
  const desktop = vscode.env.uiKind === vscode.UIKind.Desktop;
  check(desktop ? folder?.uri.scheme === 'file' : folder?.uri.scheme === 'vscode-test-web', 'Unexpected actual host workspace');
  const qa = desktop ? vscode.extensions.getExtension('sempersupra.studio-native-qa') : null;
  const hostRoot = desktop ? vscode.Uri.joinPath(qa.extensionUri,'../fixture') : folder.uri;
  const hostUri = vscode.Uri.joinPath(hostRoot, '10-core.rul');
  const signal = async marker => {
    console.log(marker);
    if(desktop) await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(hostRoot,marker+'.ready'),new TextEncoder().encode('ready\n'));
  };
  const hostBytes = await vscode.workspace.fs.readFile(hostUri);
  const api = extension.exports;
  check(api?.launchApiVersion === 1,'Studio game launch API not registered');
  const gameCommands=await vscode.commands.getCommands(true);
  for(const name of ['playEmbedded','debugEmbedded','validateEmbedded','openStandalone'])check(gameCommands.includes('oxceModStudio.'+name),'Missing game command: '+name);
  check(api?.repositoryApiVersion === 1, 'Packaged repository API is missing');
  let nativeIdentity;
  if(desktop) {
    for(let n=0;n<100;n++) {
      try { nativeIdentity=await api.nativeGitIdentity(hostRoot);break; } catch { await delay(100); }
    }
    check(nativeIdentity,'Native Git identity did not become available');
    check(nativeIdentity.repository==='https://github.com/SemperSupra/oxce-mod-studio','SSH checkout did not produce the canonical shared repository identity');
  }
  const host = api.createRepositoryHost({rootUri:hostRoot,projectId:'public-fixture',sourceRoots:['10-core.rul'],
    getIdentity:async()=>nativeIdentity ?? ({repository:'https://github.com/SemperSupra/oxce-mod-studio',
      commit:'1df4de768002db893b17845d65c8e0de5c08c9d8',revisionEvidence:'already-public-fixture-checkout'})});
  const hostBefore = await host.snapshot();
  check(/^[a-f0-9]{64}$/.test(await api.projectLaunchBinding(hostBefore)),'Actual project launch binding missing');
  check(hostBefore.files.length === 1 && hostBefore.files[0].sha256 === await sha256(hostBytes), 'Actual VS Code provider snapshot differs');
  const hostChanged = new TextEncoder().encode(new TextDecoder().decode(hostBytes)+'# provider write-back control\n');
  const writeBack = await host.writeFile('10-core.rul',hostChanged,{expectedSha256:hostBefore.files[0].sha256});
  let conflict=false;
  try { await host.writeFile('10-core.rul',hostBytes,{expectedSha256:hostBefore.files[0].sha256}); }
  catch(error) { conflict=error.code==='SOURCE_CONFLICT'; }
  check(conflict,'Actual provider accepted stale write-back');
  await host.writeFile('10-core.rul',hostBytes,{expectedSha256:writeBack.sha256});
  check(await sha256(await vscode.workspace.fs.readFile(hostUri))===await sha256(hostBytes),'Actual provider restoration differs');
  const repository = await exerciseRepository(hostBytes);
  const mount = await api.registerWorkingCopy(repository.workspace,{scheme:'oxce-qa',authority:'sf-browser-qa'});
  const uri = vscode.Uri.joinPath(mount,repository.path);
  const document = await vscode.languages.setTextDocumentLanguage(await vscode.workspace.openTextDocument(uri),'yaml');
  const yaml = vscode.extensions.getExtension('redhat.vscode-yaml');
  // Desktop runs YAML in its Node host and Studio in its web worker. The native
  // controller independently verifies the installed VSIX and version; live
  // diagnostics below must still cross the actual host boundary successfully.
  if (!desktop || yaml) check(yaml?.packageJSON.version === '2.0.0', 'Pinned real YAML provider was not loaded');
  await yaml?.activate();
  check(document.languageId === 'yaml', 'Workspace .rul association did not select YAML');
  await vscode.window.showTextDocument(document);
  const original = document.getText();
  check((original.match(/accuracySnap: 50/g) || []).length === 1, 'Expected one original Signal Frontier scalar');
  const opened = await vscode.commands.executeCommand('oxceModStudio.openWeaponEditor');
  check(opened.weaponId === 'STR_SF_SURVEY_TOOL', 'Wrong selected weapon');
  await signal('SF_BROWSER_READY');
  const expected = original.replace('accuracySnap: 50', 'accuracySnap: 55');
  for (let n = 0; n < 300 && document.getText() !== expected; n++) await delay(100);
  check(document.getText() === expected, 'Browser inspector failed exact 50 to 55 edit');
  check(await document.save(), 'Virtual source save failed');
  check(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)) === expected, 'Saved source differs');
  await signal('SF_APPLIED_READY');

  await delay(2000);
  // Simulate an ordinary raw-source edit after the inspector was opened.
  const change = new vscode.WorkspaceEdit();
  const offset = expected.indexOf('accuracySnap: 55') + 'accuracySnap: '.length;
  change.replace(uri, new vscode.Range(document.positionAt(offset), document.positionAt(offset + 2)), '56');
  check(await vscode.workspace.applyEdit(change), 'Raw-source control edit failed');
  await signal('SF_STALE_READY');
  await delay(5000);
  const concurrent = expected.replace('accuracySnap: 55', 'accuracySnap: 56');
  check(document.getText() === concurrent, 'Stale inspector overwrote authoritative source');

  const restore = new vscode.WorkspaceEdit();
  restore.replace(uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), original);
  check(await vscode.workspace.applyEdit(restore), 'Restore failed');
  check(await document.save(), 'Restore save failed');
  check(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)) === original, 'Restored bytes differ');

  // Ask the installed YAML language server to diagnose an actual source error.
  const invalid = original.replace('initialFunding: 2000', 'initialFunding: [2000, }');
  check(invalid !== original, 'Expected funding scalar for syntax-error control');
  const syntaxChange = new vscode.WorkspaceEdit();
  syntaxChange.replace(uri, new vscode.Range(document.positionAt(0), document.positionAt(original.length)), invalid);
  check(await vscode.workspace.applyEdit(syntaxChange), 'Syntax-error control edit failed');
  const syntaxErrors = () => vscode.languages.getDiagnostics(uri).filter(d =>
    d.severity === vscode.DiagnosticSeverity.Error && /yaml/i.test(String(d.source)));
  for (let n = 0; n < 300 && !syntaxErrors().length; n++) await delay(100);
  const reported = syntaxErrors();
  check(reported.length > 0, 'Real YAML provider did not report the deliberate source syntax error');
  const editor = await vscode.window.showTextDocument(document, vscode.ViewColumn.One);
  editor.selection = new vscode.Selection(reported[0].range.start, reported[0].range.end);
  editor.revealRange(reported[0].range, vscode.TextEditorRevealType.InCenter);
  await vscode.commands.executeCommand('workbench.actions.view.problems');
  await signal('SF_YAML_ERROR_READY');
  await delay(6000);
  const syntaxRestore = new vscode.WorkspaceEdit();
  syntaxRestore.replace(uri, new vscode.Range(document.positionAt(0), document.positionAt(invalid.length)), original);
  check(await vscode.workspace.applyEdit(syntaxRestore), 'Syntax-error restoration failed');
  check(await document.save(), 'Syntax-error restoration save failed');
  for (let n = 0; n < 300 && syntaxErrors().length; n++) await delay(100);
  check(syntaxErrors().length === 0, 'YAML diagnostics did not clear after restoring valid source');
  check(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)) === original, 'Final restored bytes differ');
  const receipt={kind:'studio-packaged-sf-browser-smoke',status:'pass',scope:desktop?'ACTUAL_VSCODE_DESKTOP_WEB_EXTENSION':'ACTUAL_VSCODE_WEB_VIRTUAL_WORKSPACE',
    packageId:extension.id,packageVersion:extension.packageJSON.version,weaponId:opened.weaponId,
    originalSha256:await hash(original),editedSha256:await hash(expected),restoredSha256:await hash(document.getText()),
    sourceSpanEdit:true,virtualSaveReadback:true,staleSourcePreserved:true,restoration:true,
    yamlProvider:{id:'redhat.vscode-yaml',version:yaml?.packageJSON.version ?? '2.0.0',
      versionEvidence:yaml?'same-host-extension-api':'verified-native-vsix-installation',
      active:yaml?.isActive ?? null,visibleToTestHost:Boolean(yaml),language:document.languageId},
    yamlSyntaxDiagnostics:reported.map(d=>({source:d.source,message:d.message,path:uri.path,
      line:d.range.start.line+1,column:d.range.start.character+1})),yamlDiagnosticsCleared:true,
    repositoryAdapter:repository.receipt,actualVscodeProviderWriteback:true,providerStaleWriteRefused:true,
    hostUiKind:desktop?'desktop':'web',hostGitIdentity:nativeIdentity??null,
    nativeSshRepositoryIdentity:desktop?'canonical-https-identity-verified':'NOT_APPLICABLE',
    providerScheme:uri.scheme,nativeGameplay:'NOT_RUN',humanAcceptance:'NOT_RUN'};
  console.log(JSON.stringify(receipt));
  if(desktop) await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(hostRoot,'native-worker-receipt.json'),new TextEncoder().encode(JSON.stringify(receipt,null,2)+'\n'));
}
