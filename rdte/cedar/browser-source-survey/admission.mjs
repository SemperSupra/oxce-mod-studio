// Candidate evidence gate. Trusted probe producer is a prerequisite; not remote attestation.
import {resolve} from '../core.mjs';
const levels=['advertised','authorized','operational','verified'];
export function admittedCapabilities(requirements,receipts,scope,now){
 if(!Number.isFinite(now)||!scope)throw Error('invalid admission context');
 const ids=new Set(),out=[];
 for(const r of receipts){
  if(ids.has(r.id))throw Error('duplicate receipt');
  ids.add(r.id);
 }
 for(const q of requirements){
  const n=levels.indexOf(q.level);
  if(n<0||!q.id||!q.oracle)throw Error('invalid requirement');
  const r=receipts.find(x=>x.id===q.id);
  if(!r||r.scope!==scope||r.oracle!==q.oracle||!Number.isFinite(r.observed)||!Number.isFinite(r.expires)||r.observed>now||r.expires<=now)continue;
  if(levels.slice(0,n+1).every(k=>r[k]===true))out.push(q.id);
 }
 return Object.freeze([...new Set(out)].sort());
}
export function resolveWithEvidence(manifest,options,requirements,receipts,scope,now){
 return resolve(manifest,{...options,host:admittedCapabilities(requirements,receipts,scope,now)});
}
