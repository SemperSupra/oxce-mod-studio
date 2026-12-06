export async function activate({profile}){
 (window.__CEDAR_EVENTS__??=[]).push('activate:'+profile);
 return {profile,kind:'browser.desktop',resource:'none'};
}
export async function dispose(){(window.__CEDAR_EVENTS__??=[]).push('dispose:browser.desktop');}
