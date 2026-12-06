// Candidate composition supervisor. Resolver remains the authority for complete profiles.
import {resolveWithEvidence} from './admission.mjs';
export function createSupervisor({manifest,options,requirements,scope,clock}){
 let receipts=[],active=null,epoch=0;
 const choose=()=>resolveWithEvidence(manifest,options,requirements,receipts,scope,clock());
 return Object.freeze({
  replaceEvidence(next){receipts=structuredClone(next);epoch++;return epoch},
  invalidate(id){receipts=receipts.filter(r=>r.id!==id);epoch++;return epoch},
  propose(){return Object.freeze({epoch,plan:choose()})},
  commit(candidate,verifiedProfile){
   if(candidate.epoch!==epoch)throw Error('stale proposal');
   const fresh=choose();
   if(fresh.profile!==candidate.plan.profile||fresh.profile!==verifiedProfile)throw Error('profile not verified or no longer admitted');
   active=fresh;return active;
  },
  current(){
   if(!active)return {state:'UNINITIALIZED'};
   try{const fresh=choose();return {state:fresh.profile===active.profile?'ADMITTED':'REQUALIFY',profile:active.profile}}
   catch{return {state:'BLOCKED',profile:active.profile}}
  }
 });
}
