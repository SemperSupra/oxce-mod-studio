// SPDX-License-Identifier: Apache-2.0
// Studio/workshop launch v1: content identity, not authentication.
const modes=new Set(['play','debug','validate']);
const sha=/^[a-f0-9]{64}$/;
export function checkMode(mode){if(!modes.has(mode))throw new Error('Unsupported OXCE launch mode');return mode;}
export async function projectBinding(snapshot){
  if(!snapshot||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(snapshot.projectId??'')||
    !/^[a-f0-9]{40}$/.test(snapshot.commit??'')||!sha.test(snapshot.treeSha256??''))throw new Error('Launch requires an exact saved project snapshot');
  const repo=new URL(snapshot.repository);
  if(repo.protocol!=='https:'||repo.username||repo.password||repo.search||repo.hash)throw new Error('Invalid repository identity for launch');
  const bytes=new TextEncoder().encode(JSON.stringify(['oxce-studio-launch/v1',snapshot.projectId,repo.href.replace(/\/$/,''),snapshot.commit,snapshot.treeSha256]));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export function workshopBase(value){
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/'))throw new Error('Use a trusted HTTPS workshop directory URL ending in /');
  return u;
}
export function launchUrl(base,intent){
  const u=workshopBase(base);if(!sha.test(intent.binding??''))throw new Error('Invalid launch binding');
  u.hash=new URLSearchParams({oxceStudio:'1',mode:checkMode(intent.mode),binding:intent.binding}).toString();return u.href;
}
export function readLaunchIntent(hash){
  const p=new URLSearchParams(String(hash??'').replace(/^#/,''));
  if(!p.has('oxceStudio'))return null;
  if(p.get('oxceStudio')!=='1'||[...p.keys()].length!==3||
    ['oxceStudio','mode','binding'].some(k=>p.getAll(k).length!==1)||!sha.test(p.get('binding')??''))throw new Error('Malformed Studio launch intent');
  return Object.freeze({mode:checkMode(p.get('mode')),binding:p.get('binding')});
}
export async function requireLaunchBinding(intent,snapshot,mode=intent?.mode){
  if(!intent)return;
  if(intent.mode!==checkMode(mode)||intent.binding!==await projectBinding(snapshot))throw new Error('Studio launch does not match this saved project revision and mode. Rebuild or open the matching project, then relaunch.');
}
export function validLaunchProbe(p){return p?.type==='oxce.studio.probe/v1'&&modes.has(p.mode)&&sha.test(p.binding??'')&&/^[a-f0-9-]{36}$/.test(p.challenge??'');}
export function answerLaunchProbe(probe,intent,ready){
  if(!validLaunchProbe(probe))throw new Error('Invalid launch probe');
  return {type:'oxce.studio.result/v1',mode:probe.mode,binding:probe.binding,challenge:probe.challenge,accepted:ready===true&&intent?.mode===probe.mode&&intent?.binding===probe.binding};
}
export function acceptsLaunchAck(ack,probe){
  return validLaunchProbe(probe)&&ack?.type==='oxce.studio.result/v1'&&ack.accepted===true&&ack.mode===probe.mode&&ack.binding===probe.binding&&ack.challenge===probe.challenge;
}
