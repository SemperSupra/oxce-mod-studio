// Candidate composition supervisor. Resolver remains the authority for complete profiles.
// In-process custody of immutable inputs and issued proposals, not activation attestation.
import {resolveWithEvidence} from './admission.mjs';
export function createSupervisor({manifest,options,requirements,scope,clock}){
 const input=structuredClone({manifest,options,requirements,scope});
 let receipts=[],active=null,epoch=0;
 const issued=new WeakSet();
 const choose=()=>resolveWithEvidence(input.manifest,input.options,input.requirements,receipts,input.scope,clock());
 return Object.freeze({
  replaceEvidence(next){receipts=structuredClone(next);epoch++;return epoch},
  invalidate(id){receipts=receipts.filter(r=>r.id!==id);epoch++;return epoch},
  propose(){
   const candidate=Object.freeze({epoch,plan:choose()});
   issued.add(candidate);return candidate;
  },
  commit(candidate,verifiedProfile){
   if(!issued.has(candidate))throw Error('unknown or consumed proposal');
   if(candidate.epoch!==epoch)throw Error('stale proposal');
   const fresh=choose();
   if(JSON.stringify(fresh)!==JSON.stringify(candidate.plan)||fresh.profile!==verifiedProfile)throw Error('plan not verified or no longer admitted');
   issued.delete(candidate);
   // A successful activation supersedes every outstanding proposal.
   active=fresh;epoch++;return active;
  },
  current(){
   if(!active)return {state:'UNINITIALIZED'};
   try{const fresh=choose();return {state:JSON.stringify(fresh)===JSON.stringify(active)?'ADMITTED':'REQUALIFY',profile:active.profile}}
   catch{return {state:'BLOCKED',profile:active.profile}}
  }
 });
}
