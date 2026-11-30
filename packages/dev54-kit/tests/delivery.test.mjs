import test from 'node:test';
import assert from 'node:assert/strict';
import { appleDelivery, googleDelivery } from '../lib/store-delivery.mjs';
import { appleToken } from '../lib/provider-auth.mjs';
import { sendApplePush } from '../lib/push.mjs';
const response=value=>new Response(JSON.stringify(value));
test('Apple processing success alone does not claim tester availability',async()=>{
  const result=await appleDelivery({token:'test-token',appId:'123456789',versionCode:7},async url=>response(url.includes('/builds?')?{data:[{id:'build1',attributes:{processingState:'VALID'}}]}:{data:[]}));
  assert.equal(result.state,'processed'); assert.equal(result.internalTesters,0);
});
test('Apple reports internal tester assignment only after processing and group membership evidence',async()=>{
  const result=await appleDelivery({token:'test-token',appId:'123456789',versionCode:7},async url=>response(url.includes('/builds?')?{data:[{id:'build1',attributes:{processingState:'VALID'}}]}:
    url.includes('/betaGroups?')?{data:[{id:'group1',attributes:{isInternalGroup:true}}]}:{data:[{id:'tester1'}]}));
  assert.equal(result.state,'testers_available'); assert.equal(result.internalTesters,1);
});
test('Apple rejects failed processing as delivery failure',async()=>{
  assert.equal((await appleDelivery({token:'test-token',appId:'123456789',versionCode:7},async()=>response({data:[{id:'build1',attributes:{processingState:'INVALID'}}]}))).state,'failed');
});
test('Google internal draft is not available and the read edit is discarded',async()=>{
  const methods=[];
  const result=await googleDelivery({token:'test-token',packageName:'dev.dev54.example',versionCode:7},async(url,init)=>{
    methods.push(init.method);
    return init.method==='POST'?response({id:'edit1'}):init.method==='DELETE'?new Response(null,{status:204}):response({releases:[{status:'draft',versionCodes:['7']}]});
  });
  assert.equal(result.state,'draft'); assert.deepEqual(methods,['POST','GET','DELETE']);
});
test('Google completed release must match the exact requested build version',async()=>{
  const result=await googleDelivery({token:'test-token',packageName:'dev.dev54.example',versionCode:7},async(url,init)=>
    init.method==='POST'?response({id:'edit1'}):init.method==='DELETE'?new Response(null,{status:204}):response({releases:[{status:'completed',versionCodes:['6']}]}));
  assert.equal(result.state,'processing');
});
async function fixtureKey() {
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const der=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
  return {pair,pem:'-----BEGIN PRIVATE KEY-----\n'+btoa(String.fromCharCode(...der))+'\n-----END PRIVATE KEY-----'};
}
test('Apple authorization uses a signed ES256 token with a 15-minute maximum lifetime',async()=>{
  const {pair,pem}=await fixtureKey();
  const token=await appleToken({issuerId:'test-issuer',keyId:'test-key',privateKey:pem},1000);
  const parts=token.split('.'); const decode=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const claims=JSON.parse(new TextDecoder().decode(decode(parts[1])));
  assert.equal(claims.exp-claims.iat,900);
  assert.equal(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pair.publicKey,decode(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1])),true);
});
test('APNs revocation tells Dev54 to remove the obsolete token',async()=>{
  const {pem}=await fixtureKey();
  const result=await sendApplePush({credentials:{teamId:'test-team',keyId:'test-key',privateKey:pem},bundleId:'dev.dev54.example',deviceToken:'a'.repeat(64),title:'test',body:'test'},async()=>new Response(null,{status:410}));
  assert.deepEqual(result,{delivered:false,removeToken:true});
});