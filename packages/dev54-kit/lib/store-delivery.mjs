// Server-only evidence reads. Authenticate the app owner BEFORE providing its token.
async function call(fetcher,url,token,method='GET') {
  const response = await fetcher(url,{method,headers:{authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})});
  if (!response.ok) throw new Error(`Store request failed (${response.status})`);
  return response.status===204 ? {} : response.json();
}
export async function appleDelivery({token,appId,versionCode},fetcher=fetch) {
  if (!/^\d+$/.test(appId) || !/^\d+$/.test(String(versionCode))) throw new Error('Invalid Apple app or build identity');
  const base='https://api.appstoreconnect.apple.com/v1';
  const query=new URLSearchParams({'filter[app]':appId,'filter[version]':String(versionCode),limit:'1'});
  const result=await call(fetcher,`${base}/builds?${query}`,token);
  const build=result.data?.[0];
  if (!build) return {state:'uploading'};
  if (['FAILED','INVALID'].includes(build.attributes?.processingState) || build.attributes?.expired) return {state:'failed',buildId:build.id};
  if (build.attributes?.processingState !== 'VALID') return {state:'processing',buildId:build.id};
  const groups=await call(fetcher,`${base}/builds/${encodeURIComponent(build.id)}/betaGroups?limit=200`,token);
  let testers=0;
  for (const group of groups.data ?? []) {
    if (!group.attributes?.isInternalGroup) continue;
    const members=await call(fetcher,`${base}/betaGroups/${encodeURIComponent(group.id)}/betaTesters?limit=200`,token);
    testers+=(members.data ?? []).length;
  }
  return {state:testers>0?'testers_available':'processed',buildId:build.id,internalTesters:testers};
}
export async function googleDelivery({token,packageName,versionCode},fetcher=fetch) {
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(packageName) || !/^\d+$/.test(String(versionCode))) throw new Error('Invalid Google app or build identity');
  const base=`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}/edits`;
  const edit=await call(fetcher,base,token,'POST');
  if (!edit.id) throw new Error('Google returned no read session');
  const editURL=base+'/'+encodeURIComponent(edit.id);
  try {
    const track=await call(fetcher,editURL+'/tracks/internal',token);
    const release=(track.releases ?? []).find(value=>(value.versionCodes ?? []).includes(String(versionCode)));
    return {state:release?.status==='completed'?'testers_available':release?.status==='draft'?'draft':'processing',releaseStatus:release?.status ?? 'not_found'};
  } finally { await call(fetcher,editURL,token,'DELETE'); } // Never commit this read-only edit.
}