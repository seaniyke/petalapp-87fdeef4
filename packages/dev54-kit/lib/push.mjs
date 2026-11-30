import { signedJwt, googleToken } from './provider-auth.mjs';
// Call only from an authorized server handler. Device ownership and consent live in Dev54.
export async function sendApplePush({credentials,bundleId,deviceToken,title,body,data={},sandbox=false},fetcher=fetch) {
  if (!/^[a-f0-9]{32,256}$/i.test(deviceToken) || !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(bundleId)) throw new Error('Invalid APNs target');
  if (!credentials.teamId || !credentials.keyId || !credentials.privateKey) throw new Error('APNs connection is incomplete');
  const token = await signedJwt(credentials.privateKey,{kid:credentials.keyId},{iss:credentials.teamId,iat:Math.floor(Date.now()/1000)},'ES256');
  const payload = {...data,aps:{alert:{title,body},sound:'default'}};
  if (new TextEncoder().encode(JSON.stringify(payload)).length > 4096) throw new Error('APNs notification exceeds 4096 bytes');
  const response = await fetcher(`https://${sandbox?'api.sandbox.push.apple.com':'api.push.apple.com'}/3/device/${deviceToken}`,{
    method:'POST',headers:{authorization:`bearer ${token}`,'apns-topic':bundleId,'apns-push-type':'alert','apns-priority':'10','Content-Type':'application/json'},body:JSON.stringify(payload)});
  if (response.status === 410) return {delivered:false,removeToken:true};
  if (!response.ok) throw new Error(`APNs delivery failed (${response.status})`);
  return {delivered:true,removeToken:false}; // Provider accepted; not proof the user read it.
}
export async function sendAndroidPush({credentials,deviceToken,title,body,data={}},fetcher=fetch) {
  if (!/^[a-z][a-z0-9-]{4,62}$/.test(credentials.project_id ?? '') || typeof deviceToken !== 'string' || !deviceToken) throw new Error('Invalid FCM target');
  if (Object.values(data).some(value=>typeof value!=='string')) throw new Error('FCM data values must be strings');
  const token = await googleToken(credentials,'https://www.googleapis.com/auth/firebase.messaging',fetcher);
  const response = await fetcher(`https://fcm.googleapis.com/v1/projects/${credentials.project_id}/messages:send`,{
    method:'POST',headers:{authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    body:JSON.stringify({message:{token:deviceToken,notification:{title,body},data}})});
  if (!response.ok) throw new Error(`FCM delivery failed (${response.status})`);
  return {accepted:true};
}