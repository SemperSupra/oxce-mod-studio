import * as vscode from 'vscode';
import {createProject,validate} from '../src/model.js';

const LIMIT=16*1024*1024;
const textOf=d=>d.getText();
export function activate(context){
  const media=vscode.Uri.joinPath(context.extensionUri,'dist','web');
  context.subscriptions.push(vscode.commands.registerCommand('visualEditors.new',async()=>{
    const uri=await vscode.window.showSaveDialog({defaultUri:vscode.Uri.joinPath(vscode.workspace.workspaceFolders?.[0]?.uri??context.extensionUri,'project.visual.json'),filters:{'Visual project':['json']}});
    if(!uri)return;
    try{
      const exists=await vscode.workspace.fs.stat(uri).then(()=>true,()=>false);
      if(exists){vscode.window.showWarningMessage('Choose a new file to avoid overwriting an existing project.');return;}
      await vscode.workspace.fs.writeFile(uri,new TextEncoder().encode(JSON.stringify(createProject(),null,2)+'\n'));
      await vscode.commands.executeCommand('vscode.openWith',uri,'visualEditors.project');
    }catch(e){vscode.window.showErrorMessage(String(e.message??e));}
  }));
  const provider={
    resolveCustomTextEditor(document,panel){
      panel.webview.options={enableScripts:true,localResourceRoots:[media]};
      const uri=name=>panel.webview.asWebviewUri(vscode.Uri.joinPath(media,name));
      panel.webview.html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src '+panel.webview.cspSource+' blob: data:; style-src '+panel.webview.cspSource+' \'unsafe-inline\'; script-src '+panel.webview.cspSource+'; connect-src '+panel.webview.cspSource+' blob:;"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="'+uri('style.css')+'"></head><body><main id="app"></main><script src="'+uri('app.js')+'"></script></body></html>';
      let applying=null,closed=false;
      const send=m=>{if(!closed)panel.webview.postMessage(m);};
      const current=type=>send({type,text:textOf(document),version:document.version});
      const changes=vscode.workspace.onDidChangeTextDocument(e=>{
        if(e.document.uri.toString()!==document.uri.toString())return;
        if(applying!==null&&textOf(document)===applying)return;
        current('external');
      });
      const messages=panel.webview.onDidReceiveMessage(async m=>{
        if(!m||typeof m.type!=='string')return;
        try{
          if(m.type==='ready'){current('init');return;}
          if(m.type==='edit'){
            if(applying!==null||m.version!==document.version){current('conflict');return;}
            if(typeof m.text!=='string'||m.text.length>LIMIT)throw Error('Project exceeds size limit');
            validate(JSON.parse(m.text));
            if(m.text===textOf(document)){send({type:'ack',version:document.version});return;}
            applying=m.text;
            const edit=new vscode.WorkspaceEdit();
            edit.replace(document.uri,new vscode.Range(document.positionAt(0),document.positionAt(textOf(document).length)),m.text);
            const ok=await vscode.workspace.applyEdit(edit);
            if(!ok||textOf(document)!==m.text){current('conflict');return;}
            send({type:'ack',version:document.version});
          }else if(m.type==='import'){
            const files=await vscode.window.showOpenDialog({canSelectMany:false,filters:m.project?{'Visual project':['json']}:{'Assets':['png','wav','yml','yaml','rul']}});
            if(!files?.length)return;
            const stat=await vscode.workspace.fs.stat(files[0]);if(stat.size>LIMIT)throw Error('File exceeds size limit');
            const bytes=await vscode.workspace.fs.readFile(files[0]);
            send({type:'imported',name:files[0].path.split('/').pop(),bytes:Array.from(bytes),project:!!m.project});
          }else if(m.type==='export'){
            if(!['project.visual.json','frame.png','sheet.png','audio.wav','interface.yml'].includes(m.name)||!Array.isArray(m.bytes)||m.bytes.length>LIMIT)throw Error('Invalid export');
            const dest=await vscode.window.showSaveDialog({defaultUri:vscode.Uri.joinPath(document.uri,'..',m.name)});
            if(dest)await vscode.workspace.fs.writeFile(dest,Uint8Array.from(m.bytes));
          }
        }catch(e){send({type:'error',message:String(e.message??e)});}
        finally{if(m.type==='edit')applying=null;}
      });
      panel.onDidDispose(()=>{closed=true;changes.dispose();messages.dispose();});
    }
  };
  context.subscriptions.push(vscode.window.registerCustomEditorProvider('visualEditors.project',provider,{supportsMultipleEditorsPerDocument:true}));
}
