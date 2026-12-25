import {chromium} from 'playwright';
export async function driveWebview(port){
  let browser;
  for(let i=0;i<120;i++){
    try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);break;}
    catch{await new Promise(r=>setTimeout(r,250));}
  }
  if(!browser)throw Error('Browser debugging endpoint unavailable');
  try{
    for(let i=0;i<180;i++){
      for(const context of browser.contexts())for(const page of context.pages())for(const frame of page.frames()){
        try{
          if(!await frame.getByRole('heading',{name:'Visual Editors'}).count())continue;
          await frame.getByRole('button',{name:'Pixels',exact:true}).click();
          await frame.locator('canvas').click({position:{x:12,y:12}});
          await frame.getByRole('button',{name:'Undo',exact:true}).click();
          await frame.getByRole('button',{name:'Redo',exact:true}).click();
          return;
        }catch{}
      }
      await new Promise(r=>setTimeout(r,250));
    }
    throw Error('Visual Editors webview unavailable');
  }finally{await browser.close();}
}
