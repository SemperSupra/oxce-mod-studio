import * as vscode from 'vscode';
const sleep = ms => new Promise(r=>setTimeout(r,ms));
function check(ok,msg) { if(!ok) throw Error(msg); }
export async function run() {
 const root=vscode.workspace.workspaceFolders[0].uri;
 const uri=n=>vscode.Uri.joinPath(root,n);
 const invalid=await vscode.workspace.openTextDocument(uri('invalid.rul'));
 await vscode.window.showTextDocument(invalid);
 check(invalid.languageId==='yaml','wrong language '+invalid.languageId);
 const yaml=vscode.extensions.getExtension('redhat.vscode-yaml');
 check(yaml,'YAML extension unavailable');await yaml.activate();
 let ds=[];
 for(let i=0;i<120;i++){ds=vscode.languages.getDiagnostics(invalid.uri);if(ds.some(d=>d.message.includes('definitelyNotARealRule')))break;await sleep(250)}
 console.log('INVALID_DIAGNOSTICS',JSON.stringify(ds.map(d=>[d.source,d.message])));
 check(ds.some(d=>d.message.includes('definitelyNotARealRule')),'missing OXCE diagnostic');
 const valid=await vscode.workspace.openTextDocument(uri('valid.rul'));await vscode.window.showTextDocument(valid);
 await sleep(2500);const vd=vscode.languages.getDiagnostics(valid.uri);console.log('VALID_DIAGNOSTICS',JSON.stringify(vd.map(d=>d.message)));
 check(!vd.some(d=>d.severity===vscode.DiagnosticSeverity.Error),'valid file has errors');
 const comp=await vscode.workspace.openTextDocument(uri('completion.rul'));await vscode.window.showTextDocument(comp);
 await sleep(1000);
 const result=await vscode.commands.executeCommand('vscode.executeCompletionItemProvider',comp.uri,new vscode.Position(2,4));
 const labels=result.items.map(i=>typeof i.label==='string'?i.label:i.label.label);
 console.log('COMPLETION_LABELS',JSON.stringify(labels.slice(0,40)));
 check(labels.some(x=>x==='accuracySnap'||x==='weight'),'missing OXCE property completion');
 console.log('OXCE_BROWSER_LANGUAGE_PASS');
}
