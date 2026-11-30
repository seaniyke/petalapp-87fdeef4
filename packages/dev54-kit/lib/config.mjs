export function trustedOrigin(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname) ||
      /(?:^|\.)(localhost|local|internal|test|invalid)$/.test(url.hostname) ||
      /^\d+(\.\d+){3}$/.test(url.hostname)) throw new Error('A public HTTPS origin is required');
  return url.origin;
}

export function validateConfig(input) {
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(input.appId ?? '')) throw new Error('Invalid app identifier');
  if (typeof input.appName !== 'string' || !input.appName.trim() || input.appName.length > 60) throw new Error('Invalid app name');
  if (!/^#[0-9a-f]{6}$/i.test(input.backgroundColor ?? '')) throw new Error('Invalid background colour');
  const origin = trustedOrigin(input.webUrl);
  const microphoneOrigins = (input.microphoneOrigins ?? []).map(trustedOrigin);
  for (const raw of input.microphoneOrigins ?? []) {
    if (new URL(raw).origin !== raw) throw new Error('Microphone trust entries must be exact origins');
  }
  if (input.microphone && (!microphoneOrigins.length || !microphoneOrigins.includes(origin))) throw new Error('Approve the app origin for microphone capture');
  if (input.camera || input.push || input.appsFlyer) throw new Error('This kit does not yet implement these optional integrations');
  return { ...input, webUrl: new URL(input.webUrl).href, origin, microphoneOrigins };
}

export function audioResources(config, requestOrigin, topOrigin, requested, osGranted) {
  if (!config.microphone || !osGranted || !config.microphoneOrigins.includes(requestOrigin) || topOrigin !== config.origin) return [];
  return requested.includes('android.webkit.resource.AUDIO_CAPTURE') ? ['android.webkit.resource.AUDIO_CAPTURE'] : [];
}