const vscode=require('vscode');
exports.run=async()=>{
  const uri=vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,'sample.visual.json');
  await vscode.commands.executeCommand('vscode.openWith',uri,'visualEditors.project');
  const doc=await vscode.workspace.openTextDocument(uri);
  let changed=false;
  for(let i=0;i<240;i++){
    changed=JSON.parse(doc.getText()).frames[0].layers[0].pixels.includes(1);
    if(changed)break;
    await new Promise(r=>setTimeout(r,250));
  }
  if(!changed)throw Error('Webview edit did not reach document');
  if(!await doc.save())throw Error('Save failed');
  const data=JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
  if(!data.frames[0].layers[0].pixels.includes(1))throw Error('Saved bytes did not contain edit');
  console.log('VISUAL_EDITORS_WEBVIEW_UI_PASS');
};
