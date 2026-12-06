// Cedar S2: browser-side Ed25519 verification of an independently pinned key.
// This is a deliberately bounded prototype, not a TUF/root rotation client.
const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
const hex=bytes=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
const sha=async bytes=>hex(await crypto.subtle.digest('SHA-256',bytes));
const b64=base64=>Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
async function getBytes(path,max){
 const res=await fetch(path,{credentials:'omit',cache:'no-store',redirect:'error'});
 if(res.status!==200||!res.body)fail('UNAVAILABLE','Missing signed metadata or immutable artifact');
 const reader=res.body.getReader(),pieces=[];let total=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;
   if(total+value.length>max)fail('OVERSIZE','Downloaded metadata exceeds admitted size');
   total+=value.length;pieces.push(value);
  }
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const buf=new Uint8Array(total);let n=0;
 for(const p of pieces){buf.set(p,n);n+=p.length;}
 return buf;
}
function canonical(m){
 if(!m||typeof m!=='object'||Array.isArray(m)||
  Object.keys(m).sort().join(',')!==
   ['schema','channel','generation','target','release','blueprintPin','issuedAt','expiresAt'].sort().join(','))
  fail('SCHEMA','Channel metadata has unadmitted fields');
 const result={schema:m.schema,channel:m.channel,generation:m.generation,
  target:m.target,release:m.release,blueprintPin:m.blueprintPin,
  issuedAt:m.issuedAt,expiresAt:m.expiresAt};
 if(result.schema!=='cedar.channel-s1/v1'||result.channel!=='stable'||
  !Number.isSafeInteger(result.generation)||result.generation<1||
  !['v1','v2'].includes(result.target)||
  !/^cedar:sha256:[a-f0-9]{64}$/.test(result.release)||
  !/^[a-f0-9]{64}$/.test(result.blueprintPin)||
  !Number.isSafeInteger(result.issuedAt)||!Number.isSafeInteger(result.expiresAt)||
  result.expiresAt<=result.issuedAt||result.expiresAt-result.issuedAt>604800)
  fail('SCHEMA','Invalid signed metadata types/ranges');
 return new TextEncoder().encode(JSON.stringify(result));
}
export async function verifyAndSelect({trustedSpkiBase64,trustedRootSha256,entryDigests}){
 if(!crypto?.subtle||!isSecureContext)fail('WEBCRYPTO_REQUIRED','Secure WebCrypto required');
 const spki=b64(trustedSpkiBase64);
 if(await sha(spki)!==trustedRootSha256)
  fail('TRUST_ROOT','Untrusted browser issuer key');
 let key;
 try{key=await crypto.subtle.importKey('spki',spki,{name:'Ed25519'},false,['verify']);}
 catch(e){fail('UNSUPPORTED_ED25519',String(e));}
 const bytes=await getBytes('/channel.json',4096);
 let envelope;
 try{envelope=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
 catch{fail('SCHEMA','Invalid channel JSON');}
 if(!envelope||Object.keys(envelope).sort().join(',')!=='signature,signed'||
  typeof envelope.signature!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.signature))
  fail('SCHEMA','Malformed signed envelope');
 const meta=envelope.signed,bits=canonical(meta);
 const signature=b64(envelope.signature);
 if(signature.length!==64||btoa(String.fromCharCode(...signature))!==envelope.signature)
  fail('SCHEMA','Invalid base64 signature');
 let verified=false;
 try{verified=await crypto.subtle.verify({name:'Ed25519'},key,signature,bits);}
 catch{fail('UNSUPPORTED_ED25519','Ed25519 verification unsupported');}
 if(!verified)fail('SIGNATURE','Untrusted release signature');
 const now=Math.floor(Date.now()/1000);
 if(meta.issuedAt>now+120)fail('FUTURE','Signed channel uses future issuance time');
 if(meta.expiresAt<=now)fail('EXPIRED','Signed channel expired');
 const storageKey='cedar.s2.generation.'+trustedRootSha256;
 let previous;
 try{previous=JSON.parse(localStorage.getItem(storageKey)??'null');}
 catch{fail('LOCAL_STATE','Local anti-replay data malformed');}
 const fingerprint=await sha(bits);
 if(previous){
  if(!Number.isSafeInteger(previous.generation)||typeof previous.fingerprint!=='string')
   fail('LOCAL_STATE','Local generation record invalid');
  if(meta.generation<previous.generation)fail('ROLLBACK','Older signed channel generation');
  if(meta.generation===previous.generation&&fingerprint!==previous.fingerprint)
   fail('MIXMATCH','Signed channel modified without monotonic generation');
 }
 // Verify authenticated release identity, not merely a signed redirect target.
 const blueprint=await getBytes('/'+meta.target+'/blueprint.json',1024*1024);
 if(await sha(blueprint)!==meta.blueprintPin)
  fail('BLUEPRINT_PIN','Signed release pin differs from actual bytes');
 let manifest;
 try{manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(blueprint));}
 catch{fail('BLUEPRINT_PIN','Invalid Blueprint encoding');}
 if(manifest.schema!==1||manifest.release!==meta.release||
  !manifest.profiles.some(p=>p.id==='browser.desktop'))
  fail('RELEASE','Signed release does not match admitted browser profile');
 const entry=await getBytes('/'+meta.target+'/entry.mjs',8192);
 if(await sha(entry)!==entryDigests[meta.target])
  fail('ENTRY_PIN','Target entrypoint differs from separately pinned test trust root');
 if(!new TextDecoder().decode(entry).includes("const pin='"+meta.blueprintPin+"';"))
  fail('ENTRY_PIN','Target entrypoint does not bind authorized Blueprint');
 localStorage.setItem(storageKey,JSON.stringify({generation:meta.generation,fingerprint}));
 return {target:meta.target,release:meta.release,pin:meta.blueprintPin,
  generation:meta.generation,root:trustedRootSha256};
}
