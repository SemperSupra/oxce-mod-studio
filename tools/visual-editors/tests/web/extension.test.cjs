const vscode=require('vscode');
exports.run=async()=>{
  const assert=(v,m)=>{if(!v)throw Error(m);};
  const uri=vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,'sample.visual.json');
  const ext=vscode.extensions.getExtension('sempersupra.visual-editors-web');
  assert(ext,'Extension missing');await ext.activate();
  await vscode.commands.executeCommand('vscode.openWith',uri,'visualEditors.project');
  let found=false;
  for(let i=0;i<80;i++){
    found=vscode.window.tabGroups.all.some(g=>g.tabs.some(t=>t.input?.viewType==='visualEditors.project'));
    if(found)break;await new Promise(r=>setTimeout(r,250));
  }
  assert(found,'Custom editor did not open');
  const doc=await vscode.workspace.openTextDocument(uri);
  assert(JSON.parse(doc.getText()).schema==='visual-editors/v1','Invalid fixture');
  const edit=new vscode.WorkspaceEdit(),data=JSON.parse(doc.getText());data.frames[0].duration=250;
  edit.replace(uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),JSON.stringify(data,null,2)+'\n');
  assert(await vscode.workspace.applyEdit(edit),'Workspace edit failed');
  assert(await doc.save(),'Save failed');
  const bytes=await vscode.workspace.fs.readFile(uri);
  assert(JSON.parse(new TextDecoder().decode(bytes)).frames[0].duration===250,'Saved content mismatch');
  console.log('VISUAL_EDITORS_WEB_HOST_PASS');
};
