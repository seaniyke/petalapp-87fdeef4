export function runner(token, fetcher = fetch) {
  if (!token) throw new Error('Codemagic connection is missing');
  async function call(path, body) {
    const response = await fetcher(`https://api.codemagic.io${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-auth-token': token, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    // Never include provider response bodies: they can contain credentials or signed URLs.
    if (!response.ok) throw new Error(`Runner request failed (${response.status})`);
    return response.json();
  }
  return {
    async start({ appId, workflowId, branch = 'main', groups = [] }) {
      if (!appId || !['dev54-preview', 'dev54-android-store', 'dev54-testflight'].includes(workflowId)) throw new Error('Invalid build request');
      const data = await call('/builds', { appId, workflowId, branch, environment: { groups } });
      const id = data.buildId ?? data._id;
      if (!id) throw new Error('Runner did not return a job identity');
      return { id, status: 'queued' };
    },
    async read(id) {
      if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid job identity');
      const data = await call(`/builds/${id}`);
      const build = data.build ?? data;
      // A successful compile is NOT proof of TestFlight availability or store approval.
      return { providerStatus: build.status ?? 'unknown', artifacts: (build.artefacts ?? []).filter(a => /\.(apk|aab|ipa)$/.test(a.name ?? '')) };
    },
  };
}