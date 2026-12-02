// Server-only. Keys are supplied by an authenticated, owner-scoped vault reader.
const encode = value => btoa(String.fromCharCode(...value)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const json = value => encode(new TextEncoder().encode(JSON.stringify(value)));
export async function signedJwt(privateKey, header, claims, algorithm) {
  const pem = privateKey.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
  const der = Uint8Array.from(atob(pem), char => char.charCodeAt(0));
  const ec = algorithm === 'ES256';
  const key = await crypto.subtle.importKey('pkcs8',der,ec ? {name:'ECDSA',namedCurve:'P-256'} : {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const input = json({...header,alg:algorithm}) + '.' + json(claims);
  const signature = await crypto.subtle.sign(ec ? {name:'ECDSA',hash:'SHA-256'} : {name:'RSASSA-PKCS1-v1_5'},key,new TextEncoder().encode(input));
  return input + '.' + encode(new Uint8Array(signature));
}
export async function appleToken(credentials, now = Math.floor(Date.now()/1000)) {
  if (!credentials.issuerId || !credentials.keyId || !credentials.privateKey) throw new Error('Apple connection is incomplete');
  return signedJwt(credentials.privateKey,{kid:credentials.keyId,typ:'JWT'},{iss:credentials.issuerId,iat:now,exp:now+900,aud:'appstoreconnect-v1'},'ES256');
}
export async function googleToken(credentials, scope, fetcher = fetch, now = Math.floor(Date.now()/1000)) {
  if (!credentials.client_email || !credentials.private_key) throw new Error('Google connection is incomplete');
  const assertion = await signedJwt(credentials.private_key,{typ:'JWT'},
    {iss:credentials.client_email,scope,aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600},'RS256');
  const response = await fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
    redirect:'manual',signal:AbortSignal.timeout(8000),
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
  if (!response.ok) throw new Error(`Google authorization failed (${response.status})`);
  const body = await response.json();
  if (typeof body.access_token !== 'string') throw new Error('Google returned no access token');
  return body.access_token;
}