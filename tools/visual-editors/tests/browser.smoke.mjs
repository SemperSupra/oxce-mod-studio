import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:process.env.CONTAINER_NO_SANDBOX==='1'?['--no-sandbox']:[]});
try{
  const context=await browser.newContext({acceptDownloads:true}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.EDITOR_URL||'http://127.0.0.1:4173/');
  await page.getByRole('heading',{name:'Visual Editors'}).waitFor();
  for(const tab of ['Pixels','Animation','Interface','Tiles','Scene','Audio','Palette']){
    await page.getByRole('button',{name:tab,exact:true}).click();
    assert.ok(await page.locator('canvas').evaluate(c=>c.width>0&&c.height>0));
  }
  await page.getByRole('button',{name:'Pixels',exact:true}).click();
  const box=await page.locator('canvas').boundingBox();
  await page.mouse.click(box.x+box.width*.1,box.y+box.height*.1);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export PNG'}).click();
  assert.equal((await download).suggestedFilename(),'frame.png');
  const chooser=page.waitForEvent('filechooser');await page.getByRole('button',{name:'Import asset'}).click();
  await (await chooser).setFiles({name:'interface.yml',mimeType:'application/yaml',buffer:Buffer.from('interfaces:\n  - type: TEST\n    elements:\n      - id: title\n        pos: [2, 3]\n        size: [40, 16]\n        color: 2\n')});
  await page.getByText('Imported interface TEST').waitFor();
  const yaml=page.waitForEvent('download');await page.getByRole('button',{name:'Export interface YAML'}).click();
  assert.equal((await yaml).suggestedFilename(),'interface.yml');
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await page.reload();
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);await page.reload();await page.getByRole('heading',{name:'Visual Editors'}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Standalone browser smoke and offline reload PASS');
}finally{await browser.close();}
