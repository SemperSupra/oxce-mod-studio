import {fileURLToPath} from 'node:url';
import {mkdtemp,mkdir,writeFile,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync,spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {driveWebview} from './drive-webview.mjs';
import yauzl from 'yauzl';
import {createProject} from '../src/model.js';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));process.chdir(root);
const temp=await mkdtemp(join(tmpdir(),'visual-editors-web-'));
try{
  const unpack=join(temp,'unpacked');await mkdir(unpack);
  await new Promise((ok,fail)=>yauzl.open(process.env.VISUAL_EDITORS_VSIX || 'dist/visual-editors-web-0.1.1.vsix',{lazyEntries:true},(err,zip)=>{
    if(err)return fail(err);
    zip.on('error',fail);zip.on('end',ok);
    zip.on('entry',entry=>{
      const name=entry.fileName;
      if(name==='[Content_Types].xml'||name==='extension.vsixmanifest'){zip.readEntry();return;}
      if(!/^extension\/[a-zA-Z0-9_./-]+$/.test(name)||name.split('/').includes('..'))return fail(Error('Invalid archive path'));
      if(name.endsWith('/')){zip.readEntry();return;}
      zip.openReadStream(entry,async(err,stream)=>{
        if(err)return fail(err);
        try{const parts=[];for await(const part of stream)parts.push(part);
          const dest=join(unpack,name);await mkdir(join(dest,'..'),{recursive:true});await writeFile(dest,Buffer.concat(parts));zip.readEntry();
        }catch(e){fail(e);}
      });
    });zip.readEntry();
  }));
  const extension=join(unpack,'extension'),workspace=join(temp,'workspace');
  await mkdir(workspace);await writeFile(join(workspace,'sample.visual.json'),JSON.stringify(createProject(),null,2)+'\n');
  const ui=process.argv.includes('--ui');
  await copyFile(ui?'tests/web/ui.test.cjs':'tests/web/extension.test.cjs',join(extension,'web-test.js'));
  const args=[resolve('node_modules/@vscode/test-web/out/server/index.js'),'--quality=stable','--commit=5333c1dd678257d8b3d71cbd683e0923ad2d3d0d','--browser=chromium','--headless','--extensionDevelopmentPath='+extension,'--extensionTestsPath='+join(extension,'web-test.js')];
  if(process.env.VSCODE_TEST_WEB_DATA)args.push('--testRunnerDataDir='+process.env.VSCODE_TEST_WEB_DATA);
  if(process.env.CONTAINER_NO_SANDBOX==='1')args.push('--browserOption=--no-sandbox');
  args.push(workspace);
  if(ui){
    const port=await new Promise(ok=>{const s=createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p));});});
    args.splice(1,0,'--browserOption=--remote-debugging-port='+port);
    const child=spawn(process.execPath,args,{stdio:'inherit',env:process.env});
    const exit=new Promise((ok,fail)=>{child.on('error',fail);child.on('exit',ok);});
    try{await driveWebview(port);const code=await exit;if(code!==0)process.exitCode=code??1;}
    catch(e){child.kill();throw e;}
  }else{
    const result=spawnSync(process.execPath,args,{stdio:'inherit',env:process.env});
    if(result.error)throw result.error;if(result.status!==0)process.exitCode=result.status??1;
  }
}finally{await rm(temp,{recursive:true,force:true});}
