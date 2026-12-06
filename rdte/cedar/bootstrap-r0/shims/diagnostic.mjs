// Read-only RDT&E sensor; no host privileges, actuators or standing telemetry.
export async function activate({profile,observed}){
 (window.__CEDAR_EVENTS__??=[]).push('activate:'+profile);
 return {profile,kind:'browser.diagnostic',observed:{touch:observed.touch,
   secureContext:observed.secureContext},resource:'none'};
}
export async function dispose(){(window.__CEDAR_EVENTS__??=[]).push('dispose:browser.diagnostic');}
