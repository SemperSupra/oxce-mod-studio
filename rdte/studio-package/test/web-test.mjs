import * as vscode from 'vscode';

const check = (condition, message) => { if (!condition) throw new Error(message); };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');

export async function run() {
  const extension = vscode.extensions.getExtension('sempersupra.oxce-mod-studio');
  check(extension, 'Packaged Studio extension not loaded');
  await extension.activate();
  const folder = vscode.workspace.workspaceFolders?.[0];
  check(folder?.uri.scheme === 'vscode-test-web', 'Expected actual virtual browser workspace');
  const uri = vscode.Uri.joinPath(folder.uri, '10-core.rul');
  const document = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(document);
  const original = document.getText();
  check((original.match(/accuracySnap: 50/g) || []).length === 1, 'Expected one original Signal Frontier scalar');
  const opened = await vscode.commands.executeCommand('oxceModStudio.openWeaponEditor');
  check(opened.weaponId === 'STR_SF_SURVEY_TOOL', 'Wrong selected weapon');
  console.log('SF_BROWSER_READY');
  const expected = original.replace('accuracySnap: 50', 'accuracySnap: 55');
  for (let n = 0; n < 300 && document.getText() !== expected; n++) await delay(100);
  check(document.getText() === expected, 'Browser inspector failed exact 50 to 55 edit');
  check(await document.save(), 'Virtual source save failed');
  check(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)) === expected, 'Saved source differs');

  await delay(2000);
  // Simulate an ordinary raw-source edit after the inspector was opened.
  const change = new vscode.WorkspaceEdit();
  const offset = expected.indexOf('accuracySnap: 55') + 'accuracySnap: '.length;
  change.replace(uri, new vscode.Range(document.positionAt(offset), document.positionAt(offset + 2)), '56');
  check(await vscode.workspace.applyEdit(change), 'Raw-source control edit failed');
  console.log('SF_STALE_READY');
  await delay(5000);
  const concurrent = expected.replace('accuracySnap: 55', 'accuracySnap: 56');
  check(document.getText() === concurrent, 'Stale inspector overwrote authoritative source');

  const restore = new vscode.WorkspaceEdit();
  restore.replace(uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), original);
  check(await vscode.workspace.applyEdit(restore), 'Restore failed');
  check(await document.save(), 'Restore save failed');
  check(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)) === original, 'Restored bytes differ');
  console.log(JSON.stringify({kind:'studio-packaged-sf-browser-smoke',status:'pass',scope:'ACTUAL_VSCODE_WEB_VIRTUAL_WORKSPACE',
    packageId:extension.id,packageVersion:extension.packageJSON.version,weaponId:opened.weaponId,
    originalSha256:await hash(original),editedSha256:await hash(expected),restoredSha256:await hash(document.getText()),
    sourceSpanEdit:true,virtualSaveReadback:true,staleSourcePreserved:true,restoration:true,
    nativeGameplay:'NOT_RUN',humanAcceptance:'NOT_RUN'}));
}
