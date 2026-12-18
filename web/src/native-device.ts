// The invitation stays in memory. Bind it to a non-exportable key in this
// browser profile, then prove possession again on every connection.
async function deviceKey(profile:string):Promise<CryptoKeyPair> {
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('wut.native.receiver.v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('keys');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  try {
    const fresh=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
    return await new Promise<CryptoKeyPair>((resolve,reject)=>{
      const tx=db.transaction('keys','readwrite');
      const store=tx.objectStore('keys');
      const current=store.get(profile);
      current.onsuccess=()=>{ if(!current.result) store.add(fresh,profile); };
      tx.oncomplete=()=>resolve(current.result || fresh);
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

function encode(bytes:ArrayBuffer){
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export async function proof(profile:string,challenge:string){
  if(!/^[a-f0-9]{64}$/.test(challenge)) throw Error();
  const pair=await deviceKey(profile);
  const message=new TextEncoder().encode('Wut Native v1 '+challenge);
  const signed=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,message);
  return {key:encode(await crypto.subtle.exportKey('raw',pair.publicKey)),signature:encode(signed)};
}
