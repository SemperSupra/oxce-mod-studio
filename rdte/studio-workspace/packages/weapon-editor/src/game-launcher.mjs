import {projectBinding,launchUrl,workshopBase,readLaunchIntent} from './studio-launch-contract.mjs';
import {createVscodeWorkspaceAdapter} from './repository-provider.mjs';
const commands=[['playEmbedded','play','OXCE · Play'],['debugEmbedded','debug','ModLab · Debug'],['validateEmbedded','validate','ModLab · Validate']];
const decode=new TextDecoder('utf-8',{fatal:true});
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function inside(root,uri){return root.scheme===uri.scheme&&root.authority===uri.authority&&(uri.path===root.path||uri.path.startsWith(root.path.replace(/\/$/,'')+'/'));}
async function chooseProject(vscode){
  const candidates=[];
  for(const folder of vscode.workspace.workspaceFolders??[]){
    let bytes;
    try{bytes=await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri,'modstudio.project.json'));}
    catch(e){if(e?.code==='FileNotFound')continue;throw e;}
    const d=JSON.parse(decode.decode(bytes));
    if(d.format!=='oxce-mod-studio/project/v0.1'||d.runtime?.engineFamily!=='oxce'||d.repository?.projectRoot!=='.')throw new Error('Unsupported Mod Studio project descriptor');
    candidates.push({label:d.name??d.id,description:folder.name,root:folder.uri,descriptor:d});
  }
  if(!candidates.length)throw new Error('Open the folder containing modstudio.project.json first');
  return candidates.length===1?candidates[0]:vscode.window.showQuickPick(candidates,{title:'Choose the OXCE project to run'});
}
export function renderGamePanel(url,mode,project){
  const u=new URL(url),origin=workshopBase(u.origin+'/').origin,intent=readLaunchIntent(u.hash);
  if(!intent||intent.mode!==mode)throw new Error('Missing matching launch intent');
  const nonce=crypto.randomUUID(),cfg=JSON.stringify({url:u.href,origin,mode,binding:intent.binding}).replaceAll('<','\\u003c');
  const title=commands.find(c=>c[1]===mode)[2];
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; frame-src '+esc(origin)+'; style-src \'nonce-'+nonce+'\'; script-src \'nonce-'+nonce+'\'; base-uri \'none\'; form-action \'none\'">'+
    '<style nonce="'+nonce+'">html,body{height:100%;margin:0}body{display:flex;flex-direction:column;background:var(--vscode-editor-background);color:var(--vscode-editor-foreground);font:var(--vscode-font-size) var(--vscode-font-family)}header{padding:10px 12px;border-bottom:1px solid var(--vscode-panel-border);line-height:1.45}p{margin:4px 0 0;color:var(--vscode-descriptionForeground)}iframe{width:100%;flex:1;min-height:0;border:0}iframe[hidden]{display:none}</style><title>'+esc(title)+'</title></head><body>'+
    '<header><strong>'+esc(title+' — '+project)+'</strong><p id="launch-status" role="status" aria-live="polite">Checking the exact saved project and workshop…</p><p>Save before closing. Embedded storage may be isolated; export important saves.</p></header>'+
    '<iframe id="game-workshop" hidden title="'+esc(title+' game surface')+'" sandbox="allow-scripts allow-same-origin allow-downloads" allow="autoplay; fullscreen" referrerpolicy="no-referrer" allowfullscreen></iframe>'+
    '<script nonce="'+nonce+'">const cfg='+cfg+';const frame=document.getElementById("game-workshop"),status=document.getElementById("launch-status");let epoch=0,port,timer;'+
    'frame.addEventListener("load",()=>{const current=++epoch;frame.hidden=true;clearTimeout(timer);port?.close();status.textContent="Checking the exact saved project and workshop…";const channel=new MessageChannel(),challenge=crypto.randomUUID();port=channel.port1;'+
    'port.onmessage=event=>{if(current!==epoch)return;const ack=event.data;clearTimeout(timer);port.close();if(ack?.type==="oxce.studio.result/v1"&&ack.accepted===true&&ack.binding===cfg.binding&&ack.mode===cfg.mode&&ack.challenge===challenge){frame.hidden=false;status.textContent="Project identity verified. Start the engine below.";}else status.textContent="Workshop refused this project or mode. Rebuild or select the matching release and relaunch.";};'+
    'timer=setTimeout(()=>{if(current===epoch){port.close();status.textContent="No compatible workshop acknowledgement. Check the trusted URL and frame policy, or open the standalone workshop."}},180000);frame.contentWindow.postMessage({type:"oxce.studio.probe/v1",mode:cfg.mode,binding:cfg.binding,challenge},cfg.origin,[channel.port2]);});frame.src=cfg.url;</script></body></html>';
}
export function registerGameLauncher(vscode,context,persistentProjects){
  let active,pending=false;
  async function launch(mode,external=false){
    if(pending)throw new Error('A game launch is already being prepared');
    pending=true;
    try{
      if(!vscode.workspace.isTrusted)throw new Error('Trust this project before launching a game workshop');
      const configured=vscode.workspace.getConfiguration('oxceModStudio').inspect('workshopUrl')?.globalValue;
      if(typeof configured!=='string'||!configured)throw new Error('Set the user-level OXCE Mod Studio: Workshop URL to a trusted published HTTPS workshop first');
      const base=workshopBase(configured).href,p=await chooseProject(vscode);if(!p)return null;
      const {root,descriptor}=p;
      const rejectDirty=()=>{if(vscode.workspace.textDocuments.some(doc=>doc.isDirty&&inside(root,doc.uri)))throw new Error('Save all modified project files before launching');};
      rejectDirty();
      let snapshot;
      if(root.scheme==='oxce-source'&&root.path==='/')snapshot=await persistentProjects().snapshot(root.authority);
      else if(root.scheme==='file')snapshot=await createVscodeWorkspaceAdapter(vscode,{rootUri:root,projectId:descriptor.id}).snapshot();
      else throw new Error('Open a stored Mod Studio project or native Git project root to verify the launch identity');
      rejectDirty();
      if(snapshot.projectId!==descriptor.id)throw new Error('Project descriptor and repository identity differ');
      const binding=await projectBinding(snapshot),url=launchUrl(base,{mode,binding});
      if(external){
        if(active)throw new Error('Save and close the embedded game before launching a standalone session');
        if(!await vscode.env.openExternal(vscode.Uri.parse(url)))throw new Error('The host refused to open the workshop');
        return {status:'external-opened',mode,binding,runtimeAcceptance:'NOT_RUN'};
      }
      if(active){
        if(active.mode!==mode||active.binding!==binding||active.url!==url)throw new Error('Save and close the current game tab before launching a different session');
        active.panel.reveal(vscode.ViewColumn.Beside);return {status:'panel-revealed',mode,binding,runtimeAcceptance:'NOT_RUN'};
      }
      const panel=vscode.window.createWebviewPanel('oxceModStudio.game',commands.find(c=>c[1]===mode)[2]+' — '+p.label,vscode.ViewColumn.Beside,{enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[]});
      active={panel,mode,binding,url};
      context.subscriptions.push(panel,panel.onDidDispose(()=>{if(active?.panel===panel)active=undefined;}));
      panel.webview.html=renderGamePanel(url,mode,p.label);
      return {status:'panel-opened',mode,binding,runtimeAcceptance:'NOT_RUN'};
    }finally{pending=false;}
  }
  const report=async action=>{try{return await action();}catch(e){vscode.window.showErrorMessage(String(e.message??e));throw e;}};
  for(const [command,mode] of commands)context.subscriptions.push(vscode.commands.registerCommand('oxceModStudio.'+command,()=>report(()=>launch(mode))));
  context.subscriptions.push(vscode.commands.registerCommand('oxceModStudio.openStandalone',()=>report(async()=>{
    const choice=await vscode.window.showQuickPick(commands.map(([,mode,label])=>({label,mode})),{title:'Open standalone workshop'});
    return choice?launch(choice.mode,true):null;
  })));
}
