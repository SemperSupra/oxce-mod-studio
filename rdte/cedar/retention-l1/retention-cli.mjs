// Cedar L1 process-boundary CLI. Owner grant is a *test-only* flag,
// never a production authentication credential.
import {plan,transition,quarantine,recover} from './registry.mjs';
const [operation,dir,...rest]=process.argv.slice(2);
const ownerGrant=rest.includes('--owner-approved-test');
try{
 let value;
 if(operation==='plan')value=await plan(dir);
 else if(operation==='transition')value=await transition(dir,Number(rest[0]),rest[1],{ownerGrant});
 else if(operation==='quarantine')
  value=await quarantine(dir,JSON.parse(rest[0]),{ownerGrant,fault:rest.includes('--fault-moves')?
   'during-moves':rest.includes('--fault-after')?'after-pointer':null});
 else if(operation==='recover')value=await recover(dir,{ownerGrant});
 else throw Error('Unsupported RDT&E CLI operation');
 console.log(JSON.stringify(value));
}catch(e){
 console.error(JSON.stringify({code:e.code??'UNEXPECTED',message:String(e.message)}));
 process.exitCode=1;
}
