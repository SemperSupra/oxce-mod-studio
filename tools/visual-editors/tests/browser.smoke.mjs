import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:process.env.CONTAINER_NO_SANDBOX==='1'?['--no-sandbox']:[]});
try{
  const context=await browser.newContext({acceptDownloads:true}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.EDITOR_URL||'http://127.0.0.1:4173/');
  await page.getByRole('heading',{name:'Visual Editors'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Palette',exact:true}).getAttribute('aria-pressed'),'true');
  for(const tab of ['Pixels','Animation','Interface','Tiles','Scene','Audio','Palette']){
    await page.getByRole('button',{name:tab,exact:true}).click();
    assert.equal(await page.getByRole('button',{name:tab,exact:true}).getAttribute('aria-pressed'),'true');
    assert.ok(await page.locator('canvas').evaluate(c=>c.width>0&&c.height>0));
  }
  await page.getByRole('button',{name:'Pixels',exact:true}).click();
  const canvas=page.locator('canvas');
  assert.ok(await canvas.getAttribute('aria-describedby'));
  await canvas.focus();await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#status').textContent(),'Pixel 2, 1.');
  await page.keyboard.press('Space');
  assert.equal(await page.locator('#status').textContent(),'Applied brush at 2, 1.');
  await page.getByRole('button',{name:'Interface',exact:true}).click();await canvas.focus();await page.keyboard.press('ArrowRight');
  assert.match(await page.locator('#status').textContent(),/^Moved title to 18, 13\.$/);
  await page.getByRole('button',{name:'Tiles',exact:true}).click();await canvas.focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('Space');
  assert.equal(await page.locator('#status').textContent(),'Placed tile at 3, 1.');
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
  const touch=await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:390,height:844}}),touchPage=await touch.newPage();
  await touchPage.goto(process.env.EDITOR_URL||'http://127.0.0.1:4173/');
  await touchPage.getByRole('heading',{name:'Visual Editors'}).waitFor();
  assert.equal(await touchPage.evaluate(()=>matchMedia('(pointer:coarse)').matches),true);
  for(const selector of ['.toolbar button','.swatch','nav button','.side select']){
    const height=await touchPage.locator(selector).first().evaluate(element=>element.getBoundingClientRect().height);
    assert.ok(height>=44,`${selector} touch target is ${height}px, expected at least 44px`);
  }
  assert.equal(await touchPage.getByRole('button',{name:'Color 1, #20283c'}).getAttribute('aria-pressed'),'true');
  await touch.close();
  console.log('Standalone browser smoke and offline reload PASS');
}finally{await browser.close();}
