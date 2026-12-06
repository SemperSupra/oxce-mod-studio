export async function activate({profile,observed}){
 if(!observed.touch)throw Error('TOUCH_OBSERVATION_REQUIRED');
 (window.__CEDAR_EVENTS__??=[]).push('activate:'+profile);
 return {profile,kind:'browser.touch',resource:'none'};
}
export async function dispose(){(window.__CEDAR_EVENTS__??=[]).push('dispose:browser.touch');}
